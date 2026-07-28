'use strict';

/**
 * Domain errors for the Report Aggregation Engine.
 */

class ReportAggregationError extends Error {
  constructor(message, {
    code = 'REPORT_AGGREGATION_ERROR',
    status = 400,
    details = null,
    errors = null,
  } = {}) {
    super(message);
    this.name = 'ReportAggregationError';
    this.code = code;
    this.status = status;
    this.details = details;
    this.errors = errors;
  }
}

class InvalidReportFilterError extends ReportAggregationError {
  constructor(message = 'Invalid report filters.', errors = null, details = null) {
    super(message, {
      code: 'INVALID_REPORT_FILTER',
      status: 400,
      details,
      errors,
    });
    this.name = 'InvalidReportFilterError';
  }
}

class UnsupportedReportError extends ReportAggregationError {
  constructor(category, details = null) {
    super(`Unsupported report category: ${category}`, {
      code: 'UNSUPPORTED_REPORT',
      status: 400,
      details: { category, ...(details || {}) },
    });
    this.name = 'UnsupportedReportError';
  }
}

class AggregationLimitExceededError extends ReportAggregationError {
  constructor(message, details = null) {
    super(message || 'Aggregation limit exceeded.', {
      code: 'AGGREGATION_LIMIT_EXCEEDED',
      status: 400,
      details,
    });
    this.name = 'AggregationLimitExceededError';
  }
}

function invalidReportFilter(message, errors = null, details = null) {
  return new InvalidReportFilterError(message, errors, details);
}

function unsupportedReport(category, details = null) {
  return new UnsupportedReportError(category, details);
}

function aggregationLimitExceeded(message, details = null) {
  return new AggregationLimitExceededError(message, details);
}

function reportAggregationFailed(message, details = null) {
  return new ReportAggregationError(message, {
    code: 'REPORT_AGGREGATION_FAILED',
    status: 500,
    details,
  });
}

module.exports = {
  ReportAggregationError,
  InvalidReportFilterError,
  UnsupportedReportError,
  AggregationLimitExceededError,
  invalidReportFilter,
  unsupportedReport,
  aggregationLimitExceeded,
  reportAggregationFailed,
};
