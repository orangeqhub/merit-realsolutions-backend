'use strict';

/**
 * Reports Module runtime orchestrator (M5/M7).
 *
 * Pipeline:
 *   Request → Reports Runtime
 *     → Aggregation Engine / Dashboard Analytics Engine (reads)
 *     → Persist ReportExecution (+ optional ReportExport metadata)
 *     → Commit
 *
 * M7: requestId correlation, PII-safe audit metadata, no file generation.
 */

const { randomUUID } = require('crypto');
const {
  sequelize,
  ReportDefinition,
  ReportExecution,
  ReportExport,
  DashboardSummary,
} = require('../../models');
const {
  normalizeReportCode,
  normalizeReportRef,
  normalizeExecutionRef,
  normalizeExportRef,
  normalizeDashboardRef,
  normalizeExportFormat,
  sanitizeReportFilters,
  calculateDuration,
  buildExecutionSummary,
  mergeMetadata,
} = require('../../utils/reportDomainHelpers');
const {
  REPORT_CATEGORIES,
  DEFAULT_REPORT_CATEGORY,
  DEFAULT_REPORT_TYPE,
  DEFAULT_EXPORT_FORMAT,
} = require('../../constants/reportsModule');
const reportAggregationEngine = require('./reportAggregationEngine');
const dashboardAnalyticsEngine = require('./dashboardAnalyticsEngine');

const CALLER = 'reports.reportsRuntime';
const MAX_RESULT_PAGE = 100;

function toPlain(row) {
  if (!row) return null;
  return typeof row.get === 'function' ? row.get({ plain: true }) : row;
}

function resolveRequestId(input = {}) {
  const raw = input.requestId || input.requestID || null;
  if (raw && String(raw).trim()) return String(raw).trim().slice(0, 128);
  return randomUUID();
}

function clampPageLimit(page, limit) {
  const p = Math.max(1, Number(page) || 1);
  const l = Math.min(MAX_RESULT_PAGE, Math.max(1, Number(limit) || 50));
  return { page: p, limit: l };
}

function runtimeLog(event, fields = {}) {
  // eslint-disable-next-line no-console
  console.log(JSON.stringify({
    scope: CALLER,
    event,
    requestId: fields.requestId || null,
    executionRef: fields.executionRef || null,
    reportCode: fields.reportCode || null,
    reportCategory: fields.category || null,
    dashboardRef: fields.dashboardKey || null,
    exportFormat: fields.exportFormat || null,
    requestedBy: fields.actorUserId || null,
    durationMs: fields.durationMs ?? null,
    result: fields.result || null,
  }));
}

async function runInTransaction(externalTx, work) {
  if (externalTx) return work(externalTx);
  return sequelize.transaction(async (transaction) => work(transaction));
}

function nextRef(normalizer, seed) {
  const base = `${seed || 'x'}-${Date.now()}-${Math.floor(Math.random() * 10000)}`;
  return normalizer(base);
}

function resolveExportFormat(value) {
  if (value == null || value === '') return null;
  const raw = String(value).trim().toUpperCase();
  if (raw === 'EXCEL' || raw === 'XLS' || raw === 'XLSX') return 'XLSX';
  return normalizeExportFormat(raw);
}

/**
 * Ensure a ReportDefinition exists for a category / code (metadata only).
 */
async function ensureReportDefinition({
  category = DEFAULT_REPORT_CATEGORY,
  reportCode = null,
  reportName = null,
  reportType = DEFAULT_REPORT_TYPE,
  actorUserId = null,
  transaction = null,
  metadata = {},
} = {}) {
  const code = normalizeReportCode(reportCode || category) || 'CUSTOM';
  const cat = REPORT_CATEGORIES.includes(String(category).toUpperCase())
    ? String(category).toUpperCase()
    : DEFAULT_REPORT_CATEGORY;

  let definition = await ReportDefinition.findOne({
    where: { reportCode: code },
    transaction,
  });

  if (definition) {
    if (actorUserId != null || Object.keys(metadata || {}).length) {
      await definition.update({
        updatedBy: actorUserId || definition.updatedBy,
        version: Number(definition.version || 1) + 1,
        metadata: mergeMetadata(definition.metadata, {
          lastEnsuredAt: new Date().toISOString(),
          source: CALLER,
          ...metadata,
        }),
      }, { transaction });
      await definition.reload({ transaction });
    }
    return toPlain(definition);
  }

  definition = await ReportDefinition.create({
    reportRef: normalizeReportRef(`def-${code}`) || `RPT-REF-${code}`.slice(0, 64),
    reportCode: code,
    reportName: reportName || code.replace(/_/g, ' '),
    category: cat,
    description: `Auto-provisioned definition for ${code}`,
    reportType,
    supportedFilters: [],
    supportedColumns: [],
    cacheTtlSeconds: 0,
    isExportable: true,
    isSchedulable: false,
    isActive: true,
    version: 1,
    metadata: {
      source: CALLER,
      autoProvisioned: true,
      ...metadata,
    },
    attributes: {},
    createdBy: actorUserId,
    updatedBy: actorUserId,
  }, { transaction });

  return toPlain(definition);
}

/**
 * Ensure DashboardSummary metadata row exists.
 */
async function ensureDashboardSummary({
  dashboardKey = 'ADMIN_HOME',
  dashboardName = null,
  widgetDefinitions = [],
  layoutConfig = {},
  actorUserId = null,
  transaction = null,
} = {}) {
  const dashboardRef = normalizeDashboardRef(dashboardKey) || `RPT-DASH-${dashboardKey}`.slice(0, 64);

  let row = await DashboardSummary.findOne({
    where: { dashboardRef },
    transaction,
  });

  if (row) return toPlain(row);

  row = await DashboardSummary.create({
    dashboardRef,
    dashboardName: dashboardName || dashboardKey,
    widgetDefinitions: Array.isArray(widgetDefinitions) ? widgetDefinitions : [],
    layoutConfig: layoutConfig && typeof layoutConfig === 'object' ? layoutConfig : {},
    version: 1,
    metadata: { source: CALLER, autoProvisioned: true },
    attributes: {},
    createdBy: actorUserId,
    updatedBy: actorUserId,
  }, { transaction });

  return toPlain(row);
}

async function persistExecution({
  definitionId,
  executionRef,
  requestedBy = null,
  requestId = null,
  filtersApplied = {},
  executionStatus = 'SUCCEEDED',
  startedAt,
  completedAt,
  durationMs = null,
  resultSummary = {},
  metadata = {},
  transaction,
}) {
  const row = await ReportExecution.create({
    executionRef,
    reportDefinitionId: definitionId,
    requestedBy,
    executionStatus,
    startedAt: startedAt || new Date(),
    completedAt: completedAt || new Date(),
    durationMs: durationMs == null
      ? calculateDuration(startedAt, completedAt)
      : durationMs,
    filtersApplied: filtersApplied || {},
    resultSummary: resultSummary || {},
    requestId: requestId || null,
    version: 1,
    metadata: {
      source: CALLER,
      ...metadata,
    },
    attributes: {},
    createdBy: requestedBy,
    updatedBy: requestedBy,
  }, { transaction });

  return toPlain(row);
}

async function persistExportMetadata({
  executionId,
  exportFormat = DEFAULT_EXPORT_FORMAT,
  requestedBy = null,
  requestId = null,
  fileName = null,
  expiresAt = null,
  metadata = {},
  transaction,
}) {
  const format = resolveExportFormat(exportFormat) || DEFAULT_EXPORT_FORMAT;
  const exportRef = nextRef(normalizeExportRef, 'exp');
  const expires = expiresAt || new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

  const row = await ReportExport.create({
    exportRef,
    executionId,
    exportFormat: format,
    exportStatus: 'QUEUED',
    fileName: fileName || `${exportRef}.${String(format).toLowerCase()}`,
    requestedBy,
    expiresAt: expires,
    version: 1,
    metadata: {
      source: CALLER,
      requestId: requestId || null,
      fileGenerated: false,
      // Never persist filter/row payloads on export metadata (M7 PII)
      ...Object.fromEntries(
        Object.entries(metadata || {}).filter(([key]) => {
          const k = String(key).toLowerCase();
          return !['filters', 'filterpayload', 'rows', 'aadhaar', 'pan', 'passport', 'token'].includes(k)
            && !/aadhaar|pan|passport|idnumber|token|password/i.test(key);
        })
      ),
    },
    attributes: {},
    createdBy: requestedBy,
    updatedBy: requestedBy,
  }, { transaction });

  return toPlain(row);
}

/**
 * Execute a category report via Aggregation Engine and audit the run.
 */
async function executeReport(input = {}) {
  const startedAt = new Date();
  const actorUserId = input.actorUserId ?? input.requestedBy ?? null;
  const requestId = resolveRequestId(input);
  const category = String(input.category || DEFAULT_REPORT_CATEGORY).toUpperCase();
  const filters = sanitizeReportFilters(input.filters || input);
  const exportFormat = resolveExportFormat(input.exportFormat || input.export);
  const executionRef = nextRef(normalizeExecutionRef, 'exe');
  const { page, limit } = clampPageLimit(input.page, input.limit);

  let data = null;
  let errorInfo = null;

  try {
    data = await reportAggregationEngine.runReport({
      category,
      filters,
      grain: input.grain,
      measures: input.measures,
      groupBy: input.groupBy,
      page,
      limit,
      sort: input.sort,
      order: input.order,
      source: input.source,
    });
  } catch (error) {
    errorInfo = {
      message: error.message,
      code: error.code || error.name,
    };
  }

  const completedAt = new Date();
  const durationMs = calculateDuration(startedAt, completedAt);
  const status = errorInfo ? 'FAILED' : 'SUCCEEDED';

  const resultSummary = errorInfo
    ? buildExecutionSummary({
      status: 'FAILED',
      errorCode: errorInfo.code,
      message: errorInfo.message,
      extra: { category, requestId, executionRef },
    })
    : (data?.summary || buildExecutionSummary({
      status: 'SUCCEEDED',
      rowCount: data?.rows?.length || data?.groups?.length || 0,
      total: data?.measures?.count,
      measures: input.measures,
      extra: { category, requestId, executionRef },
    }));

  const persisted = await runInTransaction(input.transaction, async (transaction) => {
    const definition = await ensureReportDefinition({
      category,
      reportCode: input.reportCode || category,
      reportName: input.reportName,
      reportType: 'TABULAR',
      actorUserId,
      transaction,
      metadata: { requestId },
    });

    const execution = await persistExecution({
      definitionId: definition.id,
      executionRef,
      requestedBy: actorUserId,
      requestId,
      filtersApplied: data?.filtersApplied || filters,
      executionStatus: status,
      startedAt,
      completedAt,
      durationMs,
      resultSummary,
      metadata: {
        category,
        grain: data?.grain || input.grain || null,
        actorUserId,
        requestId,
        executionRef,
      },
      transaction,
    });

    let exportRow = null;
    if (exportFormat && status === 'SUCCEEDED') {
      exportRow = await persistExportMetadata({
        executionId: execution.id,
        exportFormat,
        requestedBy: actorUserId,
        requestId,
        transaction,
      });
    }

    return { definition, execution, export: exportRow };
  });

  if (errorInfo) {
    runtimeLog('executeReport', {
      requestId,
      executionRef,
      category,
      actorUserId,
      exportFormat,
      durationMs,
      result: 'error',
    });
    const err = new Error(errorInfo.message);
    err.code = errorInfo.code;
    err.execution = persisted.execution;
    err.requestId = requestId;
    throw err;
  }

  runtimeLog('executeReport', {
    requestId,
    executionRef,
    category,
    reportCode: persisted.definition?.reportCode,
    actorUserId,
    exportFormat,
    durationMs,
    result: 'success',
  });

  return {
    success: true,
    requestId,
    executionRef,
    actorUserId,
    data,
    definition: persisted.definition,
    execution: persisted.execution,
    export: persisted.export,
    durationMs,
    meta: { caller: CALLER, readOnlyAggregation: true },
  };
}

/**
 * Execute dashboard / KPI pack via Dashboard Analytics Engine + audit.
 */
async function executeDashboard(input = {}) {
  const startedAt = new Date();
  const actorUserId = input.actorUserId ?? input.requestedBy ?? null;
  const requestId = resolveRequestId(input);
  const dashboardKey = String(input.dashboardKey || input.key || 'ADMIN_HOME');
  const filters = sanitizeReportFilters(input.filters || {});
  const exportFormat = resolveExportFormat(input.exportFormat || input.export);
  const executionRef = nextRef(normalizeExecutionRef, 'dash');
  const kpiOnly = Boolean(input.kpiOnly);

  let data = null;
  let errorInfo = null;

  try {
    if (kpiOnly) {
      const keys = input.kpiKeys || dashboardAnalyticsEngine.listSupportedKpis().slice(0, 10);
      data = await dashboardAnalyticsEngine.generateKpis(keys, filters);
      data = {
        dashboardKey,
        title: `${dashboardKey} KPIs`,
        mode: 'KPI_ONLY',
        ...data,
      };
    } else if (Array.isArray(input.widgets) && input.widgets.length) {
      data = await dashboardAnalyticsEngine.buildDashboard({
        dashboardKey,
        title: input.title,
        filters,
        grain: input.grain,
        widgets: input.widgets,
        layout: input.layout,
      });
    } else if (input.defaultDashboard || dashboardKey === 'ADMIN_HOME') {
      // Prefer compact summary for default when widgets not provided — full default is heavy.
      if (input.fullDefault) {
        data = await dashboardAnalyticsEngine.buildDefaultDashboard(filters);
      } else {
        const summary = await dashboardAnalyticsEngine.buildSummary(filters);
        data = {
          dashboardKey,
          title: input.title || 'Admin Home',
          mode: 'SUMMARY',
          ...summary,
        };
      }
    } else {
      data = await dashboardAnalyticsEngine.buildDashboard({
        dashboardKey,
        title: input.title,
        filters,
        grain: input.grain,
        widgets: input.widgets,
        layout: input.layout,
      });
    }
  } catch (error) {
    errorInfo = {
      message: error.message,
      code: error.code || error.name,
    };
  }

  const completedAt = new Date();
  const durationMs = calculateDuration(startedAt, completedAt);
  const status = errorInfo ? 'FAILED' : 'SUCCEEDED';

  const resultSummary = errorInfo
    ? buildExecutionSummary({
      status: 'FAILED',
      errorCode: errorInfo.code,
      message: errorInfo.message,
      extra: { dashboardKey, requestId, executionRef },
    })
    : buildExecutionSummary({
      status: 'SUCCEEDED',
      rowCount: data?.widgets?.length || data?.kpis?.length || 0,
      total: data?.summary?.widgetCount || data?.kpis?.length || 0,
      extra: { dashboardKey, requestId, executionRef, mode: data?.mode || 'DASHBOARD' },
    });

  const persisted = await runInTransaction(input.transaction, async (transaction) => {
    const definition = await ensureReportDefinition({
      category: 'CUSTOM',
      reportCode: `DASHBOARD_${normalizeReportCode(dashboardKey) || 'HOME'}`,
      reportName: `Dashboard ${dashboardKey}`,
      reportType: 'DASHBOARD',
      actorUserId,
      transaction,
      metadata: { dashboardKey, requestId },
    });

    await ensureDashboardSummary({
      dashboardKey,
      dashboardName: data?.title || dashboardKey,
      widgetDefinitions: data?.widgets || input.widgets || [],
      layoutConfig: data?.layout || input.layout || {},
      actorUserId,
      transaction,
    });

    const execution = await persistExecution({
      definitionId: definition.id,
      executionRef,
      requestedBy: actorUserId,
      requestId,
      filtersApplied: data?.filtersApplied || filters,
      executionStatus: status,
      startedAt,
      completedAt,
      durationMs,
      resultSummary,
      metadata: {
        dashboardKey,
        actorUserId,
        requestId,
        executionRef,
        kpiOnly,
      },
      transaction,
    });

    let exportRow = null;
    if (exportFormat && status === 'SUCCEEDED') {
      exportRow = await persistExportMetadata({
        executionId: execution.id,
        exportFormat,
        requestedBy: actorUserId,
        requestId,
        transaction,
      });
    }

    return { definition, execution, export: exportRow };
  });

  if (errorInfo) {
    runtimeLog('executeDashboard', {
      requestId,
      executionRef,
      dashboardKey,
      actorUserId,
      exportFormat,
      durationMs,
      result: 'error',
    });
    const err = new Error(errorInfo.message);
    err.code = errorInfo.code;
    err.execution = persisted.execution;
    err.requestId = requestId;
    throw err;
  }

  runtimeLog('executeDashboard', {
    requestId,
    executionRef,
    dashboardKey,
    actorUserId,
    exportFormat,
    durationMs,
    result: 'success',
  });

  return {
    success: true,
    requestId,
    executionRef,
    actorUserId,
    data,
    definition: persisted.definition,
    execution: persisted.execution,
    export: persisted.export,
    durationMs,
    meta: { caller: CALLER, readOnlyAggregation: true },
  };
}

/**
 * KPI-only runtime shortcut.
 */
async function executeKpis(input = {}) {
  return executeDashboard({
    ...input,
    kpiOnly: true,
    dashboardKey: input.dashboardKey || 'KPI_PACK',
  });
}

/**
 * Register export metadata against an existing execution (no file generation).
 */
async function registerExport(input = {}) {
  const actorUserId = input.actorUserId ?? input.requestedBy ?? null;
  const requestId = resolveRequestId(input);
  const exportFormat = resolveExportFormat(input.exportFormat || input.format || 'CSV');

  let execution = null;
  if (input.executionId) {
    execution = await ReportExecution.findByPk(input.executionId);
  } else if (input.executionRef) {
    execution = await ReportExecution.findOne({
      where: { executionRef: String(input.executionRef).trim() },
    });
  }

  if (!execution) {
    const err = new Error('Report execution not found for export registration.');
    err.code = 'REPORT_EXECUTION_NOT_FOUND';
    err.status = 404;
    throw err;
  }

  const exportRow = await runInTransaction(input.transaction, async (transaction) => {
    return persistExportMetadata({
      executionId: execution.id,
      exportFormat,
      requestedBy: actorUserId,
      requestId,
      fileName: input.fileName || null,
      expiresAt: input.expiresAt || null,
      metadata: {
        registeredVia: 'registerExport',
        requestId,
      },
      transaction,
    });
  });

  return {
    success: true,
    requestId,
    execution: toPlain(execution),
    export: exportRow,
    meta: { caller: CALLER, fileGenerated: false },
  };
}

async function getExecution(idOrRef) {
  const raw = String(idOrRef || '').trim();
  if (!raw) return null;
  let row = null;
  if (/^[0-9a-f-]{36}$/i.test(raw)) {
    row = await ReportExecution.findByPk(raw, {
      include: [{ association: 'exports' }, { association: 'reportDefinition' }],
    });
  }
  if (!row) {
    row = await ReportExecution.findOne({
      where: { executionRef: raw },
      include: [{ association: 'exports' }, { association: 'reportDefinition' }],
    });
  }
  if (!row) return null;
  return {
    execution: toPlain(row),
    definition: toPlain(row.reportDefinition),
    exports: (row.exports || []).map(toPlain),
  };
}

module.exports = {
  CALLER,
  runInTransaction,
  ensureReportDefinition,
  ensureDashboardSummary,
  executeReport,
  executeDashboard,
  executeKpis,
  registerExport,
  getExecution,
  persistExecution,
  persistExportMetadata,
  resolveRequestId,
  reportAggregationEngine,
  dashboardAnalyticsEngine,
};
