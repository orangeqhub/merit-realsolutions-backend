'use strict';

/**
 * Policies for the Dashboard & Analytics Engine.
 */

const { invalidDashboard } = require('./dashboardErrors');

const DASHBOARD_KPI_KEYS = Object.freeze([
  'TOTAL_VENTURES',
  'TOTAL_LAYOUTS',
  'TOTAL_PLOTS',
  'AVAILABLE_PLOTS',
  'RESERVED_PLOTS',
  'BOOKED_PLOTS',
  'SOLD_PLOTS',
  'TOTAL_CUSTOMERS',
  'ACTIVE_CUSTOMERS',
  'NEW_CUSTOMERS',
  'TOTAL_BOOKINGS',
  'TODAYS_BOOKINGS',
  'MONTHLY_BOOKINGS',
  'TOTAL_REVENUE',
  'TODAYS_COLLECTIONS',
  'MONTHLY_COLLECTIONS',
  'OUTSTANDING_AMOUNT',
  'COLLECTION_PERCENTAGE',
  'AVERAGE_BOOKING_VALUE',
  'BOOKING_CONVERSION_RATE',
]);

const DASHBOARD_CHART_TYPES = Object.freeze([
  'LINE',
  'BAR',
  'PIE',
  'DOUGHNUT',
  'AREA',
  'HEAT_MAP',
]);

const DASHBOARD_WIDGET_TYPES = Object.freeze([
  'KPI_CARD',
  'TREND_CARD',
  'LINE_CHART',
  'BAR_CHART',
  'PIE_CHART',
  'DOUGHNUT_CHART',
  'AREA_CHART',
  'TABLE',
  'HEAT_MAP',
]);

const MAX_WIDGETS_PER_DASHBOARD = 24;
const MAX_DATASETS_PER_CHART = 8;
const MAX_KPI_BATCH = 20;
const MAX_CHART_LABELS = 60;

const DEFAULT_DASHBOARD_KEY = 'ADMIN_HOME';

const DEFAULT_DASHBOARD_LAYOUT = Object.freeze({
  columns: 4,
  gap: 16,
  densify: true,
});

/**
 * Default ADMIN_HOME widget blueprint (configuration only).
 */
const DEFAULT_ADMIN_WIDGETS = Object.freeze([
  { id: 'kpi-ventures', widgetType: 'KPI_CARD', kpiKey: 'TOTAL_VENTURES', title: 'Total Ventures', span: 1 },
  { id: 'kpi-layouts', widgetType: 'KPI_CARD', kpiKey: 'TOTAL_LAYOUTS', title: 'Total Layouts', span: 1 },
  { id: 'kpi-plots', widgetType: 'KPI_CARD', kpiKey: 'TOTAL_PLOTS', title: 'Total Plots', span: 1 },
  { id: 'kpi-available', widgetType: 'KPI_CARD', kpiKey: 'AVAILABLE_PLOTS', title: 'Available Plots', span: 1 },
  { id: 'kpi-customers', widgetType: 'KPI_CARD', kpiKey: 'TOTAL_CUSTOMERS', title: 'Total Customers', span: 1 },
  { id: 'kpi-active-customers', widgetType: 'KPI_CARD', kpiKey: 'ACTIVE_CUSTOMERS', title: 'Active Customers', span: 1 },
  { id: 'kpi-bookings', widgetType: 'KPI_CARD', kpiKey: 'TOTAL_BOOKINGS', title: 'Total Bookings', span: 1 },
  { id: 'kpi-today-bookings', widgetType: 'KPI_CARD', kpiKey: 'TODAYS_BOOKINGS', title: "Today's Bookings", span: 1 },
  { id: 'kpi-revenue', widgetType: 'KPI_CARD', kpiKey: 'TOTAL_REVENUE', title: 'Total Revenue', span: 1 },
  { id: 'kpi-today-collections', widgetType: 'KPI_CARD', kpiKey: 'TODAYS_COLLECTIONS', title: "Today's Collections", span: 1 },
  { id: 'kpi-monthly-collections', widgetType: 'KPI_CARD', kpiKey: 'MONTHLY_COLLECTIONS', title: 'Monthly Collections', span: 1 },
  { id: 'kpi-outstanding', widgetType: 'KPI_CARD', kpiKey: 'OUTSTANDING_AMOUNT', title: 'Outstanding', span: 1 },
  { id: 'kpi-collection-pct', widgetType: 'KPI_CARD', kpiKey: 'COLLECTION_PERCENTAGE', title: 'Collection %', span: 1 },
  { id: 'kpi-avg-booking', widgetType: 'KPI_CARD', kpiKey: 'AVERAGE_BOOKING_VALUE', title: 'Avg Booking Value', span: 1 },
  { id: 'kpi-conversion', widgetType: 'KPI_CARD', kpiKey: 'BOOKING_CONVERSION_RATE', title: 'Conversion Rate', span: 1 },
  {
    id: 'chart-collections',
    widgetType: 'LINE_CHART',
    title: 'Collections Trend',
    chartType: 'LINE',
    category: 'CASH_FLOW',
    grain: 'MONTHLY',
    span: 2,
  },
  {
    id: 'chart-bookings',
    widgetType: 'BAR_CHART',
    title: 'Bookings by Status',
    chartType: 'BAR',
    category: 'BOOKING',
    groupBy: 'status',
    grain: 'NONE',
    span: 2,
  },
  {
    id: 'chart-payment-methods',
    widgetType: 'PIE_CHART',
    title: 'Payment Methods',
    chartType: 'PIE',
    category: 'PAYMENT_METHOD',
    grain: 'NONE',
    span: 2,
  },
  {
    id: 'chart-plot-availability',
    widgetType: 'DOUGHNUT_CHART',
    title: 'Plot Availability',
    chartType: 'DOUGHNUT',
    category: 'PLOT_AVAILABILITY',
    grain: 'NONE',
    span: 2,
  },
  {
    id: 'table-venture-performance',
    widgetType: 'TABLE',
    title: 'Venture Performance',
    category: 'VENTURE_PERFORMANCE',
    grain: 'NONE',
    span: 4,
  },
]);

function assertWidgetCount(widgets = []) {
  if (widgets.length > MAX_WIDGETS_PER_DASHBOARD) {
    throw invalidDashboard(
      `Dashboard exceeds maximum of ${MAX_WIDGETS_PER_DASHBOARD} widgets.`,
      [{ field: 'widgets', message: `max ${MAX_WIDGETS_PER_DASHBOARD}` }],
      { count: widgets.length, max: MAX_WIDGETS_PER_DASHBOARD }
    );
  }
}

function assertKpiBatchSize(keys = []) {
  if (keys.length > MAX_KPI_BATCH) {
    throw invalidDashboard(
      `KPI batch exceeds maximum of ${MAX_KPI_BATCH}.`,
      [{ field: 'kpiKeys', message: `max ${MAX_KPI_BATCH}` }],
      { count: keys.length, max: MAX_KPI_BATCH }
    );
  }
}

function assertDatasetLimit(datasets = []) {
  if (datasets.length > MAX_DATASETS_PER_CHART) {
    throw invalidDashboard(
      `Chart exceeds maximum of ${MAX_DATASETS_PER_CHART} datasets.`,
      [{ field: 'datasets', message: `max ${MAX_DATASETS_PER_CHART}` }],
      { count: datasets.length, max: MAX_DATASETS_PER_CHART }
    );
  }
}

function startOfDay(date = new Date()) {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  return d;
}

function startOfMonth(date = new Date()) {
  const d = new Date(date.getFullYear(), date.getMonth(), 1);
  d.setHours(0, 0, 0, 0);
  return d;
}

module.exports = {
  DASHBOARD_KPI_KEYS,
  DASHBOARD_CHART_TYPES,
  DASHBOARD_WIDGET_TYPES,
  MAX_WIDGETS_PER_DASHBOARD,
  MAX_DATASETS_PER_CHART,
  MAX_KPI_BATCH,
  MAX_CHART_LABELS,
  DEFAULT_DASHBOARD_KEY,
  DEFAULT_DASHBOARD_LAYOUT,
  DEFAULT_ADMIN_WIDGETS,
  assertWidgetCount,
  assertKpiBatchSize,
  assertDatasetLimit,
  startOfDay,
  startOfMonth,
};
