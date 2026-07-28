'use strict';

/**
 * Validators for the Dashboard & Analytics Engine.
 */

const { sanitizeReportFilters } = require('../../utils/reportDomainHelpers');
const {
  REPORT_GRAINS,
  AGGREGATION_MEASURES,
  DEFAULT_REPORT_GRAIN,
} = require('./reportAggregationPolicies');
const {
  DASHBOARD_KPI_KEYS,
  DASHBOARD_CHART_TYPES,
  DASHBOARD_WIDGET_TYPES,
  DEFAULT_DASHBOARD_KEY,
  assertWidgetCount,
  assertKpiBatchSize,
} = require('./dashboardPolicies');
const {
  invalidDashboard,
  unsupportedWidget,
} = require('./dashboardErrors');

function asOptionalString(value) {
  if (value == null || value === '') return null;
  return String(value).trim();
}

function validateKpiKey(kpiKey) {
  const key = String(kpiKey || '').trim().toUpperCase();
  if (!DASHBOARD_KPI_KEYS.includes(key)) {
    throw invalidDashboard('Unsupported KPI key.', [
      { field: 'kpiKey', message: `must be one of: ${DASHBOARD_KPI_KEYS.join(', ')}` },
    ], { kpiKey });
  }
  return key;
}

function validateKpiKeys(kpiKeys) {
  const list = Array.isArray(kpiKeys) ? kpiKeys : (kpiKeys == null ? [] : [kpiKeys]);
  assertKpiBatchSize(list);
  if (!list.length) {
    throw invalidDashboard('At least one KPI key is required.', [
      { field: 'kpiKeys', message: 'required' },
    ]);
  }
  return list.map(validateKpiKey);
}

function validateChartType(chartType) {
  if (chartType == null || chartType === '') return 'BAR';
  const raw = String(chartType).trim().toUpperCase();
  if (!DASHBOARD_CHART_TYPES.includes(raw)) {
    throw invalidDashboard('Unsupported chart type.', [
      { field: 'chartType', message: `must be one of: ${DASHBOARD_CHART_TYPES.join(', ')}` },
    ], { chartType: raw });
  }
  return raw;
}

function validateWidgetType(widgetType) {
  const raw = String(widgetType || '').trim().toUpperCase();
  if (!DASHBOARD_WIDGET_TYPES.includes(raw)) {
    throw unsupportedWidget(raw, { allowed: DASHBOARD_WIDGET_TYPES.slice() });
  }
  return raw;
}

function validateGrain(grain) {
  if (grain == null || grain === '') return DEFAULT_REPORT_GRAIN;
  const raw = String(grain).trim().toUpperCase();
  if (!REPORT_GRAINS.includes(raw)) {
    throw invalidDashboard('Unsupported time grain.', [
      { field: 'grain', message: `must be one of: ${REPORT_GRAINS.join(', ')}` },
    ], { grain: raw });
  }
  return raw;
}

function validateMeasures(measures) {
  if (measures == null) return ['COUNT', 'SUM'];
  const list = Array.isArray(measures) ? measures : [measures];
  const out = [];
  for (const item of list) {
    const m = String(item || '').trim().toUpperCase();
    if (!AGGREGATION_MEASURES.includes(m)) {
      throw invalidDashboard('Unsupported measure.', [
        { field: 'measures', message: `unsupported: ${item}` },
      ]);
    }
    if (!out.includes(m)) out.push(m);
  }
  return out.length ? out : ['COUNT'];
}

function validateFilters(filters = {}) {
  return sanitizeReportFilters(filters || {});
}

function normalizeWidgetConfig(widget = {}, index = 0) {
  const errors = [];
  if (!widget || typeof widget !== 'object') {
    throw invalidDashboard('Widget configuration must be an object.', [
      { field: `widgets[${index}]`, message: 'invalid' },
    ]);
  }

  const widgetType = validateWidgetType(widget.widgetType || widget.type);
  const id = asOptionalString(widget.id) || `widget-${index + 1}`;
  const title = asOptionalString(widget.title) || widgetType;

  const config = {
    id,
    widgetType,
    title,
    span: Number(widget.span) > 0 ? Math.min(4, Number(widget.span)) : 1,
    filters: validateFilters(widget.filters || {}),
  };

  if (widgetType === 'KPI_CARD' || widgetType === 'TREND_CARD') {
    if (!widget.kpiKey) {
      errors.push({ field: `widgets[${index}].kpiKey`, message: 'kpiKey is required' });
    } else {
      config.kpiKey = validateKpiKey(widget.kpiKey);
    }
  }

  if (/_CHART$/.test(widgetType) || widgetType === 'HEAT_MAP') {
    config.chartType = validateChartType(
      widget.chartType
      || widgetType.replace('_CHART', '').replace('HEAT_MAP', 'HEAT_MAP')
    );
    config.category = asOptionalString(widget.category) || 'CASH_FLOW';
    config.grain = validateGrain(widget.grain);
    config.groupBy = asOptionalString(widget.groupBy);
    config.measures = validateMeasures(widget.measures);
  }

  if (widgetType === 'TABLE') {
    config.category = asOptionalString(widget.category) || 'VENTURE_PERFORMANCE';
    config.grain = validateGrain(widget.grain || 'NONE');
    config.groupBy = asOptionalString(widget.groupBy);
  }

  if (errors.length) {
    throw invalidDashboard('Invalid widget configuration.', errors);
  }

  return config;
}

function validateDashboardDefinition(input = {}) {
  const dashboardKey = asOptionalString(input.dashboardKey || input.key)
    || DEFAULT_DASHBOARD_KEY;
  const title = asOptionalString(input.title) || dashboardKey;
  const grain = validateGrain(input.grain);
  const filters = validateFilters(input.filters || {});

  let widgets = input.widgets;
  if (widgets == null) {
    widgets = null; // engine will apply default
  } else if (!Array.isArray(widgets)) {
    throw invalidDashboard('widgets must be an array.', [
      { field: 'widgets', message: 'must be an array' },
    ]);
  } else {
    assertWidgetCount(widgets);
    widgets = widgets.map((w, i) => normalizeWidgetConfig(w, i));
  }

  return {
    dashboardKey,
    title,
    grain,
    filters,
    widgets,
    layout: input.layout && typeof input.layout === 'object'
      ? input.layout
      : null,
  };
}

module.exports = {
  validateKpiKey,
  validateKpiKeys,
  validateChartType,
  validateWidgetType,
  validateGrain,
  validateMeasures,
  validateFilters,
  normalizeWidgetConfig,
  validateDashboardDefinition,
};
