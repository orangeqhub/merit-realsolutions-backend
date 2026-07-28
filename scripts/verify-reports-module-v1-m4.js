'use strict';

/**
 * Reports Module Milestone 4 — Dashboard & Analytics Engine verification.
 * Prints REPORTS_M4_VERIFY_OK on success.
 */
require('dotenv').config();

const fs = require('fs');
const path = require('path');
const db = require('../models');
const { migrateReportsModuleV1 } = require('../bootstrap/schemaPatches');
const dashboardEngine = require('../services/reports/dashboardAnalyticsEngine');
const validators = require('../services/reports/dashboardValidators');
const policies = require('../services/reports/dashboardPolicies');
const errors = require('../services/reports/dashboardErrors');
const aggregationEngine = require('../services/reports/reportAggregationEngine');

const ROOT = path.join(__dirname, '..');

function assert(failures, condition, label) {
  if (!condition) failures.push(label);
}

function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

function isPlainDto(value) {
  if (value == null || typeof value !== 'object') return true;
  if (typeof value.get === 'function') return false;
  return true;
}

async function main() {
  const failures = [];

  await db.sequelize.authenticate();
  await migrateReportsModuleV1();

  for (const rel of [
    'services/reports/dashboardAnalyticsEngine.js',
    'services/reports/dashboardValidators.js',
    'services/reports/dashboardPolicies.js',
    'services/reports/dashboardErrors.js',
  ]) {
    assert(failures, fs.existsSync(path.join(ROOT, rel)), `file:${rel}`);
  }

  // Errors
  assert(failures, typeof errors.DashboardAnalyticsError === 'function', 'err_base');
  assert(failures, typeof errors.InvalidDashboardError === 'function', 'err_invalid');
  assert(failures, typeof errors.UnsupportedWidgetError === 'function', 'err_widget');
  assert(failures, typeof errors.KpiGenerationError === 'function', 'err_kpi');

  // Policies / catalogs
  assert(failures, policies.DASHBOARD_KPI_KEYS.includes('TOTAL_VENTURES'), 'kpi_catalog');
  assert(failures, policies.DASHBOARD_KPI_KEYS.includes('BOOKING_CONVERSION_RATE'), 'kpi_conversion');
  assert(failures, policies.DASHBOARD_WIDGET_TYPES.includes('KPI_CARD'), 'widget_kpi_card');
  assert(failures, policies.DASHBOARD_WIDGET_TYPES.includes('LINE_CHART'), 'widget_line');
  assert(failures, policies.DASHBOARD_CHART_TYPES.includes('PIE'), 'chart_pie');
  assert(failures, policies.MAX_WIDGETS_PER_DASHBOARD >= 10, 'policy_max_widgets');

  // Engine consumes aggregation engine
  assert(
    failures,
    dashboardEngine.reportAggregationEngine === aggregationEngine,
    'uses_aggregation_engine'
  );

  const src = read('services/reports/dashboardAnalyticsEngine.js');
  assert(failures, /reportAggregationEngine/.test(src), 'src_requires_aggregation');
  assert(failures, !/CompanyVenture\.|PlotInventoryPlot\.|Booking\.|Payment\.|Customer\./.test(src), 'no_direct_models');
  assert(failures, !/\.create\s*\(/.test(src), 'readonly_no_create');
  assert(failures, !/\.update\s*\(/.test(src), 'readonly_no_update');
  assert(failures, !/\.destroy\s*\(/.test(src), 'readonly_no_destroy');

  // Validation failures
  let threw = false;
  try {
    validators.validateKpiKey('NOT_A_KPI');
  } catch (error) {
    threw = true;
    assert(failures, error.name === 'InvalidDashboardError', 'validate_kpi_type');
  }
  assert(failures, threw, 'validate_kpi_thrown');

  threw = false;
  try {
    validators.validateWidgetType('SPACE_LASER');
  } catch (error) {
    threw = true;
    assert(failures, error.name === 'UnsupportedWidgetError', 'validate_widget_type');
  }
  assert(failures, threw, 'validate_widget_thrown');

  // KPI generation samples
  const sampleKpis = [
    'TOTAL_VENTURES',
    'TOTAL_LAYOUTS',
    'TOTAL_PLOTS',
    'AVAILABLE_PLOTS',
    'TOTAL_CUSTOMERS',
    'TOTAL_BOOKINGS',
    'TODAYS_BOOKINGS',
    'MONTHLY_COLLECTIONS',
    'OUTSTANDING_AMOUNT',
    'COLLECTION_PERCENTAGE',
    'AVERAGE_BOOKING_VALUE',
    'BOOKING_CONVERSION_RATE',
  ];

  for (const key of sampleKpis) {
    const kpi = await dashboardEngine.generateKpi(key, {});
    assert(failures, kpi.kpiKey === key, `kpi_key:${key}`);
    assert(failures, typeof kpi.value === 'number', `kpi_value:${key}`);
    assert(failures, kpi.meta?.readOnly === true, `kpi_readonly:${key}`);
    assert(failures, isPlainDto(kpi), `kpi_plain:${key}`);
  }

  const pack = await dashboardEngine.generateKpis(
    ['TOTAL_VENTURES', 'TOTAL_BOOKINGS', 'TODAYS_COLLECTIONS'],
    {}
  );
  assert(failures, pack.kpis.length === 3, 'kpi_batch_count');

  // Chart DTO
  const lineChart = await dashboardEngine.buildChartDto({
    chartType: 'LINE',
    widgetType: 'LINE_CHART',
    title: 'Collections Trend',
    category: 'CASH_FLOW',
    grain: 'MONTHLY',
    filters: {},
  });
  assert(failures, lineChart.chartType === 'LINE', 'chart_line_type');
  assert(failures, Array.isArray(lineChart.labels), 'chart_labels');
  assert(failures, Array.isArray(lineChart.datasets) && lineChart.datasets.length >= 1, 'chart_datasets');
  assert(failures, lineChart.summary && typeof lineChart.summary.count === 'number', 'chart_summary');
  assert(failures, isPlainDto(lineChart), 'chart_plain');

  const pieChart = await dashboardEngine.buildChartDto({
    chartType: 'PIE',
    category: 'PAYMENT_METHOD',
    grain: 'NONE',
  });
  assert(failures, pieChart.chartType === 'PIE', 'chart_pie_type');

  const heatMap = await dashboardEngine.buildChartDto({
    chartType: 'HEAT_MAP',
    title: 'Heat Map Stub',
  });
  assert(failures, heatMap.meta?.heatMap?.supported === false, 'heatmap_metadata_only');

  // Widget assembly
  const kpiWidget = await dashboardEngine.assembleWidget({
    id: 'w1',
    widgetType: 'KPI_CARD',
    kpiKey: 'TOTAL_BOOKINGS',
    title: 'Bookings',
  });
  assert(failures, kpiWidget.widgetType === 'KPI_CARD' && kpiWidget.kpi, 'widget_kpi');

  const chartWidget = await dashboardEngine.assembleWidget({
    id: 'w2',
    widgetType: 'BAR_CHART',
    chartType: 'BAR',
    category: 'BOOKING',
    groupBy: 'status',
    grain: 'NONE',
    title: 'Bookings by Status',
  });
  assert(failures, chartWidget.chart && chartWidget.chart.datasets, 'widget_chart');

  const tableWidget = await dashboardEngine.assembleWidget({
    id: 'w3',
    widgetType: 'TABLE',
    category: 'VENTURE_PERFORMANCE',
    title: 'Ventures',
  });
  assert(failures, tableWidget.widgetType === 'TABLE' && Array.isArray(tableWidget.rows), 'widget_table');

  // Dashboard composition (small custom — full default is heavy)
  const dashboard = await dashboardEngine.buildDashboard({
    dashboardKey: 'M4_VERIFY',
    title: 'M4 Verify Dashboard',
    grain: 'MONTHLY',
    filters: {},
    widgets: [
      { id: 'k1', widgetType: 'KPI_CARD', kpiKey: 'TOTAL_VENTURES', title: 'Ventures' },
      { id: 'k2', widgetType: 'KPI_CARD', kpiKey: 'AVAILABLE_PLOTS', title: 'Available' },
      {
        id: 'c1',
        widgetType: 'LINE_CHART',
        chartType: 'LINE',
        category: 'CASH_FLOW',
        grain: 'MONTHLY',
        title: 'Cash Flow',
      },
      {
        id: 't1',
        widgetType: 'TABLE',
        category: 'PLOT_AVAILABILITY',
        title: 'Availability',
      },
    ],
  });
  assert(failures, dashboard.dashboardKey === 'M4_VERIFY', 'dashboard_key');
  assert(failures, dashboard.widgets.length === 4, 'dashboard_widgets');
  assert(failures, dashboard.summary.widgetCount === 4, 'dashboard_summary');
  assert(failures, dashboard.meta.readOnly === true, 'dashboard_readonly');
  assert(failures, isPlainDto(dashboard), 'dashboard_plain');

  const summary = await dashboardEngine.buildSummary({});
  assert(failures, Array.isArray(summary.kpis) && summary.kpis.length >= 5, 'summary_kpis');

  // Catalog helpers
  assert(failures, dashboardEngine.listSupportedKpis().length === policies.DASHBOARD_KPI_KEYS.length, 'list_kpis');
  assert(failures, dashboardEngine.listSupportedWidgets().includes('DOUGHNUT_CHART'), 'list_widgets');
  assert(failures, dashboardEngine.listSupportedChartTypes().includes('AREA'), 'list_charts');

  // Upstream unaffected
  assert(failures, Boolean(db.Booking) && Boolean(db.Payment) && Boolean(db.Customer), 'upstream_models');
  assert(failures, Boolean(db.ReportDefinition), 'reports_models');
  // Dashboard milestone: later REST controller may exist but must stay thin.
  const controllerPath = path.join(ROOT, 'controllers/reportsModuleController.js');
  if (fs.existsSync(controllerPath)) {
    const controllerSrc = fs.readFileSync(controllerPath, 'utf8');
    assert(failures, /reportsApiService/.test(controllerSrc), 'controller_thin_api');
    assert(failures, !/dashboardAnalyticsEngine\.build/.test(controllerSrc), 'controller_no_dashboard_engine');
  }

  if (failures.length) {
    console.error('REPORTS_M4_VERIFY_FAILED', failures);
    process.exitCode = 1;
  } else {
    console.log('REPORTS_M4_VERIFY_OK');
  }

  await db.sequelize.close();
}

main().catch(async (error) => {
  console.error('REPORTS_M4_VERIFY_ERROR', error);
  process.exitCode = 1;
  try { await db.sequelize.close(); } catch { /* ignore */ }
});
