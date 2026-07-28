'use strict';

/**
 * Reports Module domain constants.
 * Aligns with PostgreSQL ENUMs created in M1 (plus app-only catalogs).
 */

const REPORT_CATEGORIES = Object.freeze([
  'SALES',
  'BOOKING',
  'PAYMENT',
  'COLLECTION',
  'OUTSTANDING',
  'CUSTOMER',
  'CUSTOMER_GROWTH',
  'PLOT_AVAILABILITY',
  'PLOT_INVENTORY',
  'VENTURE_PERFORMANCE',
  'LAYOUT_OCCUPANCY',
  'REVENUE',
  'CASH_FLOW',
  'PAYMENT_METHOD',
  'BOOKING_CONVERSION',
  'CANCELLATION',
  'REGISTRATION',
  'DAILY',
  'WEEKLY',
  'MONTHLY',
  'QUARTERLY',
  'YEARLY',
  'CUSTOM',
]);

/** Alias — ReportCategory */
const ReportCategory = REPORT_CATEGORIES;

const REPORT_TYPES = Object.freeze([
  'TABULAR',
  'KPI',
  'CHART',
  'DASHBOARD',
  'SUMMARY',
  'CUSTOM',
]);

/** Alias — ReportType */
const ReportType = REPORT_TYPES;

const EXECUTION_STATUSES = Object.freeze([
  'QUEUED',
  'RUNNING',
  'SUCCEEDED',
  'FAILED',
  'CANCELLED',
]);

/** Alias — ExecutionStatus */
const ExecutionStatus = EXECUTION_STATUSES;

const TERMINAL_EXECUTION_STATUSES = Object.freeze([
  'SUCCEEDED',
  'FAILED',
  'CANCELLED',
]);

const EXPORT_STATUSES = Object.freeze([
  'QUEUED',
  'PROCESSING',
  'READY',
  'FAILED',
  'EXPIRED',
  'CANCELLED',
]);

/** Alias — ExportStatus */
const ExportStatus = EXPORT_STATUSES;

const COMPLETE_EXPORT_STATUSES = Object.freeze([
  'READY',
  'FAILED',
  'EXPIRED',
  'CANCELLED',
]);

const EXPORT_FORMATS = Object.freeze([
  'CSV',
  'XLSX',
  'PDF',
  'PRINT',
]);

/** Alias — ExportFormat */
const ExportFormat = EXPORT_FORMATS;

const DASHBOARD_WIDGET_TYPES = Object.freeze([
  'KPI',
  'KPI_CARD',
  'TREND_CARD',
  'LINE_CHART',
  'BAR_CHART',
  'PIE_CHART',
  'DOUGHNUT_CHART',
  'AREA_CHART',
  'TABLE',
  'HEAT_MAP',
  'CHART',
  'FILTER_BAR',
  'TEXT',
  'CUSTOM',
]);

/** Alias — DashboardWidgetType */
const DashboardWidgetType = DASHBOARD_WIDGET_TYPES;

const CACHE_POLICIES = Object.freeze([
  'NONE',
  'SHORT',
  'MEDIUM',
  'LONG',
  'CUSTOM_TTL',
]);

/** Alias — CachePolicy */
const CachePolicy = CACHE_POLICIES;

const CACHE_POLICY_TTL_SECONDS = Object.freeze({
  NONE: 0,
  SHORT: 60,
  MEDIUM: 300,
  LONG: 3600,
  CUSTOM_TTL: null,
});

const DEFAULT_REPORT_CATEGORY = 'CUSTOM';
const DEFAULT_REPORT_TYPE = 'TABULAR';
const DEFAULT_EXECUTION_STATUS = 'QUEUED';
const DEFAULT_EXPORT_STATUS = 'QUEUED';
const DEFAULT_EXPORT_FORMAT = 'CSV';
const DEFAULT_CACHE_POLICY = 'NONE';
const DEFAULT_DASHBOARD_WIDGET_TYPE = 'KPI';

const ALLOWED_REPORT_FILTER_KEYS = Object.freeze([
  'dateFrom',
  'dateTo',
  'timezone',
  'ventureId',
  'ventureRef',
  'layoutId',
  'layoutRef',
  'plotId',
  'plotRef',
  'customerId',
  'customerRef',
  'customerNumber',
  'bookingId',
  'bookingStatus',
  'paymentStatus',
  'customerType',
  'location',
  'city',
  'state',
  'salesExecutiveId',
  'channelPartnerId',
  'propertyType',
  'paymentMethod',
  'page',
  'limit',
  'sort',
  'order',
  'grain',
  'search',
]);

module.exports = {
  REPORT_CATEGORIES,
  ReportCategory,
  REPORT_TYPES,
  ReportType,
  EXECUTION_STATUSES,
  ExecutionStatus,
  TERMINAL_EXECUTION_STATUSES,
  EXPORT_STATUSES,
  ExportStatus,
  COMPLETE_EXPORT_STATUSES,
  EXPORT_FORMATS,
  ExportFormat,
  DASHBOARD_WIDGET_TYPES,
  DashboardWidgetType,
  CACHE_POLICIES,
  CachePolicy,
  CACHE_POLICY_TTL_SECONDS,
  DEFAULT_REPORT_CATEGORY,
  DEFAULT_REPORT_TYPE,
  DEFAULT_EXECUTION_STATUS,
  DEFAULT_EXPORT_STATUS,
  DEFAULT_EXPORT_FORMAT,
  DEFAULT_CACHE_POLICY,
  DEFAULT_DASHBOARD_WIDGET_TYPE,
  ALLOWED_REPORT_FILTER_KEYS,
};
