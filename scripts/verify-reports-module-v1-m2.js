'use strict';

/**
 * Reports Module Milestone 2 — models, associations, constants, helpers.
 * Prints REPORTS_M2_VERIFY_OK on success.
 */
require('dotenv').config();

const db = require('../models');
const reportsModuleConstants = require('../constants/reportsModule');
const helpers = require('../utils/reportDomainHelpers');
const { migrateReportsModuleV1 } = require('../bootstrap/schemaPatches');

const REQUIRED_MODELS = [
  'ReportDefinition',
  'DashboardSummary',
  'SavedReportFilter',
  'ReportExecution',
  'ReportExport',
  // Upstream still boots
  'Booking',
  'Payment',
  'Customer',
  'User',
];

const REPORT_MODELS = [
  'ReportDefinition',
  'DashboardSummary',
  'SavedReportFilter',
  'ReportExecution',
  'ReportExport',
];

const AUDIT_ATTRS = [
  'version',
  'metadata',
  'attributes',
  'createdBy',
  'updatedBy',
  'deletedAt',
];

const REQUIRED_ASSOCIATIONS = {
  ReportDefinition: ['savedFilters', 'executions'],
  SavedReportFilter: ['reportDefinition'],
  ReportExecution: ['reportDefinition', 'exports'],
  ReportExport: ['execution'],
};

const REQUIRED_HELPERS = [
  'normalizeReportCode',
  'normalizeReportRef',
  'normalizeExecutionRef',
  'normalizeExportRef',
  'buildExecutionSummary',
  'sanitizeReportFilters',
  'calculateDuration',
  'isExportComplete',
];

function assert(failures, condition, label) {
  if (!condition) failures.push(label);
}

async function main() {
  const failures = [];

  await db.sequelize.authenticate();
  await migrateReportsModuleV1();

  for (const name of REQUIRED_MODELS) {
    assert(failures, Boolean(db[name]), `missing_model:${name}`);
  }

  const ReportDefinition = db.ReportDefinition;
  if (ReportDefinition) {
    const attrs = Object.keys(ReportDefinition.rawAttributes || {});
    for (const key of [
      'id', 'reportRef', 'reportCode', 'reportName', 'category', 'description',
      'reportType', 'supportedFilters', 'supportedColumns', 'defaultSort',
      'cacheTtlSeconds', 'isExportable', 'isSchedulable', 'isActive',
      ...AUDIT_ATTRS,
    ]) {
      assert(failures, attrs.includes(key), `definition_attr:${key}`);
    }
    assert(failures, ReportDefinition.tableName === 'report_definitions', 'definition_table_name');
    assert(failures, ReportDefinition.options.paranoid === true, 'definition_paranoid');
    assert(failures, ReportDefinition.rawAttributes.id.type.key === 'UUID', 'definition_uuid_pk');
    assert(failures, Array.isArray(ReportDefinition.CATEGORIES), 'definition_categories_static');
    assert(failures, Array.isArray(ReportDefinition.TYPES), 'definition_types_static');
  }

  if (db.DashboardSummary) {
    const attrs = Object.keys(db.DashboardSummary.rawAttributes || {});
    for (const key of ['id', 'dashboardRef', 'dashboardName', 'widgetDefinitions', 'layoutConfig', ...AUDIT_ATTRS]) {
      assert(failures, attrs.includes(key), `dashboard_attr:${key}`);
    }
    assert(failures, db.DashboardSummary.tableName === 'dashboard_summaries', 'dashboard_table_name');
    assert(failures, db.DashboardSummary.options.paranoid === true, 'dashboard_paranoid');
  }

  if (db.SavedReportFilter) {
    const attrs = Object.keys(db.SavedReportFilter.rawAttributes || {});
    for (const key of [
      'id', 'filterRef', 'reportDefinitionId', 'filterName', 'filterConfig',
      'isDefault', 'ownerUserId', ...AUDIT_ATTRS,
    ]) {
      assert(failures, attrs.includes(key), `filter_attr:${key}`);
    }
  }

  if (db.ReportExecution) {
    const attrs = Object.keys(db.ReportExecution.rawAttributes || {});
    for (const key of [
      'id', 'executionRef', 'reportDefinitionId', 'requestedBy', 'executionStatus',
      'startedAt', 'completedAt', 'durationMs', 'filtersApplied', 'resultSummary',
      'requestId', ...AUDIT_ATTRS,
    ]) {
      assert(failures, attrs.includes(key), `execution_attr:${key}`);
    }
    assert(failures, Array.isArray(db.ReportExecution.STATUSES), 'execution_statuses_static');
  }

  if (db.ReportExport) {
    const attrs = Object.keys(db.ReportExport.rawAttributes || {});
    for (const key of [
      'id', 'exportRef', 'executionId', 'exportFormat', 'exportStatus',
      'fileName', 'requestedBy', 'expiresAt', ...AUDIT_ATTRS,
    ]) {
      assert(failures, attrs.includes(key), `export_attr:${key}`);
    }
    assert(failures, Array.isArray(db.ReportExport.STATUSES), 'export_statuses_static');
    assert(failures, Array.isArray(db.ReportExport.FORMATS), 'export_formats_static');
  }

  // Audit / soft-delete on all Reports Module models
  for (const name of REPORT_MODELS) {
    const model = db[name];
    if (!model) continue;
    const attrs = Object.keys(model.rawAttributes || {});
    for (const col of AUDIT_ATTRS) {
      assert(failures, attrs.includes(col), `audit_attr:${name}.${col}`);
    }
    assert(failures, model.options.paranoid === true, `paranoid:${name}`);
    assert(failures, model.rawAttributes.id && model.rawAttributes.id.type.key === 'UUID', `uuid_pk:${name}`);
  }

  // Associations
  for (const [modelName, aliases] of Object.entries(REQUIRED_ASSOCIATIONS)) {
    const model = db[modelName];
    if (!model) continue;
    const associations = model.associations || {};
    for (const alias of aliases) {
      assert(failures, Boolean(associations[alias]), `assoc:${modelName}.${alias}`);
    }
  }

  // Dashboard remains independent (no required hasMany to definitions)
  if (db.DashboardSummary) {
    const assocKeys = Object.keys(db.DashboardSummary.associations || {});
    assert(
      failures,
      !assocKeys.includes('reportDefinition') && !assocKeys.includes('executions'),
      'dashboard_independent'
    );
  }

  // Constants
  assert(
    failures,
    reportsModuleConstants.REPORT_CATEGORIES.includes('SALES')
      && reportsModuleConstants.ReportCategory.includes('CUSTOM'),
    'constants_report_category'
  );
  assert(
    failures,
    reportsModuleConstants.REPORT_TYPES.includes('TABULAR')
      && reportsModuleConstants.ReportType.includes('KPI'),
    'constants_report_type'
  );
  assert(
    failures,
    reportsModuleConstants.EXECUTION_STATUSES.includes('QUEUED')
      && reportsModuleConstants.ExecutionStatus.includes('SUCCEEDED'),
    'constants_execution_status'
  );
  assert(
    failures,
    reportsModuleConstants.EXPORT_STATUSES.includes('READY')
      && reportsModuleConstants.ExportStatus.includes('FAILED'),
    'constants_export_status'
  );
  assert(
    failures,
    reportsModuleConstants.EXPORT_FORMATS.includes('CSV')
      && reportsModuleConstants.ExportFormat.includes('PDF'),
    'constants_export_format'
  );
  assert(
    failures,
    reportsModuleConstants.DASHBOARD_WIDGET_TYPES.includes('KPI')
      && reportsModuleConstants.DashboardWidgetType.includes('CHART'),
    'constants_widget_type'
  );
  assert(
    failures,
    reportsModuleConstants.CACHE_POLICIES.includes('NONE')
      && reportsModuleConstants.CachePolicy.includes('SHORT'),
    'constants_cache_policy'
  );

  // Helpers
  for (const name of REQUIRED_HELPERS) {
    assert(failures, typeof helpers[name] === 'function', `helper_missing:${name}`);
  }

  assert(failures, helpers.normalizeReportCode('sales-summary') === 'SALES_SUMMARY', 'helper_report_code');
  assert(failures, helpers.normalizeReportRef('12') === 'RPT-REF-000012', 'helper_report_ref');
  assert(failures, helpers.normalizeExecutionRef('7') === 'RPT-EXE-000007', 'helper_execution_ref');
  assert(failures, helpers.normalizeExportRef('3') === 'RPT-EXP-000003', 'helper_export_ref');

  const sanitized = helpers.sanitizeReportFilters({
    dateFrom: '2026-01-01',
    aadhaar: '123456789012',
    pan: 'ABCDE1234F',
    token: 'secret',
    ventureId: 9,
    unknownKey: 'drop-me',
  });
  assert(failures, sanitized.dateFrom === '2026-01-01' && sanitized.ventureId === 9, 'helper_sanitize_keep');
  assert(
    failures,
    sanitized.aadhaar === undefined
      && sanitized.pan === undefined
      && sanitized.token === undefined
      && sanitized.unknownKey === undefined,
    'helper_sanitize_strip'
  );

  const started = new Date('2026-07-26T10:00:00.000Z');
  const ended = new Date('2026-07-26T10:00:01.500Z');
  assert(failures, helpers.calculateDuration(started, ended) === 1500, 'helper_duration');

  assert(failures, helpers.isExportComplete('READY') === true, 'helper_export_complete_ready');
  assert(failures, helpers.isExportComplete('QUEUED') === false, 'helper_export_complete_queued');
  assert(failures, helpers.isExportComplete({ exportStatus: 'FAILED' }) === true, 'helper_export_complete_row');

  const summary = helpers.buildExecutionSummary({
    status: 'succeeded',
    rowCount: 10,
    total: 100,
    page: 1,
    limit: 10,
    measures: ['count', 'sum'],
    cached: true,
  });
  assert(failures, summary.status === 'SUCCEEDED' && summary.rowCount === 10, 'helper_execution_summary');
  assert(failures, Array.isArray(summary.measures) && summary.cached === true, 'helper_execution_summary_measures');

  // Smoke create/destroy (paranoid) without aggregation logic
  const def = await db.ReportDefinition.create({
    reportRef: helpers.normalizeReportRef(`m2-${Date.now()}`),
    reportCode: helpers.normalizeReportCode(`M2_SMOKE_${Date.now()}`),
    reportName: 'M2 Smoke Definition',
    category: 'CUSTOM',
    reportType: 'TABULAR',
    supportedFilters: ['dateFrom', 'dateTo'],
    supportedColumns: ['id', 'name'],
    version: 1,
    metadata: {},
    attributes: {},
  });
  assert(failures, Boolean(def.id), 'smoke_definition_create');

  const execution = await db.ReportExecution.create({
    executionRef: helpers.normalizeExecutionRef(`m2e-${Date.now()}`),
    reportDefinitionId: def.id,
    executionStatus: 'QUEUED',
    filtersApplied: helpers.sanitizeReportFilters({ dateFrom: '2026-01-01' }),
    resultSummary: helpers.buildExecutionSummary({ status: 'QUEUED' }),
    requestId: 'm2-smoke-request',
    version: 1,
    metadata: {},
    attributes: {},
  });
  assert(failures, Boolean(execution.id), 'smoke_execution_create');

  const exp = await db.ReportExport.create({
    exportRef: helpers.normalizeExportRef(`m2x-${Date.now()}`),
    executionId: execution.id,
    exportFormat: 'CSV',
    exportStatus: 'QUEUED',
    version: 1,
    metadata: {},
    attributes: {},
  });
  assert(failures, Boolean(exp.id), 'smoke_export_create');

  const reloaded = await db.ReportDefinition.findByPk(def.id, {
    include: [
      { association: 'executions', include: [{ association: 'exports' }] },
    ],
  });
  assert(failures, Boolean(reloaded), 'smoke_reload');
  assert(failures, (reloaded.executions || []).length >= 1, 'smoke_assoc_executions');
  assert(failures, (reloaded.executions[0].exports || []).length >= 1, 'smoke_assoc_exports');

  await exp.destroy({ force: true });
  await execution.destroy({ force: true });
  await def.destroy({ force: true });

  // Upstream associations still intact
  assert(failures, Boolean(db.Booking.associations), 'upstream_booking_assoc');
  assert(failures, Boolean(db.Payment.associations), 'upstream_payment_assoc');
  assert(failures, Boolean(db.Customer.associations), 'upstream_customer_assoc');

  if (failures.length) {
    console.error('REPORTS_M2_VERIFY_FAILED', failures);
    process.exitCode = 1;
  } else {
    console.log('REPORTS_M2_VERIFY_OK');
  }

  await db.sequelize.close();
}

main().catch(async (error) => {
  console.error('REPORTS_M2_VERIFY_ERROR', error);
  process.exitCode = 1;
  try { await db.sequelize.close(); } catch { /* ignore */ }
});
