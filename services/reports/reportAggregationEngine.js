'use strict';

/**
 * Report Aggregation Engine (M3).
 *
 * Read-only aggregations over Venture / Layout / Plot / Booking / Payment / Customer.
 * No persistence, caching, dashboards, exports, or APIs.
 */

const { Op, fn, col, literal } = require('sequelize');
const {
  CompanyVenture,
  PlotLayoutConfiguration,
  PlotInventoryPlot,
  Booking,
  Payment,
  Customer,
  Installment,
} = require('../../models');
const { buildExecutionSummary } = require('../../utils/reportDomainHelpers');
const { validateAggregationRequest } = require('./reportAggregationValidators');
const {
  assertDateRangeAllowed,
  assertGroupLimit,
  assertFilterCombinations,
  defaultDateWindow,
  resolveDateTruncUnit,
  MAX_GROUP_ROWS,
  TIME_GRAIN_CATEGORIES,
} = require('./reportAggregationPolicies');
const { reportAggregationFailed } = require('./reportAggregationErrors');

const CALLER = 'reports.reportAggregationEngine';

const POSTED_PAYMENT_WHERE = Object.freeze({
  [Op.or]: [
    { paymentStatus: { [Op.in]: ['POSTED', 'APPROVED'] } },
    { status: { [Op.in]: ['SUCCESS', 'APPROVED'] } },
  ],
});

const CANCELLED_BOOKING_STATUSES = Object.freeze([
  'CANCELLED',
  'EXPIRED',
  'REJECTED',
]);

function roundMoney(value) {
  return Number(Number(value || 0).toFixed(2));
}

function num(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function toDtoRow(row) {
  if (!row) return null;
  if (typeof row.get === 'function') return row.get({ plain: true });
  return { ...row };
}

function emptyMeasures() {
  return {
    count: 0,
    sum: 0,
    avg: 0,
    min: null,
    max: null,
  };
}

function measuresFromAggregate(row = {}, amountField = 'sum') {
  const count = num(row.count);
  const sum = roundMoney(row[amountField] ?? row.sum);
  const avg = roundMoney(row.avg);
  const min = row.min == null ? null : roundMoney(row.min);
  const max = row.max == null ? null : roundMoney(row.max);
  return { count, sum, avg, min, max };
}

function buildContext(request) {
  const validated = validateAggregationRequest(request || {});
  const defaults = defaultDateWindow(validated.category);
  const filters = { ...defaults, ...validated.filters };

  assertDateRangeAllowed(filters);
  assertFilterCombinations(validated.category, filters, {
    source: validated.source,
  });

  return {
    ...validated,
    filters,
    startedAt: new Date(),
  };
}

function applyDateRange(where, filters, field = 'createdAt') {
  if (!filters.dateFrom && !filters.dateTo) return where;
  where[field] = where[field] || {};
  if (filters.dateFrom) where[field][Op.gte] = filters.dateFrom;
  if (filters.dateTo) where[field][Op.lte] = filters.dateTo;
  return where;
}

function notDeletedFlag(where = {}) {
  where.isDeleted = { [Op.or]: [false, null] };
  return where;
}

async function resolveVentureRef(filters) {
  if (filters.ventureRef) return filters.ventureRef;
  if (!filters.ventureId) return null;
  const venture = await CompanyVenture.findByPk(filters.ventureId, {
    attributes: ['id', 'name'],
  });
  // Prefer ref fields when present on row; fall back to name match via bookings/plots
  return venture ? (venture.ventureRef || venture.name || null) : null;
}

async function resolveLayoutRef(filters) {
  if (filters.layoutRef) return filters.layoutRef;
  if (!filters.layoutId) return null;
  const layout = await PlotLayoutConfiguration.findByPk(filters.layoutId, {
    attributes: ['id', 'layoutRef', 'layoutName'],
  });
  return layout ? layout.layoutRef : null;
}

async function enrichRefs(filters) {
  const next = { ...filters };
  if (!next.ventureRef && next.ventureId) {
    next.ventureRef = await resolveVentureRef(next);
  }
  if (!next.layoutRef && next.layoutId) {
    next.layoutRef = await resolveLayoutRef(next);
  }
  return next;
}

function bookingWhere(filters) {
  const where = notDeletedFlag({});
  applyDateRange(where, filters, 'createdAt');
  if (filters.bookingId) where.id = filters.bookingId;
  if (filters.plotId) where.plotId = filters.plotId;
  if (filters.plotRef) where.plotRef = filters.plotRef;
  if (filters.ventureRef) where.ventureRef = filters.ventureRef;
  if (filters.layoutRef) where.layoutRef = filters.layoutRef;
  if (filters.customerId) where.customerUserId = filters.customerId;
  if (filters.salesExecutiveId) where.assigneeUserId = filters.salesExecutiveId;
  if (filters.channelPartnerId) where.assigneeUserId = filters.channelPartnerId;
  if (filters.bookingStatus) {
    where[Op.or] = [
      { bookingStatus: filters.bookingStatus },
      { status: filters.bookingStatus },
    ];
  }
  return where;
}

function paymentWhere(filters, { postedOnly = false } = {}) {
  const where = notDeletedFlag({});
  applyDateRange(where, filters, 'createdAt');
  if (filters.bookingId) where.bookingId = filters.bookingId;
  if (filters.customerId) where.customerId = filters.customerId;
  if (filters.paymentMethod) where.paymentMethod = filters.paymentMethod;
  if (postedOnly) {
    Object.assign(where, POSTED_PAYMENT_WHERE);
  } else if (filters.paymentStatus) {
    where[Op.or] = [
      { paymentStatus: filters.paymentStatus },
      { status: filters.paymentStatus },
    ];
  }
  return where;
}

function customerWhere(filters) {
  const where = {};
  applyDateRange(where, filters, 'createdAt');
  if (filters.customerId) where.id = filters.customerId;
  if (filters.customerRef) where.customerRef = filters.customerRef;
  if (filters.customerNumber) where.customerNumber = filters.customerNumber;
  if (filters.customerType) where.customerType = filters.customerType;
  return where;
}

function plotWhere(filters) {
  const where = notDeletedFlag({});
  applyDateRange(where, filters, 'createdAt');
  if (filters.plotId) where.id = filters.plotId;
  if (filters.plotRef) where.plotRef = filters.plotRef;
  if (filters.ventureRef) where.ventureRef = filters.ventureRef;
  if (filters.layoutRef) where.layoutRef = filters.layoutRef;
  if (filters.propertyType) where.propertyType = filters.propertyType;
  return where;
}

function ventureWhere(filters) {
  const where = {};
  if (filters.ventureId) where.id = filters.ventureId;
  if (filters.city) where.city = { [Op.iLike]: `%${filters.city}%` };
  if (filters.state) where.state = { [Op.iLike]: `%${filters.state}%` };
  if (filters.location) {
    where[Op.or] = [
      { city: { [Op.iLike]: `%${filters.location}%` } },
      { state: { [Op.iLike]: `%${filters.location}%` } },
      { name: { [Op.iLike]: `%${filters.location}%` } },
    ];
  }
  return where;
}

async function aggregateMoney(Model, {
  where,
  amountCol,
  groupCol = null,
  grain = 'NONE',
  dateCol = 'createdAt',
  limit = MAX_GROUP_ROWS,
} = {}) {
  const trunc = resolveDateTruncUnit(grain);
  const attributes = [
    [fn('COUNT', col('id')), 'count'],
    [fn('SUM', col(amountCol)), 'sum'],
    [fn('AVG', col(amountCol)), 'avg'],
    [fn('MIN', col(amountCol)), 'min'],
    [fn('MAX', col(amountCol)), 'max'],
  ];
  const group = [];

  if (trunc) {
    attributes.unshift([fn('date_trunc', trunc, col(dateCol)), 'bucket']);
    group.push(literal(`date_trunc('${trunc}', "${dateCol}")`));
  }
  if (groupCol) {
    attributes.unshift([col(groupCol), 'key']);
    group.push(groupCol);
  }

  const rows = await Model.findAll({
    attributes,
    where,
    group: group.length ? group : undefined,
    order: trunc
      ? [[literal(`date_trunc('${trunc}', "${dateCol}")`), 'ASC']]
      : groupCol
        ? [[fn('COUNT', col('id')), 'DESC']]
        : undefined,
    limit: group.length ? Math.min(limit, MAX_GROUP_ROWS) : undefined,
    raw: true,
    subQuery: false,
  });

  assertGroupLimit(rows.length);
  return rows.map(toDtoRow);
}

async function aggregateCount(Model, {
  where,
  groupCol = null,
  grain = 'NONE',
  dateCol = 'createdAt',
  limit = MAX_GROUP_ROWS,
} = {}) {
  const trunc = resolveDateTruncUnit(grain);
  const attributes = [[fn('COUNT', col('id')), 'count']];
  const group = [];

  if (trunc) {
    attributes.unshift([fn('date_trunc', trunc, col(dateCol)), 'bucket']);
    group.push(literal(`date_trunc('${trunc}', "${dateCol}")`));
  }
  if (groupCol) {
    attributes.unshift([col(groupCol), 'key']);
    group.push(groupCol);
  }

  const rows = await Model.findAll({
    attributes,
    where,
    group: group.length ? group : undefined,
    order: trunc
      ? [[literal(`date_trunc('${trunc}', "${dateCol}")`), 'ASC']]
      : groupCol
        ? [[fn('COUNT', col('id')), 'DESC']]
        : undefined,
    limit: group.length ? Math.min(limit, MAX_GROUP_ROWS) : undefined,
    raw: true,
    subQuery: false,
  });

  assertGroupLimit(rows.length);
  return rows.map(toDtoRow);
}

function flattenAggregate(rows, { timeSeries = false } = {}) {
  if (!rows.length) {
    return {
      measures: emptyMeasures(),
      groups: [],
      series: [],
    };
  }

  if (!timeSeries && rows.length === 1 && rows[0].key == null && rows[0].bucket == null) {
    return {
      measures: measuresFromAggregate(rows[0]),
      groups: [],
      series: [],
    };
  }

  const groups = [];
  const series = [];
  let totalCount = 0;
  let totalSum = 0;

  for (const row of rows) {
    const m = measuresFromAggregate(row);
    totalCount += m.count;
    totalSum += m.sum;
    if (row.bucket != null) {
      series.push({
        bucket: row.bucket,
        key: row.key == null ? null : String(row.key),
        label: row.key == null ? String(row.bucket) : String(row.key),
        measures: m,
      });
    } else if (row.key != null) {
      groups.push({
        key: String(row.key),
        label: String(row.key),
        measures: m,
      });
    }
  }

  return {
    measures: {
      count: totalCount,
      sum: roundMoney(totalSum),
      avg: totalCount ? roundMoney(totalSum / totalCount) : 0,
      min: null,
      max: null,
    },
    groups,
    series,
  };
}

function finalizeDto(ctx, {
  source,
  title,
  measures = emptyMeasures(),
  groups = [],
  series = [],
  rows = [],
  pagination = null,
  stub = false,
  notes = null,
}) {
  const completedAt = new Date();
  const durationMs = completedAt.getTime() - ctx.startedAt.getTime();
  return {
    category: ctx.category,
    title: title || ctx.category,
    grain: ctx.grain,
    filtersApplied: { ...ctx.filters },
    measures,
    groups,
    series,
    rows,
    pagination,
    stub: Boolean(stub),
    notes: notes || null,
    generatedAt: completedAt.toISOString(),
    meta: {
      source,
      readOnly: true,
      caller: CALLER,
      measuresRequested: ctx.measures,
      groupBy: ctx.groupBy,
    },
    summary: buildExecutionSummary({
      status: 'SUCCEEDED',
      rowCount: rows.length || groups.length || series.length,
      total: measures.count,
      page: ctx.page,
      limit: ctx.limit,
      measures: ctx.measures,
      cached: false,
      extra: { durationMs, category: ctx.category },
    }),
  };
}

/* ------------------------ Category handlers ------------------------ */

async function reportBookings(ctx) {
  const where = bookingWhere(ctx.filters);
  const useTime = resolveDateTruncUnit(ctx.grain);
  const rows = await aggregateMoney(Booking, {
    where,
    amountCol: 'totalAmount',
    grain: useTime ? ctx.grain : 'NONE',
    groupCol: ctx.groupBy === 'status' ? 'status' : (ctx.groupBy === 'bookingStatus' ? 'bookingStatus' : null),
  });
  const flat = flattenAggregate(rows, { timeSeries: Boolean(useTime) });
  return finalizeDto(ctx, {
    source: 'Booking',
    title: 'Bookings',
    ...flat,
  });
}

async function reportSales(ctx) {
  const bookingDto = await reportBookings({ ...ctx, category: 'BOOKING' });
  const payWhere = paymentWhere(ctx.filters, { postedOnly: true });
  const useTime = resolveDateTruncUnit(ctx.grain);
  const payRows = await aggregateMoney(Payment, {
    where: payWhere,
    amountCol: 'amount',
    grain: useTime ? ctx.grain : 'NONE',
    dateCol: 'createdAt',
  });
  const payFlat = flattenAggregate(payRows, { timeSeries: Boolean(useTime) });

  return finalizeDto(ctx, {
    source: 'Booking+Payment',
    title: 'Sales',
    measures: {
      count: bookingDto.measures.count,
      sum: payFlat.measures.sum,
      avg: bookingDto.measures.count
        ? roundMoney(payFlat.measures.sum / bookingDto.measures.count)
        : 0,
      min: payFlat.measures.min,
      max: payFlat.measures.max,
    },
    groups: [
      { key: 'bookings', label: 'Bookings', measures: bookingDto.measures },
      { key: 'collections', label: 'Collections', measures: payFlat.measures },
    ],
    series: payFlat.series,
    rows: [],
  });
}

async function reportPayments(ctx) {
  const where = paymentWhere(ctx.filters);
  const useTime = resolveDateTruncUnit(ctx.grain);
  const rows = await aggregateMoney(Payment, {
    where,
    amountCol: 'amount',
    grain: useTime ? ctx.grain : 'NONE',
    groupCol: ctx.groupBy === 'paymentStatus' || ctx.groupBy === 'status'
      ? (ctx.groupBy === 'status' ? 'status' : 'paymentStatus')
      : null,
  });
  const flat = flattenAggregate(rows, { timeSeries: Boolean(useTime) });
  return finalizeDto(ctx, {
    source: 'Payment',
    title: 'Payments',
    ...flat,
  });
}

async function reportCollections(ctx) {
  const where = paymentWhere(ctx.filters, { postedOnly: true });
  const useTime = resolveDateTruncUnit(ctx.grain);
  const rows = await aggregateMoney(Payment, {
    where,
    amountCol: 'amount',
    grain: useTime ? ctx.grain : 'NONE',
    dateCol: 'createdAt',
  });
  const flat = flattenAggregate(rows, { timeSeries: Boolean(useTime) });
  return finalizeDto(ctx, {
    source: 'Payment',
    title: 'Collections',
    ...flat,
  });
}

async function reportOutstanding(ctx) {
  const where = notDeletedFlag({});
  applyDateRange(where, ctx.filters, 'createdAt');
  if (ctx.filters.ventureRef) where.ventureRef = ctx.filters.ventureRef;
  if (ctx.filters.layoutRef) where.layoutRef = ctx.filters.layoutRef;
  if (ctx.filters.plotId) where.plotId = ctx.filters.plotId;

  const bookingAgg = await aggregateMoney(Booking, {
    where: {
      ...where,
      remainingBalance: { [Op.gt]: 0 },
    },
    amountCol: 'remainingBalance',
  });
  const flat = flattenAggregate(bookingAgg);

  let installmentOutstanding = 0;
  if (Installment) {
    const [inst] = await Installment.findAll({
      attributes: [[fn('SUM', col('outstandingAmount')), 'sum']],
      raw: true,
    });
    installmentOutstanding = roundMoney(inst?.sum);
  }

  return finalizeDto(ctx, {
    source: 'Booking(+Installment)',
    title: 'Outstanding',
    measures: {
      ...flat.measures,
      sum: flat.measures.sum,
    },
    groups: [
      {
        key: 'bookingRemainingBalance',
        label: 'Booking remaining balance',
        measures: flat.measures,
      },
      {
        key: 'installmentOutstanding',
        label: 'Installment outstanding',
        measures: {
          ...emptyMeasures(),
          sum: installmentOutstanding,
        },
      },
    ],
    series: [],
    rows: [],
  });
}

async function reportCustomers(ctx) {
  const where = customerWhere(ctx.filters);
  const groupCol = ctx.groupBy === 'customerType'
    ? 'customerType'
    : (ctx.groupBy === 'lifecycleStatus' ? 'lifecycleStatus' : 'lifecycleStatus');
  const rows = await aggregateCount(Customer, {
    where,
    groupCol,
  });
  const flat = flattenAggregate(rows);
  return finalizeDto(ctx, {
    source: 'Customer',
    title: 'Customers',
    ...flat,
  });
}

async function reportCustomerGrowth(ctx) {
  const where = customerWhere(ctx.filters);
  const grain = ctx.grain === 'NONE' ? 'MONTHLY' : ctx.grain;
  const rows = await aggregateCount(Customer, {
    where,
    grain,
  });
  const flat = flattenAggregate(rows, { timeSeries: true });
  return finalizeDto(ctx, {
    source: 'Customer',
    title: 'Customer Growth',
    grain,
    ...flat,
  });
}

async function reportPlotAvailability(ctx) {
  const where = plotWhere(ctx.filters);
  const rows = await aggregateCount(PlotInventoryPlot, {
    where,
    groupCol: 'status',
  });
  const flat = flattenAggregate(rows);
  return finalizeDto(ctx, {
    source: 'PlotInventoryPlot',
    title: 'Plot Availability',
    ...flat,
  });
}

async function reportPlotInventory(ctx) {
  const where = plotWhere(ctx.filters);
  const rows = await aggregateMoney(PlotInventoryPlot, {
    where,
    amountCol: 'totalPrice',
    groupCol: ctx.groupBy === 'propertyType' ? 'propertyType' : 'status',
  });
  const flat = flattenAggregate(rows);
  return finalizeDto(ctx, {
    source: 'PlotInventoryPlot',
    title: 'Plot Inventory',
    ...flat,
  });
}

async function reportVenturePerformance(ctx) {
  const where = bookingWhere(ctx.filters);
  const rows = await aggregateMoney(Booking, {
    where,
    amountCol: 'totalAmount',
    groupCol: 'ventureRef',
  });
  const flat = flattenAggregate(rows);

  const payWhere = paymentWhere(ctx.filters, { postedOnly: true });
  // Collection by joining through booking venture is complex; provide booking-side groups
  return finalizeDto(ctx, {
    source: 'Booking',
    title: 'Venture Performance',
    ...flat,
    notes: 'Grouped by Booking.ventureRef; collections join deferred to M4/M5 facades.',
  });
}

async function reportLayoutOccupancy(ctx) {
  const where = plotWhere(ctx.filters);
  const rows = await PlotInventoryPlot.findAll({
    attributes: [
      [col('layoutRef'), 'key'],
      [col('status'), 'status'],
      [fn('COUNT', col('id')), 'count'],
    ],
    where,
    group: ['layoutRef', 'status'],
    order: [[col('layoutRef'), 'ASC']],
    limit: MAX_GROUP_ROWS,
    raw: true,
    subQuery: false,
  });
  assertGroupLimit(rows.length);

  const byLayout = new Map();
  for (const row of rows) {
    const key = String(row.key || 'UNKNOWN');
    if (!byLayout.has(key)) {
      byLayout.set(key, {
        key,
        label: key,
        measures: emptyMeasures(),
        byStatus: {},
      });
    }
    const entry = byLayout.get(key);
    const c = num(row.count);
    entry.measures.count += c;
    entry.byStatus[String(row.status)] = c;
  }

  const groups = [...byLayout.values()].map((g) => ({
    key: g.key,
    label: g.label,
    measures: g.measures,
    byStatus: g.byStatus,
  }));

  const total = groups.reduce((acc, g) => acc + g.measures.count, 0);
  return finalizeDto(ctx, {
    source: 'PlotInventoryPlot',
    title: 'Layout Occupancy',
    measures: { ...emptyMeasures(), count: total },
    groups,
    series: [],
    rows: groups,
  });
}

async function reportRevenue(ctx) {
  return reportCollections({ ...ctx, category: 'REVENUE' });
}

async function reportCashFlow(ctx) {
  const where = paymentWhere(ctx.filters, { postedOnly: true });
  const grain = ctx.grain === 'NONE' ? 'MONTHLY' : ctx.grain;
  const rows = await aggregateMoney(Payment, {
    where,
    amountCol: 'amount',
    grain,
    dateCol: 'createdAt',
  });
  const flat = flattenAggregate(rows, { timeSeries: true });
  return finalizeDto(ctx, {
    source: 'Payment',
    title: 'Cash Flow (Inflows)',
    grain,
    ...flat,
    notes: 'Outflows are out of Payment Module scope; inflows = posted/approved payments.',
  });
}

async function reportPaymentMethods(ctx) {
  const where = paymentWhere(ctx.filters, { postedOnly: true });
  const rows = await aggregateMoney(Payment, {
    where,
    amountCol: 'amount',
    groupCol: 'paymentMethod',
  });
  const flat = flattenAggregate(rows);
  return finalizeDto(ctx, {
    source: 'Payment',
    title: 'Payment Methods',
    ...flat,
  });
}

async function reportBookingConversion(ctx) {
  const where = bookingWhere(ctx.filters);
  const rows = await aggregateCount(Booking, {
    where,
    groupCol: 'status',
  });
  const flat = flattenAggregate(rows);
  const reserved = flat.groups
    .filter((g) => /RESERV/i.test(g.key))
    .reduce((a, g) => a + g.measures.count, 0);
  const booked = flat.groups
    .filter((g) => /BOOK|PAID|SOLD|REGISTER/i.test(g.key) && !/CANCEL|EXPIRE|REJECT/i.test(g.key))
    .reduce((a, g) => a + g.measures.count, 0);
  const rate = reserved + booked > 0
    ? roundMoney((booked / (reserved + booked)) * 100)
    : 0;

  return finalizeDto(ctx, {
    source: 'Booking',
    title: 'Booking Conversion',
    measures: {
      ...flat.measures,
      avg: rate,
    },
    groups: [
      ...flat.groups,
      {
        key: 'conversionRatePercent',
        label: 'Approx conversion % (booked / reserved+booked)',
        measures: { ...emptyMeasures(), avg: rate, count: booked },
      },
    ],
    series: [],
    rows: [],
  });
}

async function reportCancellation(ctx) {
  const where = bookingWhere(ctx.filters);
  where[Op.or] = [
    { status: { [Op.in]: CANCELLED_BOOKING_STATUSES } },
    { bookingStatus: { [Op.in]: CANCELLED_BOOKING_STATUSES } },
    { cancelledAt: { [Op.ne]: null } },
  ];
  const useTime = resolveDateTruncUnit(ctx.grain);
  const rows = await aggregateCount(Booking, {
    where,
    grain: useTime ? ctx.grain : 'NONE',
    dateCol: 'createdAt',
  });
  const flat = flattenAggregate(rows, { timeSeries: Boolean(useTime) });
  return finalizeDto(ctx, {
    source: 'Booking',
    title: 'Cancellations',
    ...flat,
  });
}

async function reportRegistration(ctx) {
  return finalizeDto(ctx, {
    source: 'Registration',
    title: 'Registration Pipeline',
    measures: emptyMeasures(),
    groups: [],
    series: [],
    rows: [],
    stub: true,
    notes: 'Registration Module not yet available — stub definition only.',
  });
}

async function reportVenturesCount(ctx) {
  const where = ventureWhere(ctx.filters);
  const count = await CompanyVenture.count({ where });
  return finalizeDto(ctx, {
    source: 'CompanyVenture',
    title: 'Ventures',
    measures: { ...emptyMeasures(), count },
  });
}

async function reportLayoutsCount(ctx) {
  const where = {};
  if (ctx.filters.layoutId) where.id = ctx.filters.layoutId;
  if (ctx.filters.layoutRef) where.layoutRef = ctx.filters.layoutRef;
  if (ctx.filters.ventureRef) where.ventureRef = ctx.filters.ventureRef;
  const count = await PlotLayoutConfiguration.count({ where });
  return finalizeDto(ctx, {
    source: 'PlotLayoutConfiguration',
    title: 'Layouts',
    measures: { ...emptyMeasures(), count },
  });
}

async function reportCustom(ctx) {
  const source = String(ctx.source || ctx.filters.source || 'bookings').toLowerCase();
  if (source === 'payments' || source === 'payment') {
    return reportPayments({ ...ctx, category: 'PAYMENT' });
  }
  if (source === 'customers' || source === 'customer') {
    return reportCustomers({ ...ctx, category: 'CUSTOMER' });
  }
  if (source === 'plots' || source === 'plot') {
    return reportPlotInventory({ ...ctx, category: 'PLOT_INVENTORY' });
  }
  if (source === 'ventures' || source === 'venture') {
    return reportVenturesCount(ctx);
  }
  if (source === 'layouts' || source === 'layout') {
    return reportLayoutsCount(ctx);
  }
  return reportBookings({ ...ctx, category: 'BOOKING' });
}

async function reportTimeGrainOps(ctx) {
  // DAILY/WEEKLY/... categories → collections time series at that grain
  return reportCashFlow({ ...ctx, grain: ctx.category });
}

const CATEGORY_HANDLERS = Object.freeze({
  SALES: reportSales,
  BOOKING: reportBookings,
  PAYMENT: reportPayments,
  COLLECTION: reportCollections,
  OUTSTANDING: reportOutstanding,
  CUSTOMER: reportCustomers,
  CUSTOMER_GROWTH: reportCustomerGrowth,
  PLOT_AVAILABILITY: reportPlotAvailability,
  PLOT_INVENTORY: reportPlotInventory,
  VENTURE_PERFORMANCE: reportVenturePerformance,
  LAYOUT_OCCUPANCY: reportLayoutOccupancy,
  REVENUE: reportRevenue,
  CASH_FLOW: reportCashFlow,
  PAYMENT_METHOD: reportPaymentMethods,
  BOOKING_CONVERSION: reportBookingConversion,
  CANCELLATION: reportCancellation,
  REGISTRATION: reportRegistration,
  CUSTOM: reportCustom,
  DAILY: reportTimeGrainOps,
  WEEKLY: reportTimeGrainOps,
  MONTHLY: reportTimeGrainOps,
  QUARTERLY: reportTimeGrainOps,
  YEARLY: reportTimeGrainOps,
});

/**
 * Execute a report aggregation (read-only).
 * @param {object} request
 * @returns {Promise<object>} normalized DTO (no Sequelize instances)
 */
async function runReport(request = {}) {
  const ctx = buildContext(request);
  ctx.filters = await enrichRefs(ctx.filters);

  const handler = CATEGORY_HANDLERS[ctx.category];
  if (!handler) {
    throw reportAggregationFailed(`No handler for category ${ctx.category}`);
  }

  try {
    const dto = await handler(ctx);
    // Ensure no Sequelize models leak
    return JSON.parse(JSON.stringify(dto));
  } catch (error) {
    if (error.code && error.name && /Report|Aggregation|Invalid|Unsupported/i.test(error.name)) {
      throw error;
    }
    throw reportAggregationFailed(error.message || 'Aggregation failed', {
      category: ctx.category,
      cause: error.name,
    });
  }
}

/**
 * List supported categories (for verify / discovery).
 */
function listSupportedCategories() {
  return Object.keys(CATEGORY_HANDLERS);
}

module.exports = {
  runReport,
  listSupportedCategories,
  CATEGORY_HANDLERS,
  CALLER,
  // Exported for focused unit checks (still read-only)
  buildContext,
  bookingWhere,
  paymentWhere,
  customerWhere,
  plotWhere,
};
