'use strict';

/**
 * Dashboard & Analytics Engine (M4).
 *
 * Composes KPIs, widgets, and chart DTOs by consuming ReportAggregationEngine only.
 * No persistence, caching, exports, or APIs.
 */

const reportAggregationEngine = require('./reportAggregationEngine');
const {
  validateKpiKey,
  validateKpiKeys,
  validateChartType,
  validateWidgetType,
  validateGrain,
  validateFilters,
  validateDashboardDefinition,
  normalizeWidgetConfig,
} = require('./dashboardValidators');
const {
  DASHBOARD_KPI_KEYS,
  DASHBOARD_CHART_TYPES,
  DASHBOARD_WIDGET_TYPES,
  DEFAULT_DASHBOARD_KEY,
  DEFAULT_DASHBOARD_LAYOUT,
  DEFAULT_ADMIN_WIDGETS,
  MAX_CHART_LABELS,
  MAX_DATASETS_PER_CHART,
  assertDatasetLimit,
  startOfDay,
  startOfMonth,
} = require('./dashboardPolicies');
const {
  kpiGenerationFailed,
  unsupportedWidget,
} = require('./dashboardErrors');

const CALLER = 'reports.dashboardAnalyticsEngine';

function roundMoney(value) {
  return Number(Number(value || 0).toFixed(2));
}

function num(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function mergeFilters(base = {}, extra = {}) {
  return { ...base, ...extra };
}

function todayWindow() {
  return { dateFrom: startOfDay(new Date()), dateTo: new Date() };
}

function monthWindow() {
  return { dateFrom: startOfMonth(new Date()), dateTo: new Date() };
}

function lastDaysWindow(days = 30) {
  const dateTo = new Date();
  const dateFrom = new Date(dateTo);
  dateFrom.setDate(dateFrom.getDate() - days);
  dateFrom.setHours(0, 0, 0, 0);
  return { dateFrom, dateTo };
}

async function runAgg(category, filters = {}, extras = {}) {
  return reportAggregationEngine.runReport({
    category,
    filters,
    grain: extras.grain || 'NONE',
    groupBy: extras.groupBy,
    measures: extras.measures || ['COUNT', 'SUM'],
    source: extras.source,
    page: 1,
    limit: extras.limit || 100,
  });
}

function findGroupMeasure(groups = [], matcher) {
  const list = Array.isArray(groups) ? groups : [];
  const found = list.find((g) => matcher(String(g.key || ''), g));
  return found ? found.measures : null;
}

function sumGroupsMatching(groups = [], matcher) {
  return (Array.isArray(groups) ? groups : [])
    .filter((g) => matcher(String(g.key || ''), g))
    .reduce((acc, g) => acc + num(g.measures?.count), 0);
}

function buildKpiDto({
  kpiKey,
  title,
  value,
  unit = 'count',
  format = 'number',
  filtersApplied = {},
  trend = null,
  meta = {},
}) {
  return {
    kpiKey,
    title,
    value: typeof value === 'number' ? value : num(value),
    unit,
    format,
    trend,
    filtersApplied,
    generatedAt: new Date().toISOString(),
    meta: {
      caller: CALLER,
      readOnly: true,
      ...meta,
    },
  };
}

/**
 * Generate a single KPI via Aggregation Engine only.
 */
async function generateKpi(kpiKeyInput, filtersInput = {}) {
  const kpiKey = validateKpiKey(kpiKeyInput);
  const filters = validateFilters(filtersInput);

  try {
    switch (kpiKey) {
      case 'TOTAL_VENTURES': {
        const dto = await runAgg('CUSTOM', filters, { source: 'ventures' });
        return buildKpiDto({
          kpiKey,
          title: 'Total Ventures',
          value: dto.measures.count,
          filtersApplied: dto.filtersApplied,
          meta: { source: dto.meta.source },
        });
      }
      case 'TOTAL_LAYOUTS': {
        const dto = await runAgg('CUSTOM', filters, { source: 'layouts' });
        return buildKpiDto({
          kpiKey,
          title: 'Total Layouts',
          value: dto.measures.count,
          filtersApplied: dto.filtersApplied,
          meta: { source: dto.meta.source },
        });
      }
      case 'TOTAL_PLOTS': {
        const dto = await runAgg('PLOT_INVENTORY', filters);
        return buildKpiDto({
          kpiKey,
          title: 'Total Plots',
          value: dto.measures.count,
          filtersApplied: dto.filtersApplied,
        });
      }
      case 'AVAILABLE_PLOTS': {
        const dto = await runAgg('PLOT_AVAILABILITY', filters);
        const value = sumGroupsMatching(
          dto.groups,
          (key) => /AVAILABLE|Available/i.test(key)
        );
        return buildKpiDto({
          kpiKey,
          title: 'Available Plots',
          value,
          filtersApplied: dto.filtersApplied,
        });
      }
      case 'RESERVED_PLOTS': {
        const dto = await runAgg('PLOT_AVAILABILITY', filters);
        const value = sumGroupsMatching(
          dto.groups,
          (key) => /RESERV/i.test(key)
        );
        return buildKpiDto({
          kpiKey,
          title: 'Reserved Plots',
          value,
          filtersApplied: dto.filtersApplied,
        });
      }
      case 'BOOKED_PLOTS': {
        const dto = await runAgg('PLOT_AVAILABILITY', filters);
        const value = sumGroupsMatching(
          dto.groups,
          (key) => /^BOOKED$|^Booked$/i.test(key)
        );
        return buildKpiDto({
          kpiKey,
          title: 'Booked Plots',
          value,
          filtersApplied: dto.filtersApplied,
        });
      }
      case 'SOLD_PLOTS': {
        const dto = await runAgg('PLOT_AVAILABILITY', filters);
        const value = sumGroupsMatching(
          dto.groups,
          (key) => /SOLD|Sold|Registered|REGISTERED/i.test(key)
        );
        return buildKpiDto({
          kpiKey,
          title: 'Sold Plots',
          value,
          filtersApplied: dto.filtersApplied,
        });
      }
      case 'TOTAL_CUSTOMERS': {
        const dto = await runAgg('CUSTOMER', filters, { groupBy: 'lifecycleStatus' });
        return buildKpiDto({
          kpiKey,
          title: 'Total Customers',
          value: dto.measures.count,
          filtersApplied: dto.filtersApplied,
        });
      }
      case 'ACTIVE_CUSTOMERS': {
        const dto = await runAgg('CUSTOMER', filters, { groupBy: 'lifecycleStatus' });
        const m = findGroupMeasure(dto.groups, (key) => key === 'ACTIVE');
        return buildKpiDto({
          kpiKey,
          title: 'Active Customers',
          value: m ? m.count : 0,
          filtersApplied: dto.filtersApplied,
        });
      }
      case 'NEW_CUSTOMERS': {
        const window = Object.keys(filters).some((k) => k === 'dateFrom' || k === 'dateTo')
          ? filters
          : mergeFilters(filters, monthWindow());
        const dto = await runAgg('CUSTOMER', window);
        return buildKpiDto({
          kpiKey,
          title: 'New Customers',
          value: dto.measures.count,
          filtersApplied: dto.filtersApplied,
          meta: { window: 'month_or_filter' },
        });
      }
      case 'TOTAL_BOOKINGS': {
        const dto = await runAgg('BOOKING', filters);
        return buildKpiDto({
          kpiKey,
          title: 'Total Bookings',
          value: dto.measures.count,
          filtersApplied: dto.filtersApplied,
        });
      }
      case 'TODAYS_BOOKINGS': {
        const dto = await runAgg('BOOKING', mergeFilters(filters, todayWindow()));
        return buildKpiDto({
          kpiKey,
          title: "Today's Bookings",
          value: dto.measures.count,
          filtersApplied: dto.filtersApplied,
        });
      }
      case 'MONTHLY_BOOKINGS': {
        const dto = await runAgg('BOOKING', mergeFilters(filters, monthWindow()));
        return buildKpiDto({
          kpiKey,
          title: 'Monthly Bookings',
          value: dto.measures.count,
          filtersApplied: dto.filtersApplied,
        });
      }
      case 'TOTAL_REVENUE': {
        const window = filters.dateFrom || filters.dateTo
          ? filters
          : mergeFilters(filters, lastDaysWindow(365));
        const dto = await runAgg('REVENUE', window, { grain: 'NONE' });
        return buildKpiDto({
          kpiKey,
          title: 'Total Revenue',
          value: roundMoney(dto.measures.sum),
          unit: 'INR',
          format: 'currency',
          filtersApplied: dto.filtersApplied,
        });
      }
      case 'TODAYS_COLLECTIONS': {
        const dto = await runAgg('COLLECTION', mergeFilters(filters, todayWindow()));
        return buildKpiDto({
          kpiKey,
          title: "Today's Collections",
          value: roundMoney(dto.measures.sum),
          unit: 'INR',
          format: 'currency',
          filtersApplied: dto.filtersApplied,
        });
      }
      case 'MONTHLY_COLLECTIONS': {
        const dto = await runAgg('COLLECTION', mergeFilters(filters, monthWindow()));
        return buildKpiDto({
          kpiKey,
          title: 'Monthly Collections',
          value: roundMoney(dto.measures.sum),
          unit: 'INR',
          format: 'currency',
          filtersApplied: dto.filtersApplied,
        });
      }
      case 'OUTSTANDING_AMOUNT': {
        const dto = await runAgg('OUTSTANDING', filters);
        return buildKpiDto({
          kpiKey,
          title: 'Outstanding Amount',
          value: roundMoney(dto.measures.sum),
          unit: 'INR',
          format: 'currency',
          filtersApplied: dto.filtersApplied,
        });
      }
      case 'COLLECTION_PERCENTAGE': {
        const collected = await runAgg(
          'COLLECTION',
          filters.dateFrom || filters.dateTo ? filters : mergeFilters(filters, lastDaysWindow(365))
        );
        const outstanding = await runAgg('OUTSTANDING', filters);
        const c = num(collected.measures.sum);
        const o = num(outstanding.measures.sum);
        const denom = c + o;
        const pct = denom > 0 ? roundMoney((c / denom) * 100) : 0;
        return buildKpiDto({
          kpiKey,
          title: 'Collection Percentage',
          value: pct,
          unit: 'percent',
          format: 'percent',
          filtersApplied: { ...collected.filtersApplied },
          meta: { collected: c, outstanding: o },
        });
      }
      case 'AVERAGE_BOOKING_VALUE': {
        const dto = await runAgg('BOOKING', filters);
        return buildKpiDto({
          kpiKey,
          title: 'Average Booking Value',
          value: roundMoney(dto.measures.avg),
          unit: 'INR',
          format: 'currency',
          filtersApplied: dto.filtersApplied,
        });
      }
      case 'BOOKING_CONVERSION_RATE': {
        const dto = await runAgg('BOOKING_CONVERSION', filters);
        return buildKpiDto({
          kpiKey,
          title: 'Booking Conversion Rate',
          value: roundMoney(dto.measures.avg),
          unit: 'percent',
          format: 'percent',
          filtersApplied: dto.filtersApplied,
        });
      }
      default:
        throw kpiGenerationFailed(`Unhandled KPI: ${kpiKey}`, { kpiKey });
    }
  } catch (error) {
    if (error.name && /Dashboard|Kpi|Invalid|Unsupported/i.test(error.name)) throw error;
    throw kpiGenerationFailed(error.message || 'KPI generation failed', {
      kpiKey,
      cause: error.name,
    });
  }
}

async function generateKpis(kpiKeysInput, filtersInput = {}) {
  const keys = validateKpiKeys(kpiKeysInput);
  const filters = validateFilters(filtersInput);
  const items = [];
  for (const key of keys) {
    // Sequential to keep DB load predictable for M4
    // eslint-disable-next-line no-await-in-loop
    items.push(await generateKpi(key, filters));
  }
  return {
    kpis: items,
    count: items.length,
    filtersApplied: filters,
    generatedAt: new Date().toISOString(),
    meta: { caller: CALLER, readOnly: true },
  };
}

function seriesToLabelsAndData(series = [], measureKey = 'sum') {
  const labels = [];
  const data = [];
  for (const point of series.slice(0, MAX_CHART_LABELS)) {
    labels.push(point.bucket != null ? String(point.bucket) : String(point.label || point.key));
    data.push(num(point.measures?.[measureKey] ?? point.measures?.count));
  }
  return { labels, data };
}

function groupsToLabelsAndData(groups = [], measureKey = 'count') {
  const labels = [];
  const data = [];
  for (const g of groups.slice(0, MAX_CHART_LABELS)) {
    labels.push(String(g.label || g.key));
    data.push(num(g.measures?.[measureKey] ?? g.measures?.count));
  }
  return { labels, data };
}

/**
 * Build normalized chart DTO from aggregation output.
 */
function buildChartDtoFromAggregation(aggDto, {
  widgetType = 'BAR_CHART',
  chartType = 'BAR',
  title = null,
  measureKey = null,
} = {}) {
  const type = validateChartType(chartType);
  const preferredMeasure = measureKey
    || (aggDto.series?.length ? 'sum' : 'count');

  let labels = [];
  let data = [];
  if (Array.isArray(aggDto.series) && aggDto.series.length) {
    ({ labels, data } = seriesToLabelsAndData(aggDto.series, preferredMeasure));
  } else if (Array.isArray(aggDto.groups) && aggDto.groups.length) {
    ({ labels, data } = groupsToLabelsAndData(
      aggDto.groups,
      preferredMeasure === 'sum' ? 'sum' : 'count'
    ));
  } else {
    labels = [aggDto.title || aggDto.category || 'Total'];
    data = [
      preferredMeasure === 'sum'
        ? num(aggDto.measures?.sum)
        : num(aggDto.measures?.count),
    ];
  }

  const datasets = [
    {
      label: title || aggDto.title || aggDto.category,
      data,
      measure: preferredMeasure,
    },
  ];
  assertDatasetLimit(datasets);

  return {
    widgetType,
    chartType: type,
    title: title || aggDto.title || aggDto.category,
    labels,
    datasets,
    summary: {
      count: num(aggDto.measures?.count),
      sum: roundMoney(aggDto.measures?.sum),
      avg: roundMoney(aggDto.measures?.avg),
    },
    filtersApplied: aggDto.filtersApplied || {},
    generatedAt: new Date().toISOString(),
    meta: {
      caller: CALLER,
      readOnly: true,
      category: aggDto.category,
      grain: aggDto.grain,
      heatMap: type === 'HEAT_MAP' ? { supported: false, note: 'metadata only' } : null,
    },
  };
}

async function buildChartDto(input = {}) {
  const chartType = validateChartType(input.chartType);
  const widgetType = input.widgetType
    ? validateWidgetType(input.widgetType)
    : `${chartType === 'HEAT_MAP' ? 'HEAT_MAP' : `${chartType}_CHART`}`;
  const grain = validateGrain(input.grain);
  const filters = validateFilters(input.filters || {});
  const category = String(input.category || 'CASH_FLOW').trim().toUpperCase();

  if (chartType === 'HEAT_MAP') {
    return {
      widgetType: 'HEAT_MAP',
      chartType: 'HEAT_MAP',
      title: input.title || 'Heat Map',
      labels: [],
      datasets: [],
      summary: { count: 0, sum: 0, avg: 0 },
      filtersApplied: filters,
      generatedAt: new Date().toISOString(),
      meta: {
        caller: CALLER,
        readOnly: true,
        heatMap: {
          supported: false,
          note: 'Heat map is metadata-only in M4; rendering deferred.',
        },
      },
    };
  }

  const aggDto = await runAgg(category, filters, {
    grain,
    groupBy: input.groupBy,
    measures: input.measures,
  });

  return buildChartDtoFromAggregation(aggDto, {
    widgetType,
    chartType,
    title: input.title,
    measureKey: input.measureKey,
  });
}

async function assembleWidget(widgetConfig, sharedFilters = {}) {
  const config = normalizeWidgetConfig(widgetConfig);
  const filters = mergeFilters(sharedFilters, config.filters || {});

  if (config.widgetType === 'KPI_CARD' || config.widgetType === 'TREND_CARD') {
    const kpi = await generateKpi(config.kpiKey, filters);
    return {
      id: config.id,
      widgetType: config.widgetType,
      title: config.title || kpi.title,
      span: config.span,
      kpi,
      generatedAt: new Date().toISOString(),
    };
  }

  if (config.widgetType === 'TABLE') {
    const agg = await runAgg(config.category, filters, {
      grain: config.grain,
      groupBy: config.groupBy,
    });
    const rows = (agg.groups || []).map((g) => ({
      key: g.key,
      label: g.label,
      count: g.measures?.count ?? 0,
      sum: g.measures?.sum ?? 0,
      avg: g.measures?.avg ?? 0,
      ...(g.byStatus ? { byStatus: g.byStatus } : {}),
    }));
    return {
      id: config.id,
      widgetType: 'TABLE',
      title: config.title,
      span: config.span,
      columns: ['key', 'label', 'count', 'sum', 'avg'],
      rows,
      summary: agg.measures,
      filtersApplied: agg.filtersApplied,
      generatedAt: new Date().toISOString(),
    };
  }

  if (config.widgetType === 'HEAT_MAP') {
    const chart = await buildChartDto({
      widgetType: 'HEAT_MAP',
      chartType: 'HEAT_MAP',
      title: config.title,
      filters,
    });
    return {
      id: config.id,
      widgetType: 'HEAT_MAP',
      title: config.title,
      span: config.span,
      chart,
      generatedAt: new Date().toISOString(),
    };
  }

  if (/_CHART$/.test(config.widgetType)) {
    const chart = await buildChartDto({
      widgetType: config.widgetType,
      chartType: config.chartType,
      title: config.title,
      category: config.category,
      grain: config.grain,
      groupBy: config.groupBy,
      measures: config.measures,
      filters,
    });
    return {
      id: config.id,
      widgetType: config.widgetType,
      title: config.title,
      span: config.span,
      chart,
      generatedAt: new Date().toISOString(),
    };
  }

  throw unsupportedWidget(config.widgetType);
}

/**
 * Build a full dashboard composition.
 */
async function buildDashboard(input = {}) {
  const definition = validateDashboardDefinition(input);
  const widgetDefs = definition.widgets
    || DEFAULT_ADMIN_WIDGETS.map((w) => ({ ...w }));

  const widgets = [];
  for (let i = 0; i < widgetDefs.length; i += 1) {
    // eslint-disable-next-line no-await-in-loop
    widgets.push(await assembleWidget(widgetDefs[i], definition.filters));
  }

  const kpiWidgets = widgets.filter(
    (w) => w.widgetType === 'KPI_CARD' || w.widgetType === 'TREND_CARD'
  );

  return {
    dashboardKey: definition.dashboardKey,
    title: definition.title,
    layout: definition.layout || { ...DEFAULT_DASHBOARD_LAYOUT },
    grain: definition.grain,
    filtersApplied: definition.filters,
    widgets,
    summary: {
      widgetCount: widgets.length,
      kpiCount: kpiWidgets.length,
      chartCount: widgets.filter((w) => /_CHART$|HEAT_MAP/.test(w.widgetType)).length,
      tableCount: widgets.filter((w) => w.widgetType === 'TABLE').length,
    },
    generatedAt: new Date().toISOString(),
    meta: {
      caller: CALLER,
      readOnly: true,
      aggregationEngine: reportAggregationEngine.CALLER,
    },
  };
}

async function buildDefaultDashboard(filters = {}) {
  return buildDashboard({
    dashboardKey: DEFAULT_DASHBOARD_KEY,
    title: 'Admin Home',
    filters,
    grain: 'MONTHLY',
    widgets: DEFAULT_ADMIN_WIDGETS.map((w) => ({ ...w })),
  });
}

/**
 * Summary generator — compact KPI pack for home tiles.
 */
async function buildSummary(filtersInput = {}) {
  const filters = validateFilters(filtersInput);
  const pack = await generateKpis([
    'TOTAL_VENTURES',
    'TOTAL_PLOTS',
    'AVAILABLE_PLOTS',
    'TOTAL_CUSTOMERS',
    'TOTAL_BOOKINGS',
    'TODAYS_BOOKINGS',
    'TODAYS_COLLECTIONS',
    'MONTHLY_COLLECTIONS',
    'OUTSTANDING_AMOUNT',
    'COLLECTION_PERCENTAGE',
  ], filters);

  return {
    title: 'Dashboard Summary',
    kpis: pack.kpis,
    filtersApplied: filters,
    generatedAt: new Date().toISOString(),
    meta: { caller: CALLER, readOnly: true },
  };
}

function listSupportedKpis() {
  return DASHBOARD_KPI_KEYS.slice();
}

function listSupportedWidgets() {
  return DASHBOARD_WIDGET_TYPES.slice();
}

function listSupportedChartTypes() {
  return DASHBOARD_CHART_TYPES.slice();
}

module.exports = {
  CALLER,
  generateKpi,
  generateKpis,
  buildChartDto,
  buildChartDtoFromAggregation,
  assembleWidget,
  buildDashboard,
  buildDefaultDashboard,
  buildSummary,
  listSupportedKpis,
  listSupportedWidgets,
  listSupportedChartTypes,
  // for tests
  reportAggregationEngine,
};
