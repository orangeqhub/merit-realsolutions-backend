'use strict';

/**
 * Reports Module Milestone 5 — Runtime Integration verification.
 * Prints REPORTS_M5_VERIFY_OK on success.
 */
require('dotenv').config();

const fs = require('fs');
const path = require('path');
const { Op } = require('sequelize');
const db = require('../models');
const { migrateReportsModuleV1 } = require('../bootstrap/schemaPatches');
const reportsRuntime = require('../services/reports/reportsRuntime');
const legacyFacade = require('../services/reports/legacyReportsFacade');
const aggregationEngine = require('../services/reports/reportAggregationEngine');
const dashboardEngine = require('../services/reports/dashboardAnalyticsEngine');

const ROOT = path.join(__dirname, '..');
const MARKER = 'M5-VERIFY';

function assert(failures, condition, label) {
  if (!condition) failures.push(label);
}

function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

async function cleanup() {
  const defs = await db.ReportDefinition.findAll({
    where: {
      [Op.or]: [
        { reportCode: { [Op.like]: `%${MARKER}%` } },
        { reportCode: { [Op.in]: ['BOOKING', 'DASHBOARD_KPI_PACK', 'DASHBOARD_ADMIN_HOME', 'DASHBOARD_LEGACY_FINANCE'] } },
        { 'metadata.autoProvisioned': true },
      ],
    },
    paranoid: false,
  }).catch(() => []);

  // Broader cleanup by execution requestId / refs
  const executions = await db.ReportExecution.findAll({
    where: {
      [Op.or]: [
        { requestId: { [Op.like]: 'm5-%' } },
        { executionRef: { [Op.like]: 'RPT-EXE-%' } },
      ],
    },
    paranoid: false,
    limit: 200,
  }).catch(() => []);

  for (const exe of executions) {
    await db.ReportExport.destroy({ where: { executionId: exe.id }, force: true }).catch(() => undefined);
    await exe.destroy({ force: true }).catch(() => undefined);
  }

  for (const def of defs) {
    const ex = await db.ReportExecution.findAll({
      where: { reportDefinitionId: def.id },
      paranoid: false,
    });
    for (const row of ex) {
      await db.ReportExport.destroy({ where: { executionId: row.id }, force: true }).catch(() => undefined);
      await row.destroy({ force: true }).catch(() => undefined);
    }
    await def.destroy({ force: true }).catch(() => undefined);
  }

  await db.DashboardSummary.destroy({
    where: { dashboardRef: { [Op.like]: 'RPT-DASH-%' } },
    force: true,
  }).catch(() => undefined);
}

async function main() {
  const failures = [];

  await db.sequelize.authenticate();
  await migrateReportsModuleV1();
  await cleanup();

  assert(failures, fs.existsSync(path.join(ROOT, 'services/reports/reportsRuntime.js')), 'file_runtime');
  assert(failures, fs.existsSync(path.join(ROOT, 'services/reports/legacyReportsFacade.js')), 'file_facade');

  // Wiring
  assert(failures, reportsRuntime.reportAggregationEngine === aggregationEngine, 'runtime_agg');
  assert(failures, reportsRuntime.dashboardAnalyticsEngine === dashboardEngine, 'runtime_dash');
  assert(failures, legacyFacade.reportsRuntime === reportsRuntime, 'facade_runtime');

  const runtimeSrc = read('services/reports/reportsRuntime.js');
  assert(failures, /ReportExecution\.create|persistExecution/.test(runtimeSrc), 'runtime_persists_execution');
  assert(failures, /ReportExport\.create|persistExportMetadata/.test(runtimeSrc), 'runtime_persists_export');
  assert(failures, /runInTransaction|sequelize\.transaction/.test(runtimeSrc), 'runtime_tx');
  assert(failures, /requestId/.test(runtimeSrc) && /executionRef/.test(runtimeSrc), 'runtime_correlation');
  // Aggregation remains read-only — no upstream business writes in runtime
  assert(failures, !/Booking\.create|Payment\.update|Customer\.destroy/.test(runtimeSrc), 'runtime_no_business_writes');

  // Report execution + audit
  const reportResult = await reportsRuntime.executeReport({
    category: 'BOOKING',
    filters: {},
    grain: 'MONTHLY',
    actorUserId: 1,
    requestId: 'm5-report-corr-001',
    exportFormat: 'CSV',
  });

  assert(failures, reportResult.success === true, 'report_success');
  assert(failures, reportResult.requestId === 'm5-report-corr-001', 'report_request_id');
  assert(failures, Boolean(reportResult.executionRef), 'report_execution_ref');
  assert(failures, reportResult.execution?.executionStatus === 'SUCCEEDED', 'report_exec_status');
  assert(failures, reportResult.execution?.requestId === 'm5-report-corr-001', 'report_exec_request_id');
  assert(failures, Boolean(reportResult.execution?.filtersApplied), 'report_exec_filters');
  assert(failures, Boolean(reportResult.execution?.resultSummary), 'report_exec_summary');
  assert(failures, typeof reportResult.execution?.durationMs === 'number', 'report_exec_duration');
  assert(failures, Boolean(reportResult.execution?.startedAt), 'report_exec_started');
  assert(failures, Boolean(reportResult.execution?.completedAt), 'report_exec_completed');
  assert(failures, reportResult.export?.exportFormat === 'CSV', 'report_export_format');
  assert(failures, reportResult.export?.exportStatus === 'QUEUED', 'report_export_queued');
  assert(failures, reportResult.export?.metadata?.fileGenerated === false, 'report_export_no_file');
  assert(failures, reportResult.data?.meta?.readOnly === true, 'report_dto_readonly');

  // Persisted in DB
  const execRow = await db.ReportExecution.findByPk(reportResult.execution.id);
  assert(failures, Boolean(execRow), 'report_exec_persisted');
  const exportRow = await db.ReportExport.findByPk(reportResult.export.id);
  assert(failures, Boolean(exportRow), 'report_export_persisted');

  // KPI execution
  const kpiResult = await reportsRuntime.executeKpis({
    kpiKeys: ['TOTAL_BOOKINGS', 'TODAYS_COLLECTIONS', 'OUTSTANDING_AMOUNT'],
    actorUserId: 1,
    requestId: 'm5-kpi-corr-001',
  });
  assert(failures, kpiResult.success === true, 'kpi_success');
  assert(failures, Array.isArray(kpiResult.data?.kpis) && kpiResult.data.kpis.length === 3, 'kpi_count');
  assert(failures, kpiResult.execution?.executionStatus === 'SUCCEEDED', 'kpi_exec_status');

  // Dashboard summary execution
  const dashResult = await reportsRuntime.executeDashboard({
    dashboardKey: 'ADMIN_HOME',
    actorUserId: 1,
    requestId: 'm5-dash-corr-001',
    exportFormat: 'PDF',
  });
  assert(failures, dashResult.success === true, 'dash_success');
  assert(failures, dashResult.execution?.executionStatus === 'SUCCEEDED', 'dash_exec_status');
  assert(failures, dashResult.export?.exportFormat === 'PDF', 'dash_export_pdf');
  assert(failures, Boolean(dashResult.data?.kpis || dashResult.data?.widgets || dashResult.data?.mode), 'dash_data');

  const dashMeta = await db.DashboardSummary.findOne({
    where: { dashboardRef: { [Op.iLike]: '%ADMIN_HOME%' } },
  });
  assert(failures, Boolean(dashMeta), 'dashboard_summary_persisted');

  // Widget subset
  const subset = await reportsRuntime.executeDashboard({
    dashboardKey: 'M5_SUBSET',
    requestId: 'm5-subset-001',
    widgets: [
      { id: 'k1', widgetType: 'KPI_CARD', kpiKey: 'TOTAL_VENTURES', title: 'Ventures' },
    ],
  });
  assert(failures, subset.success === true && subset.data?.widgets?.length === 1, 'dash_subset');

  // Register export against existing execution
  const registered = await reportsRuntime.registerExport({
    executionId: reportResult.execution.id,
    exportFormat: 'XLSX',
    actorUserId: 1,
    requestId: 'm5-export-reg-001',
  });
  assert(failures, registered.success === true, 'export_register_success');
  assert(failures, registered.export?.exportFormat === 'XLSX', 'export_register_format');
  assert(failures, registered.meta?.fileGenerated === false, 'export_register_no_file');

  // getExecution
  const loaded = await reportsRuntime.getExecution(reportResult.executionRef);
  assert(failures, Boolean(loaded?.execution?.id), 'get_execution');
  assert(failures, Array.isArray(loaded.exports) && loaded.exports.length >= 1, 'get_execution_exports');

  // Legacy facade BC
  const legacy = await legacyFacade.getFinancialReports({}, {
    actorUserId: 1,
    requestId: 'm5-legacy-001',
    includeModuleKpis: true,
  });
  assert(failures, Boolean(legacy.summary || legacy.paymentMethods || legacy.generatedAt), 'legacy_shape');
  assert(failures, Boolean(legacy.moduleReports), 'legacy_module_enrichment');

  // Upstream unaffected
  assert(failures, Boolean(db.Booking) && Boolean(db.Payment) && Boolean(db.Customer), 'upstream_models');
  assert(
    failures,
    Boolean(db.Booking.associations?.payments) || Boolean(db.Payment.associations?.booking),
    'upstream_assoc'
  );

  // Runtime milestone: REST may exist from M6+; controller must stay thin.
  const controllerPath = path.join(ROOT, 'controllers/reportsModuleController.js');
  if (fs.existsSync(controllerPath)) {
    const controllerSrc = fs.readFileSync(controllerPath, 'utf8');
    assert(failures, /reportsApiService/.test(controllerSrc), 'controller_thin_api');
    assert(failures, !/require\('\.\.\/models/.test(controllerSrc), 'controller_no_models');
  }

  // Finance / admin wiring present
  assert(
    failures,
    /legacyReportsFacade|moduleReports/.test(read('services/financeModuleService.js')),
    'finance_wired'
  );
  assert(
    failures,
    /legacyReportsFacade|moduleDashboard/.test(read('services/adminDashboardService.js')),
    'admin_wired'
  );

  await cleanup();

  if (failures.length) {
    console.error('REPORTS_M5_VERIFY_FAILED', failures);
    process.exitCode = 1;
  } else {
    console.log('REPORTS_M5_VERIFY_OK');
  }

  await db.sequelize.close();
}

main().catch(async (error) => {
  console.error('REPORTS_M5_VERIFY_ERROR', error);
  process.exitCode = 1;
  try { await db.sequelize.close(); } catch { /* ignore */ }
});
