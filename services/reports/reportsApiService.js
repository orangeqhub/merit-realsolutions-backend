'use strict';

/**
 * Reports Module API service (M6/M7).
 * Thin orchestration into reportsRuntime + metadata CRUD.
 * No aggregation / dashboard calculation logic.
 *
 * M7 hardening:
 * - Allowlisted definition updates (immutable reportRef/reportCode/category)
 * - Metadata PII key stripping
 * - Pagination caps; list excludes internal attributes
 * - Export metadata never includes filter/row payloads
 */

const { Op } = require('sequelize');
const {
  ReportDefinition,
  ReportExecution,
  ReportExport,
  DashboardSummary,
} = require('../../models');
const {
  normalizeReportCode,
  normalizeReportRef,
  normalizeDashboardRef,
  mergeMetadata,
} = require('../../utils/reportDomainHelpers');
const { ROLES } = require('../../constants/hierarchy');
const reportsRuntime = require('./reportsRuntime');
const {
  DEFINITION_UPDATE_ALLOWLIST,
  MAX_PAGE_SIZE,
  DEFAULT_PAGE_SIZE,
} = require('./reportsApiValidation');

const CALLER = 'reports.reportsApiService';

const PII_METADATA_KEY_RE = /aadhaar|pan|passport|idNumber|token|password|secret|authorization|bearer|kyc/i;

/** Category → required logical access bucket */
const CATEGORY_ACCESS_BUCKET = Object.freeze({
  REVENUE: 'FINANCE',
  CASH_FLOW: 'FINANCE',
  COLLECTION: 'FINANCE',
  OUTSTANDING: 'FINANCE',
  PAYMENT: 'FINANCE',
  PAYMENT_METHOD: 'FINANCE',
  VENTURE_PERFORMANCE: 'MANAGER',
  CUSTOMER_GROWTH: 'MANAGER',
  LAYOUT_OCCUPANCY: 'MANAGER',
  PLOT_INVENTORY: 'MANAGER',
  SALES: 'SALES',
  BOOKING: 'SALES',
  BOOKING_CONVERSION: 'SALES',
  CANCELLATION: 'SALES',
  PLOT_AVAILABILITY: 'SALES',
  CUSTOMER: 'SALES',
  REGISTRATION: 'SALES',
  DAILY: 'SALES',
  WEEKLY: 'SALES',
  MONTHLY: 'SALES',
  QUARTERLY: 'SALES',
  YEARLY: 'SALES',
  CUSTOM: 'SALES',
});

function toPlain(row) {
  if (!row) return null;
  return typeof row.get === 'function' ? row.get({ plain: true }) : row;
}

function sanitizeMetadataMerge(prior, incoming) {
  const base = prior && typeof prior === 'object' && !Array.isArray(prior) ? { ...prior } : {};
  if (!incoming || typeof incoming !== 'object' || Array.isArray(incoming)) return base;
  for (const [key, value] of Object.entries(incoming)) {
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
    if (PII_METADATA_KEY_RE.test(key)) continue;
    base[key] = value;
  }
  return base;
}

function pickAllowlistedDefinitionUpdate(fields = {}) {
  const out = {};
  for (const key of DEFINITION_UPDATE_ALLOWLIST) {
    if (!Object.prototype.hasOwnProperty.call(fields || {}, key)) continue;
    out[key] = fields[key];
  }
  return out;
}

function clampPagination(filters = {}) {
  const page = Math.max(1, Number(filters.page) || 1);
  const limit = Math.min(MAX_PAGE_SIZE, Math.max(1, Number(filters.limit) || DEFAULT_PAGE_SIZE));
  return { page, limit };
}

/**
 * Strip internal attributes from list DTOs; keep allowedRoles projection.
 */
function serializeDefinition(row, { list = false } = {}) {
  const plain = toPlain(row);
  if (!plain) return null;
  const data = {
    ...plain,
    allowedRoles: plain.metadata?.allowedRoles || plain.attributes?.allowedRoles || null,
  };
  if (list) {
    delete data.attributes;
  }
  return data;
}

function serializeExecution(row, { list = false } = {}) {
  const plain = toPlain(row);
  if (!plain) return null;
  const data = { ...plain };
  if (list) {
    delete data.attributes;
    // Avoid shipping full filter payloads in list views (PII risk)
    if (data.filtersApplied && typeof data.filtersApplied === 'object') {
      data.filtersApplied = {
        keys: Object.keys(data.filtersApplied),
        truncated: true,
      };
    }
  }
  return data;
}

function serializeExport(row, { list = false } = {}) {
  const plain = toPlain(row);
  if (!plain) return null;
  const data = { ...plain };
  // Never expose sensitive payloads on export metadata
  if (data.metadata && typeof data.metadata === 'object') {
    const { filters, filterPayload, rows, ...safeMeta } = data.metadata;
    data.metadata = {
      ...safeMeta,
      fileGenerated: safeMeta.fileGenerated === true ? true : false,
    };
  }
  if (list) delete data.attributes;
  return data;
}

function apiError(message, {
  status = 400,
  code = 'REPORTS_API_ERROR',
  errors = [],
  details = null,
} = {}) {
  const error = new Error(message);
  error.name = 'ReportsApiError';
  error.status = status;
  error.code = code;
  error.errors = errors;
  if (details) error.details = details;
  return error;
}

/**
 * Map hierarchy roles → logical Reports roles (Admin / Manager / Finance / Sales).
 * No dedicated FINANCE/MANAGER enum exists — ABP ≈ Manager; Admin includes Finance.
 */
function resolveLogicalRoles(hierarchyRole) {
  if (!hierarchyRole) return [];
  const role = String(hierarchyRole).toUpperCase();
  if (role === ROLES.ADMIN) return ['ADMIN', 'MANAGER', 'FINANCE', 'SALES'];
  if (role === ROLES.AREA_BUSINESS_PARTNER) return ['MANAGER', 'SALES'];
  if (role === ROLES.AREA_BUSINESS_COORDINATOR || role === ROLES.AREA_BUSINESS_EXECUTIVE) {
    return ['SALES'];
  }
  return [];
}

function canWriteDefinitions(logicalRoles) {
  return logicalRoles.includes('ADMIN') || logicalRoles.includes('MANAGER');
}

function canAccessBucket(logicalRoles, bucket) {
  if (logicalRoles.includes('ADMIN')) return true;
  if (bucket === 'FINANCE') return logicalRoles.includes('FINANCE');
  if (bucket === 'MANAGER') {
    return logicalRoles.includes('MANAGER');
  }
  return logicalRoles.includes('SALES')
    || logicalRoles.includes('MANAGER')
    || logicalRoles.includes('FINANCE');
}

function assertReportAccess(actor, { category = null, definition = null } = {}) {
  const logical = resolveLogicalRoles(actor?.role);
  if (!logical.length) {
    throw apiError('Access denied. Insufficient permissions for Reports Module.', {
      status: 403,
      code: 'REPORTS_ACCESS_DENIED',
    });
  }

  const plain = toPlain(definition);
  const allowedRoles = plain?.metadata?.allowedRoles
    || plain?.attributes?.allowedRoles
    || null;

  if (Array.isArray(allowedRoles) && allowedRoles.length) {
    const normalized = allowedRoles.map((r) => String(r).toUpperCase());
    const ok = normalized.some((r) => logical.includes(r));
    if (!ok) {
      throw apiError('Unauthorized execution of restricted report.', {
        status: 403,
        code: 'REPORT_EXECUTION_RESTRICTED',
        details: { allowedRoles: normalized },
      });
    }
  }

  const cat = String(category || plain?.category || 'CUSTOM').toUpperCase();
  const bucket = CATEGORY_ACCESS_BUCKET[cat] || 'SALES';
  if (!canAccessBucket(logical, bucket)) {
    throw apiError('Unauthorized execution of restricted report category.', {
      status: 403,
      code: 'REPORT_CATEGORY_RESTRICTED',
      details: { category: cat, required: bucket },
    });
  }

  return logical;
}

function assertDefinitionWrite(actor) {
  const logical = resolveLogicalRoles(actor?.role);
  if (!canWriteDefinitions(logical)) {
    throw apiError('Access denied. Definition mutations require Admin or Manager.', {
      status: 403,
      code: 'REPORTS_DEFINITION_WRITE_DENIED',
    });
  }
  return logical;
}

function runtimeOpts(actor, context = {}) {
  return {
    actorUserId: actor?.id ?? context.actorUserId ?? null,
    requestId: context.requestId || null,
  };
}

async function loadDefinitionOrThrow(idOrRef) {
  const raw = String(idOrRef || '').trim();
  if (!raw) {
    throw apiError('Report definition not found.', {
      status: 404,
      code: 'REPORT_DEFINITION_NOT_FOUND',
    });
  }

  let row = null;
  if (/^[0-9a-f-]{36}$/i.test(raw)) {
    row = await ReportDefinition.findByPk(raw);
  }
  if (!row) {
    row = await ReportDefinition.findOne({
      where: {
        [Op.or]: [
          { reportRef: raw },
          { reportCode: normalizeReportCode(raw) || raw },
        ],
      },
    });
  }
  if (!row) {
    throw apiError('Report definition not found.', {
      status: 404,
      code: 'REPORT_DEFINITION_NOT_FOUND',
    });
  }
  return row;
}

async function createDefinition(payload, actor, context = {}) {
  assertDefinitionWrite(actor);
  const opts = runtimeOpts(actor, context);
  const code = normalizeReportCode(payload.reportCode);
  if (!code) {
    throw apiError('Invalid reportCode.', { code: 'VALIDATION_ERROR', status: 400 });
  }

  const existing = await ReportDefinition.findOne({ where: { reportCode: code } });
  if (existing) {
    throw apiError('Report definition with this reportCode already exists.', {
      status: 409,
      code: 'REPORT_DEFINITION_EXISTS',
    });
  }

  // Prefer code-based refs; normalizeReportRef digit-pads numeric seeds and can collide.
  let reportRef;
  if (payload.reportRef && /^RPT[-_]/i.test(String(payload.reportRef).trim())) {
    reportRef = normalizeReportRef(payload.reportRef);
  } else if (payload.reportRef && !/\d/.test(String(payload.reportRef))) {
    reportRef = normalizeReportRef(payload.reportRef);
  } else {
    reportRef = `RPT-REF-${code}`.slice(0, 64);
  }

  const row = await ReportDefinition.create({
    reportRef,
    reportCode: code,
    reportName: payload.reportName,
    category: payload.category,
    description: payload.description || null,
    reportType: payload.reportType,
    supportedFilters: payload.supportedFilters || [],
    supportedColumns: payload.supportedColumns || [],
    defaultSort: payload.defaultSort || null,
    cacheTtlSeconds: payload.cacheTtlSeconds || 0,
    isExportable: payload.isExportable !== false,
    isSchedulable: Boolean(payload.isSchedulable),
    isActive: payload.isActive !== false,
    version: 1,
    metadata: sanitizeMetadataMerge({ source: CALLER }, payload.metadata || {}),
    attributes: {},
    createdBy: opts.actorUserId,
    updatedBy: opts.actorUserId,
  });

  return serializeDefinition(row);
}

async function getDefinition(idOrRef) {
  const row = await loadDefinitionOrThrow(idOrRef);
  return serializeDefinition(row);
}

async function updateDefinition(idOrRef, payload, actor, context = {}) {
  assertDefinitionWrite(actor);
  const opts = runtimeOpts(actor, context);
  const row = await loadDefinitionOrThrow(idOrRef);
  const allowlisted = pickAllowlistedDefinitionUpdate(payload);

  const updates = { updatedBy: opts.actorUserId };
  if (allowlisted.reportName !== undefined) updates.reportName = allowlisted.reportName;
  if (allowlisted.reportType !== undefined) updates.reportType = allowlisted.reportType;
  if (allowlisted.description !== undefined) updates.description = allowlisted.description;
  if (allowlisted.supportedFilters !== undefined) {
    updates.supportedFilters = allowlisted.supportedFilters;
  }
  if (allowlisted.supportedColumns !== undefined) {
    updates.supportedColumns = allowlisted.supportedColumns;
  }
  if (allowlisted.defaultSort !== undefined) updates.defaultSort = allowlisted.defaultSort;
  if (allowlisted.cacheTtlSeconds !== undefined) {
    updates.cacheTtlSeconds = allowlisted.cacheTtlSeconds;
  }
  if (allowlisted.isExportable !== undefined) updates.isExportable = allowlisted.isExportable;
  if (allowlisted.isSchedulable !== undefined) updates.isSchedulable = allowlisted.isSchedulable;
  if (allowlisted.isActive !== undefined) updates.isActive = allowlisted.isActive;

  // attributes are not mass-assigned from clients (M7)
  let metadata = row.metadata || {};
  if (allowlisted.metadata !== undefined) {
    metadata = sanitizeMetadataMerge(metadata, allowlisted.metadata);
  }
  if (allowlisted.allowedRoles !== undefined) {
    metadata = sanitizeMetadataMerge(metadata, { allowedRoles: allowlisted.allowedRoles });
  }
  updates.metadata = metadata;
  updates.version = Number(row.version || 1) + 1;

  await row.update(updates);
  await row.reload();
  return serializeDefinition(row);
}

async function deleteDefinition(idOrRef, actor, context = {}) {
  assertDefinitionWrite(actor);
  const opts = runtimeOpts(actor, context);
  const row = await loadDefinitionOrThrow(idOrRef);
  await row.update({
    isActive: false,
    updatedBy: opts.actorUserId,
    version: Number(row.version || 1) + 1,
    metadata: mergeMetadata(row.metadata, {
      deletedVia: CALLER,
      deletedRequestId: opts.requestId,
    }),
  });
  await row.destroy();
  const reloaded = await ReportDefinition.findByPk(row.id, { paranoid: false });
  return serializeDefinition(reloaded);
}

async function listDefinitions(filters = {}) {
  const { page, limit } = clampPagination(filters);
  const offset = (page - 1) * limit;
  const where = {};

  if (filters.reportRef) where.reportRef = { [Op.iLike]: `%${filters.reportRef}%` };
  if (filters.reportCode) {
    where.reportCode = {
      [Op.iLike]: `%${normalizeReportCode(filters.reportCode) || filters.reportCode}%`,
    };
  }
  if (filters.category) where.category = filters.category;
  if (filters.reportType) where.reportType = filters.reportType;
  if (filters.isActive !== undefined) where.isActive = filters.isActive;
  if (filters.dateFrom || filters.dateTo) {
    where.createdAt = {};
    if (filters.dateFrom) where.createdAt[Op.gte] = new Date(filters.dateFrom);
    if (filters.dateTo) where.createdAt[Op.lte] = new Date(filters.dateTo);
  }
  if (filters.search) {
    const like = `%${filters.search}%`;
    where[Op.or] = [
      { reportName: { [Op.iLike]: like } },
      { reportCode: { [Op.iLike]: like } },
      { reportRef: { [Op.iLike]: like } },
      { description: { [Op.iLike]: like } },
    ];
  }

  const { rows, count } = await ReportDefinition.findAndCountAll({
    where,
    order: [[filters.sort || 'createdAt', filters.order || 'DESC']],
    limit,
    offset,
    attributes: { exclude: ['attributes'] },
  });

  return {
    items: rows.map((row) => serializeDefinition(row, { list: true })),
    pagination: {
      page,
      limit,
      total: count,
      totalPages: Math.max(1, Math.ceil(count / limit)),
    },
  };
}

async function executeReport(payload, actor, context = {}) {
  const opts = runtimeOpts(actor, context);
  let definition = null;

  if (payload.reportRef || payload.reportCode) {
    definition = await loadDefinitionOrThrow(payload.reportRef || payload.reportCode);
    if (!definition.isActive) {
      throw apiError('Report definition is inactive.', {
        status: 400,
        code: 'REPORT_DEFINITION_INACTIVE',
      });
    }
  }

  const category = payload.category || definition?.category || 'CUSTOM';
  assertReportAccess(actor, { category, definition });

  const result = await reportsRuntime.executeReport({
    category,
    filters: payload.filters || {},
    grain: payload.grain,
    measures: payload.measures,
    groupBy: payload.groupBy,
    page: payload.page,
    limit: payload.limit,
    sort: payload.sort,
    order: payload.order,
    source: payload.source,
    exportFormat: payload.exportFormat,
    actorUserId: opts.actorUserId,
    requestId: opts.requestId,
  });

  return {
    ...result.data,
    execution: result.execution,
    export: result.export || null,
    definition: result.definition,
    executionRef: result.executionRef,
    requestId: result.requestId,
    durationMs: result.durationMs,
  };
}

async function executeReportByRef(reportRef, payload, actor, context = {}) {
  return executeReport({ ...payload, reportRef }, actor, context);
}

async function listDashboards(filters = {}) {
  const { page, limit } = clampPagination(filters);
  const offset = (page - 1) * limit;
  const where = {};

  if (filters.dashboardRef) {
    where.dashboardRef = { [Op.iLike]: `%${filters.dashboardRef}%` };
  }
  if (filters.dateFrom || filters.dateTo) {
    where.createdAt = {};
    if (filters.dateFrom) where.createdAt[Op.gte] = new Date(filters.dateFrom);
    if (filters.dateTo) where.createdAt[Op.lte] = new Date(filters.dateTo);
  }
  if (filters.search) {
    const like = `%${filters.search}%`;
    where[Op.or] = [
      { dashboardName: { [Op.iLike]: like } },
      { dashboardRef: { [Op.iLike]: like } },
    ];
  }

  const { rows, count } = await DashboardSummary.findAndCountAll({
    where,
    order: [[filters.sort || 'createdAt', filters.order || 'DESC']],
    limit,
    offset,
    attributes: { exclude: ['attributes'] },
  });

  return {
    items: rows.map((row) => {
      const plain = toPlain(row);
      if (plain) delete plain.attributes;
      return plain;
    }),
    pagination: {
      page,
      limit,
      total: count,
      totalPages: Math.max(1, Math.ceil(count / limit)),
    },
  };
}

async function getDashboard(dashboardRef) {
  const raw = String(dashboardRef || '').trim();
  let row = null;
  if (/^[0-9a-f-]{36}$/i.test(raw)) {
    row = await DashboardSummary.findByPk(raw);
  }
  if (!row) {
    const ref = normalizeDashboardRef(raw) || raw;
    row = await DashboardSummary.findOne({
      where: {
        [Op.or]: [
          { dashboardRef: raw },
          { dashboardRef: ref },
        ],
      },
    });
  }
  if (!row) {
    row = await DashboardSummary.findOne({
      where: { dashboardRef: { [Op.iLike]: `%${raw}%` } },
    });
  }
  if (!row) {
    throw apiError('Dashboard summary not found.', {
      status: 404,
      code: 'DASHBOARD_NOT_FOUND',
    });
  }
  return toPlain(row);
}

async function executeDashboard(dashboardKey, payload, actor, context = {}) {
  assertReportAccess(actor, { category: 'CUSTOM' });
  const opts = runtimeOpts(actor, context);
  const key = dashboardKey || 'ADMIN_HOME';

  try {
    const meta = await DashboardSummary.findOne({
      where: {
        dashboardRef: {
          [Op.iLike]: normalizeDashboardRef(key) || key,
        },
      },
    });
    const roleScope = meta?.metadata?.roleScope || meta?.layoutConfig?.roleScope;
    if (Array.isArray(roleScope) && roleScope.length) {
      const logical = resolveLogicalRoles(actor?.role);
      const ok = roleScope.some((r) => logical.includes(String(r).toUpperCase()));
      if (!ok) {
        throw apiError('Unauthorized dashboard access.', {
          status: 403,
          code: 'DASHBOARD_ACCESS_RESTRICTED',
        });
      }
    }
  } catch (error) {
    if (error.code === 'DASHBOARD_ACCESS_RESTRICTED') throw error;
  }

  const result = await reportsRuntime.executeDashboard({
    dashboardKey: key,
    filters: payload.filters || {},
    grain: payload.grain,
    title: payload.title,
    widgets: payload.widgets,
    layout: payload.layout,
    fullDefault: payload.fullDefault,
    exportFormat: payload.exportFormat,
    kpiOnly: payload.kpiOnly,
    kpiKeys: payload.kpiKeys,
    defaultDashboard: key === 'ADMIN_HOME' || key === 'DEFAULT',
    actorUserId: opts.actorUserId,
    requestId: opts.requestId,
  });

  return {
    ...result.data,
    execution: result.execution,
    export: result.export || null,
    definition: result.definition,
    executionRef: result.executionRef,
    requestId: result.requestId,
    durationMs: result.durationMs,
  };
}

async function executeDefaultDashboard(payload, actor, context = {}) {
  return executeDashboard('ADMIN_HOME', { ...payload, defaultDashboard: true }, actor, context);
}

async function executeDashboardWidgets(dashboardRef, payload, actor, context = {}) {
  if (!payload.widgets || !payload.widgets.length) {
    throw apiError('widgets array is required.', {
      status: 400,
      code: 'VALIDATION_ERROR',
      errors: [{ field: 'widgets', message: 'widgets is required' }],
    });
  }
  return executeDashboard(dashboardRef, payload, actor, context);
}

async function executeKpis(payload, actor, context = {}) {
  assertReportAccess(actor, { category: 'CUSTOM' });
  const opts = runtimeOpts(actor, context);
  const result = await reportsRuntime.executeKpis({
    kpiKeys: payload.kpiKeys,
    filters: payload.filters || {},
    dashboardKey: payload.dashboardKey || 'KPI_PACK',
    exportFormat: payload.exportFormat,
    actorUserId: opts.actorUserId,
    requestId: opts.requestId,
  });

  return {
    ...result.data,
    execution: result.execution,
    export: result.export || null,
    executionRef: result.executionRef,
    requestId: result.requestId,
    durationMs: result.durationMs,
  };
}

async function listExecutions(filters = {}) {
  const { page, limit } = clampPagination(filters);
  const offset = (page - 1) * limit;
  const where = {};

  if (filters.executionStatus) where.executionStatus = filters.executionStatus;
  if (filters.requestedBy != null) where.requestedBy = filters.requestedBy;
  if (filters.requestId) where.requestId = { [Op.iLike]: `%${filters.requestId}%` };
  if (filters.dateFrom || filters.dateTo) {
    where.startedAt = {};
    if (filters.dateFrom) where.startedAt[Op.gte] = new Date(filters.dateFrom);
    if (filters.dateTo) where.startedAt[Op.lte] = new Date(filters.dateTo);
  }

  const include = [{
    model: ReportDefinition,
    as: 'reportDefinition',
    required: Boolean(filters.reportRef || filters.reportCode || filters.category),
    where: {},
    attributes: { exclude: ['attributes'] },
  }];

  if (filters.reportRef) {
    include[0].where.reportRef = { [Op.iLike]: `%${filters.reportRef}%` };
  }
  if (filters.reportCode) {
    include[0].where.reportCode = {
      [Op.iLike]: `%${normalizeReportCode(filters.reportCode) || filters.reportCode}%`,
    };
  }
  if (filters.category) include[0].where.category = filters.category;
  if (!Object.keys(include[0].where).length) delete include[0].where;

  const { rows, count } = await ReportExecution.findAndCountAll({
    where,
    include,
    order: [[filters.sort || 'startedAt', filters.order || 'DESC']],
    limit,
    offset,
    distinct: true,
    attributes: { exclude: ['attributes'] },
  });

  return {
    items: rows.map((row) => {
      const plain = serializeExecution(row, { list: true });
      return {
        ...plain,
        reportDefinition: serializeDefinition(row.reportDefinition, { list: true }),
      };
    }),
    pagination: {
      page,
      limit,
      total: count,
      totalPages: Math.max(1, Math.ceil(count / limit)),
    },
  };
}

async function getExecution(executionRef) {
  const loaded = await reportsRuntime.getExecution(executionRef);
  if (!loaded) {
    throw apiError('Report execution not found.', {
      status: 404,
      code: 'REPORT_EXECUTION_NOT_FOUND',
    });
  }
  return loaded;
}

async function registerExport(payload, actor, context = {}) {
  const opts = runtimeOpts(actor, context);
  const loaded = await reportsRuntime.getExecution(payload.executionId || payload.executionRef);
  if (!loaded) {
    throw apiError('Report execution not found.', {
      status: 404,
      code: 'REPORT_EXECUTION_NOT_FOUND',
    });
  }
  assertReportAccess(actor, {
    category: loaded.definition?.category,
    definition: loaded.definition,
  });

  const result = await reportsRuntime.registerExport({
    executionId: payload.executionId || loaded.execution.id,
    executionRef: payload.executionRef,
    exportFormat: payload.exportFormat,
    fileName: payload.fileName,
    actorUserId: opts.actorUserId,
    requestId: opts.requestId,
  });

  return {
    export: serializeExport(result.export),
    execution: serializeExecution(result.execution),
    requestId: result.requestId,
    meta: result.meta,
  };
}

async function listExports(filters = {}) {
  const { page, limit } = clampPagination(filters);
  const offset = (page - 1) * limit;
  const where = {};

  if (filters.exportStatus) where.exportStatus = filters.exportStatus;
  if (filters.exportFormat) where.exportFormat = filters.exportFormat;
  if (filters.requestedBy != null) where.requestedBy = filters.requestedBy;
  if (filters.dateFrom || filters.dateTo) {
    where.createdAt = {};
    if (filters.dateFrom) where.createdAt[Op.gte] = new Date(filters.dateFrom);
    if (filters.dateTo) where.createdAt[Op.lte] = new Date(filters.dateTo);
  }

  const include = [];
  if (filters.executionRef || filters.requestId) {
    include.push({
      model: ReportExecution,
      as: 'execution',
      required: true,
      attributes: { exclude: ['attributes', 'filtersApplied'] },
      where: {
        ...(filters.executionRef
          ? { executionRef: { [Op.iLike]: `%${filters.executionRef}%` } }
          : {}),
        ...(filters.requestId
          ? { requestId: { [Op.iLike]: `%${filters.requestId}%` } }
          : {}),
      },
    });
  }

  const { rows, count } = await ReportExport.findAndCountAll({
    where,
    include,
    order: [[filters.sort || 'createdAt', filters.order || 'DESC']],
    limit,
    offset,
    distinct: true,
    attributes: { exclude: ['attributes'] },
  });

  return {
    items: rows.map((row) => {
      const plain = serializeExport(row, { list: true });
      return {
        ...plain,
        execution: row.execution
          ? serializeExecution(row.execution, { list: true })
          : null,
      };
    }),
    pagination: {
      page,
      limit,
      total: count,
      totalPages: Math.max(1, Math.ceil(count / limit)),
    },
  };
}

async function getExport(exportRef) {
  const raw = String(exportRef || '').trim();
  let row = null;
  if (/^[0-9a-f-]{36}$/i.test(raw)) {
    row = await ReportExport.findByPk(raw, {
      include: [{ association: 'execution' }],
    });
  }
  if (!row) {
    row = await ReportExport.findOne({
      where: { exportRef: raw },
      include: [{ association: 'execution' }],
    });
  }
  if (!row) {
    throw apiError('Report export not found.', {
      status: 404,
      code: 'REPORT_EXPORT_NOT_FOUND',
    });
  }
  return {
    export: serializeExport(row),
    execution: serializeExecution(row.execution),
  };
}

module.exports = {
  CALLER,
  CATEGORY_ACCESS_BUCKET,
  resolveLogicalRoles,
  assertReportAccess,
  assertDefinitionWrite,
  sanitizeMetadataMerge,
  pickAllowlistedDefinitionUpdate,
  clampPagination,
  createDefinition,
  getDefinition,
  updateDefinition,
  deleteDefinition,
  listDefinitions,
  executeReport,
  executeReportByRef,
  listDashboards,
  getDashboard,
  executeDashboard,
  executeDefaultDashboard,
  executeDashboardWidgets,
  executeKpis,
  listExecutions,
  getExecution,
  registerExport,
  listExports,
  getExport,
  reportsRuntime,
  DEFINITION_UPDATE_ALLOWLIST,
  MAX_PAGE_SIZE,
};
