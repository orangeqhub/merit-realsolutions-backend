'use strict';

/**
 * Validators for the Report Aggregation Engine.
 * Pure validation — no queries, no persistence.
 */

const {
  REPORT_CATEGORIES,
  ALLOWED_REPORT_FILTER_KEYS,
} = require('../../constants/reportsModule');
const {
  sanitizeReportFilters,
  normalizeReportCategory,
} = require('../../utils/reportDomainHelpers');
const {
  invalidReportFilter,
  unsupportedReport,
} = require('./reportAggregationErrors');
const {
  REPORT_GRAINS,
  DEFAULT_REPORT_GRAIN,
  AGGREGATION_MEASURES,
  DEFAULT_PAGE,
  DEFAULT_LIMIT,
  MAX_LIMIT,
  ALLOWED_SORT_FIELDS,
  TIME_GRAIN_CATEGORIES,
} = require('./reportAggregationPolicies');

function asOptionalString(value) {
  if (value == null || value === '') return null;
  return String(value).trim();
}

function asOptionalNumber(value, field, errors) {
  if (value == null || value === '') return null;
  const n = Number(value);
  if (!Number.isFinite(n)) {
    errors.push({ field, message: `${field} must be a number` });
    return null;
  }
  return n;
}

function asOptionalDate(value, field, errors) {
  if (value == null || value === '') return null;
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) {
    errors.push({ field, message: `${field} must be a valid date` });
    return null;
  }
  return d;
}

function validateCategory(category) {
  if (category == null || String(category).trim() === '') {
    throw invalidReportFilter('category is required', [
      { field: 'category', message: 'category is required' },
    ]);
  }
  const normalized = String(category).trim().toUpperCase().replace(/[\s-]+/g, '_');
  if (!REPORT_CATEGORIES.includes(normalized)) {
    throw unsupportedReport(normalized, { allowed: REPORT_CATEGORIES.slice() });
  }
  return normalizeReportCategory(normalized);
}

function validateGrain(grain, errors = []) {
  if (grain == null || grain === '') return DEFAULT_REPORT_GRAIN;
  const raw = String(grain).trim().toUpperCase();
  if (!REPORT_GRAINS.includes(raw)) {
    errors.push({
      field: 'grain',
      message: `grain must be one of: ${REPORT_GRAINS.join(', ')}`,
    });
    return DEFAULT_REPORT_GRAIN;
  }
  return raw;
}

function validateMeasures(measures, errors = []) {
  if (measures == null) return ['COUNT', 'SUM'];
  const list = Array.isArray(measures) ? measures : [measures];
  const out = [];
  for (const item of list) {
    const m = String(item || '').trim().toUpperCase();
    if (!AGGREGATION_MEASURES.includes(m)) {
      errors.push({
        field: 'measures',
        message: `unsupported measure: ${item}`,
      });
      continue;
    }
    if (!out.includes(m)) out.push(m);
  }
  return out.length ? out : ['COUNT'];
}

function validatePagination(input = {}, errors = []) {
  const page = Math.max(1, Number(input.page) || DEFAULT_PAGE);
  let limit = Number(input.limit);
  if (!Number.isFinite(limit) || limit <= 0) limit = DEFAULT_LIMIT;
  if (limit > MAX_LIMIT) {
    errors.push({
      field: 'limit',
      message: `limit cannot exceed ${MAX_LIMIT}`,
    });
    limit = MAX_LIMIT;
  }
  return { page, limit };
}

function validateSort(sort, order, errors = []) {
  const sortField = asOptionalString(sort) || 'createdAt';
  if (!ALLOWED_SORT_FIELDS.includes(sortField)) {
    errors.push({
      field: 'sort',
      message: `sort must be one of: ${ALLOWED_SORT_FIELDS.join(', ')}`,
    });
  }
  const dir = String(order || 'DESC').toUpperCase() === 'ASC' ? 'ASC' : 'DESC';
  return {
    sort: ALLOWED_SORT_FIELDS.includes(sortField) ? sortField : 'createdAt',
    order: dir,
  };
}

/**
 * Validate and normalize a report run request.
 */
function validateAggregationRequest(input = {}) {
  const errors = [];
  const category = validateCategory(input.category || input.reportCategory);

  const mergedFilterInput = {
    ...(input.filters && typeof input.filters === 'object' ? input.filters : {}),
  };
  // Allow top-level filter keys for convenience
  for (const key of ALLOWED_REPORT_FILTER_KEYS) {
    if (input[key] !== undefined && mergedFilterInput[key] === undefined) {
      mergedFilterInput[key] = input[key];
    }
  }

  const rawFilters = sanitizeReportFilters(mergedFilterInput);
  const filters = { ...rawFilters };

  filters.dateFrom = asOptionalDate(rawFilters.dateFrom, 'dateFrom', errors);
  filters.dateTo = asOptionalDate(rawFilters.dateTo, 'dateTo', errors);
  if (filters.dateFrom && filters.dateTo && filters.dateFrom > filters.dateTo) {
    errors.push({ field: 'dateRange', message: 'dateFrom must be <= dateTo' });
  }

  filters.ventureId = asOptionalNumber(rawFilters.ventureId, 'ventureId', errors);
  filters.layoutId = asOptionalNumber(rawFilters.layoutId, 'layoutId', errors);
  filters.plotId = asOptionalNumber(rawFilters.plotId, 'plotId', errors);
  filters.customerId = asOptionalNumber(rawFilters.customerId, 'customerId', errors);
  filters.bookingId = asOptionalNumber(rawFilters.bookingId, 'bookingId', errors);
  filters.salesExecutiveId = asOptionalNumber(
    rawFilters.salesExecutiveId,
    'salesExecutiveId',
    errors
  );
  filters.channelPartnerId = asOptionalNumber(
    rawFilters.channelPartnerId,
    'channelPartnerId',
    errors
  );

  filters.ventureRef = asOptionalString(rawFilters.ventureRef);
  filters.layoutRef = asOptionalString(rawFilters.layoutRef);
  filters.plotRef = asOptionalString(rawFilters.plotRef);
  filters.customerRef = asOptionalString(rawFilters.customerRef);
  filters.customerNumber = asOptionalString(rawFilters.customerNumber);
  filters.bookingStatus = asOptionalString(rawFilters.bookingStatus);
  filters.paymentStatus = asOptionalString(rawFilters.paymentStatus);
  filters.customerType = asOptionalString(rawFilters.customerType);
  filters.propertyType = asOptionalString(rawFilters.propertyType);
  filters.paymentMethod = asOptionalString(rawFilters.paymentMethod);
  filters.location = asOptionalString(rawFilters.location);
  filters.city = asOptionalString(rawFilters.city);
  filters.state = asOptionalString(rawFilters.state);
  filters.timezone = asOptionalString(rawFilters.timezone) || 'UTC';
  filters.search = asOptionalString(rawFilters.search);

  let grain = validateGrain(input.grain || rawFilters.grain, errors);
  if (TIME_GRAIN_CATEGORIES.includes(category)) {
    grain = category;
  }

  const measures = validateMeasures(input.measures, errors);
  const { page, limit } = validatePagination(input, errors);
  const { sort, order } = validateSort(input.sort, input.order, errors);

  let groupBy = null;
  if (input.groupBy != null && String(input.groupBy).trim() !== '') {
    groupBy = String(input.groupBy).trim();
  }

  if (errors.length) {
    throw invalidReportFilter('Report aggregation validation failed.', errors);
  }

  const cleanFilters = {};
  for (const [k, v] of Object.entries(filters)) {
    if (v == null) continue;
    cleanFilters[k] = v;
  }

  return {
    category,
    filters: cleanFilters,
    grain,
    measures,
    groupBy,
    page,
    limit,
    sort,
    order,
    source: asOptionalString(input.source),
  };
}

module.exports = {
  validateCategory,
  validateGrain,
  validateMeasures,
  validatePagination,
  validateSort,
  validateAggregationRequest,
};
