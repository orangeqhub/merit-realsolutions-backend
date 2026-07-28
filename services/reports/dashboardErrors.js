'use strict';

/**
 * Domain errors for the Dashboard & Analytics Engine.
 */

class DashboardAnalyticsError extends Error {
  constructor(message, {
    code = 'DASHBOARD_ANALYTICS_ERROR',
    status = 400,
    details = null,
    errors = null,
  } = {}) {
    super(message);
    this.name = 'DashboardAnalyticsError';
    this.code = code;
    this.status = status;
    this.details = details;
    this.errors = errors;
  }
}

class InvalidDashboardError extends DashboardAnalyticsError {
  constructor(message = 'Invalid dashboard definition.', errors = null, details = null) {
    super(message, {
      code: 'INVALID_DASHBOARD',
      status: 400,
      details,
      errors,
    });
    this.name = 'InvalidDashboardError';
  }
}

class UnsupportedWidgetError extends DashboardAnalyticsError {
  constructor(widgetType, details = null) {
    super(`Unsupported widget type: ${widgetType}`, {
      code: 'UNSUPPORTED_WIDGET',
      status: 400,
      details: { widgetType, ...(details || {}) },
    });
    this.name = 'UnsupportedWidgetError';
  }
}

class KpiGenerationError extends DashboardAnalyticsError {
  constructor(message = 'KPI generation failed.', details = null, errors = null) {
    super(message, {
      code: 'KPI_GENERATION_ERROR',
      status: 500,
      details,
      errors,
    });
    this.name = 'KpiGenerationError';
  }
}

function invalidDashboard(message, errors = null, details = null) {
  return new InvalidDashboardError(message, errors, details);
}

function unsupportedWidget(widgetType, details = null) {
  return new UnsupportedWidgetError(widgetType, details);
}

function kpiGenerationFailed(message, details = null) {
  return new KpiGenerationError(message, details);
}

module.exports = {
  DashboardAnalyticsError,
  InvalidDashboardError,
  UnsupportedWidgetError,
  KpiGenerationError,
  invalidDashboard,
  unsupportedWidget,
  kpiGenerationFailed,
};
