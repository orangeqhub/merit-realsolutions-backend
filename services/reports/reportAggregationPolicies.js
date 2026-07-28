'use strict';

/**
 * Policies for the Report Aggregation Engine.
 * Limits, defaults, and query-safety rules — no persistence.
 */

const { aggregationLimitExceeded } = require('./reportAggregationErrors');

const REPORT_GRAINS = Object.freeze([
  'DAILY',
  'WEEKLY',
  'MONTHLY',
  'QUARTERLY',
  'YEARLY',
  'NONE',
]);

const DEFAULT_REPORT_GRAIN = 'MONTHLY';

const AGGREGATION_MEASURES = Object.freeze([
  'COUNT',
  'SUM',
  'AVG',
  'MIN',
  'MAX',
]);

const DEFAULT_PAGE = 1;
const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 100;
const MAX_GROUP_ROWS = 500;
/** Maximum inclusive date span in days (default reports). */
const MAX_DATE_RANGE_DAYS = 400;
/** Absolute ceiling even when caller requests longer (safety). */
const HARD_MAX_DATE_RANGE_DAYS = 1100;

const ALLOWED_SORT_FIELDS = Object.freeze([
  'createdAt',
  'updatedAt',
  'count',
  'sum',
  'avg',
  'bucket',
  'label',
  'key',
]);

const DEFAULT_SORT = Object.freeze({
  sort: 'createdAt',
  order: 'DESC',
});

/** PostgreSQL date_trunc unit for each grain. */
const GRAIN_TO_DATE_TRUNC = Object.freeze({
  DAILY: 'day',
  WEEKLY: 'week',
  MONTHLY: 'month',
  QUARTERLY: 'quarter',
  YEARLY: 'year',
});

const TIME_GRAIN_CATEGORIES = Object.freeze([
  'DAILY',
  'WEEKLY',
  'MONTHLY',
  'QUARTERLY',
  'YEARLY',
]);

/**
 * Categories that require a date range (or get a default window).
 */
const DATE_SENSITIVE_CATEGORIES = Object.freeze([
  'SALES',
  'BOOKING',
  'PAYMENT',
  'COLLECTION',
  'REVENUE',
  'CASH_FLOW',
  'PAYMENT_METHOD',
  'CUSTOMER_GROWTH',
  'BOOKING_CONVERSION',
  'CANCELLATION',
  'CUSTOM',
  ...TIME_GRAIN_CATEGORIES,
]);

function daysBetween(from, to) {
  if (!from || !to) return 0;
  const a = from instanceof Date ? from.getTime() : new Date(from).getTime();
  const b = to instanceof Date ? to.getTime() : new Date(to).getTime();
  if (Number.isNaN(a) || Number.isNaN(b)) return 0;
  return Math.ceil(Math.abs(b - a) / (24 * 60 * 60 * 1000));
}

function assertDateRangeAllowed(filters = {}, { maxDays = MAX_DATE_RANGE_DAYS } = {}) {
  const { dateFrom, dateTo } = filters;
  if (!dateFrom || !dateTo) return;
  const span = daysBetween(dateFrom, dateTo);
  if (span > HARD_MAX_DATE_RANGE_DAYS) {
    throw aggregationLimitExceeded(
      `Date range exceeds hard maximum of ${HARD_MAX_DATE_RANGE_DAYS} days.`,
      { spanDays: span, hardMax: HARD_MAX_DATE_RANGE_DAYS }
    );
  }
  if (span > maxDays) {
    throw aggregationLimitExceeded(
      `Date range exceeds maximum of ${maxDays} days.`,
      { spanDays: span, maxDays }
    );
  }
}

function assertGroupLimit(rowCount) {
  if (Number(rowCount) > MAX_GROUP_ROWS) {
    throw aggregationLimitExceeded(
      `Aggregation returned more than ${MAX_GROUP_ROWS} groups.`,
      { rowCount, max: MAX_GROUP_ROWS }
    );
  }
}

/**
 * Default date window when category is date-sensitive and no range provided.
 */
function defaultDateWindow(category) {
  if (!DATE_SENSITIVE_CATEGORIES.includes(category)) return {};
  const dateTo = new Date();
  const dateFrom = new Date(dateTo);
  dateFrom.setUTCDate(dateFrom.getUTCDate() - 30);
  dateFrom.setUTCHours(0, 0, 0, 0);
  return { dateFrom, dateTo };
}

function resolveDateTruncUnit(grain) {
  return GRAIN_TO_DATE_TRUNC[grain] || null;
}

/**
 * Forbidden filter combos that would force unsafe cartesian scans.
 * (M3: lightweight — block empty custom without source.)
 */
function assertFilterCombinations(category, filters = {}, options = {}) {
  if (category === 'CUSTOM' && !options.source && !filters.source) {
    // Allowed — engine falls back to bookings summary.
  }
  if (filters.page != null && Number(filters.limit) > MAX_LIMIT) {
    throw aggregationLimitExceeded(`limit cannot exceed ${MAX_LIMIT}`, {
      limit: filters.limit,
      max: MAX_LIMIT,
    });
  }
}

module.exports = {
  REPORT_GRAINS,
  DEFAULT_REPORT_GRAIN,
  AGGREGATION_MEASURES,
  DEFAULT_PAGE,
  DEFAULT_LIMIT,
  MAX_LIMIT,
  MAX_GROUP_ROWS,
  MAX_DATE_RANGE_DAYS,
  HARD_MAX_DATE_RANGE_DAYS,
  ALLOWED_SORT_FIELDS,
  DEFAULT_SORT,
  GRAIN_TO_DATE_TRUNC,
  TIME_GRAIN_CATEGORIES,
  DATE_SENSITIVE_CATEGORIES,
  daysBetween,
  assertDateRangeAllowed,
  assertGroupLimit,
  defaultDateWindow,
  resolveDateTruncUnit,
  assertFilterCombinations,
};
