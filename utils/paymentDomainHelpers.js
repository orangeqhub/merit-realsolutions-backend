'use strict';

/**
 * Payment Module domain helpers (normalize / defaults / read-only).
 * No payment engine, posting, approval, or persistence workflows.
 */

const {
  PAYMENT_ENGINE_STATUSES,
  TERMINAL_PAYMENT_STATUSES,
  POSTED_PAYMENT_STATUSES,
  LEGACY_PAYMENT_STATUSES,
  LEGACY_PAYMENT_STATUS_TO_CANONICAL,
  CANONICAL_TO_LEGACY_PAYMENT_STATUS,
  RECEIPT_STATUSES,
  PAYMENT_MODULE_METHODS,
  PAYMENT_METHOD_ALIASES,
  ADJUSTMENT_TYPES,
  ALLOCATION_TYPES,
  SCHEDULE_STATUSES,
  INSTALLMENT_MODULE_STATUSES,
  DEFAULT_PAYMENT_ENGINE_STATUS,
  DEFAULT_RECEIPT_STATUS,
  DEFAULT_PAYMENT_METHOD,
  DEFAULT_CURRENCY,
  DEFAULT_ALLOCATION_TYPE,
  DEFAULT_SCHEDULE_STATUS,
  DEFAULT_INSTALLMENT_STATUS,
} = require('../constants/paymentModule');

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function toPlain(row) {
  if (!row) return null;
  if (typeof row.get === 'function') return row.get({ plain: true });
  return row;
}

function roundMoney(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Number(n.toFixed(2));
}

function normalizeEnum(value, allowed, fallback) {
  if (value == null || value === '') return fallback;
  const raw = String(value).trim();
  if (allowed.includes(raw)) return raw;
  const upper = raw.toUpperCase();
  const match = allowed.find((item) => String(item).toUpperCase() === upper);
  return match || fallback;
}

function normalizePaymentStatus(value) {
  if (value == null || value === '') return DEFAULT_PAYMENT_ENGINE_STATUS;
  const raw = String(value).trim();
  const upper = raw.toUpperCase();

  if (PAYMENT_ENGINE_STATUSES.includes(upper)) return upper;
  if (LEGACY_PAYMENT_STATUS_TO_CANONICAL[upper]) {
    return LEGACY_PAYMENT_STATUS_TO_CANONICAL[upper];
  }
  if (LEGACY_PAYMENT_STATUSES.includes(raw)) {
    return LEGACY_PAYMENT_STATUS_TO_CANONICAL[raw] || DEFAULT_PAYMENT_ENGINE_STATUS;
  }
  return DEFAULT_PAYMENT_ENGINE_STATUS;
}

function mapCanonicalToLegacyPaymentStatus(canonical) {
  const status = normalizePaymentStatus(canonical);
  return CANONICAL_TO_LEGACY_PAYMENT_STATUS[status] || 'INITIATED';
}

function mapLegacyToCanonicalPaymentStatus(legacy) {
  return normalizePaymentStatus(legacy);
}

function resolvePaymentStatus(payment) {
  const plain = toPlain(payment) || {};
  if (plain.paymentStatus) {
    return normalizePaymentStatus(plain.paymentStatus);
  }
  return normalizePaymentStatus(plain.status);
}

function isTerminalPaymentStatus(value) {
  return TERMINAL_PAYMENT_STATUSES.includes(normalizePaymentStatus(value));
}

function isPostedPaymentStatus(value) {
  return POSTED_PAYMENT_STATUSES.includes(normalizePaymentStatus(value));
}

function normalizeReceiptStatus(value) {
  return normalizeEnum(value, RECEIPT_STATUSES, DEFAULT_RECEIPT_STATUS);
}

function isReceiptActive(value) {
  return normalizeReceiptStatus(value) === 'ISSUED';
}

function isReceiptVoided(value) {
  const status = normalizeReceiptStatus(value);
  return status === 'VOIDED' || status === 'SUPERSEDED';
}

function normalizePaymentMethod(value) {
  if (value == null || value === '') return DEFAULT_PAYMENT_METHOD;
  const upper = String(value).trim().toUpperCase();
  if (PAYMENT_MODULE_METHODS.includes(upper)) return upper;
  if (PAYMENT_METHOD_ALIASES[upper]) return PAYMENT_METHOD_ALIASES[upper];
  return DEFAULT_PAYMENT_METHOD;
}

function normalizeAdjustmentType(value) {
  return normalizeEnum(value, ADJUSTMENT_TYPES, 'CORRECTION');
}

function normalizeAllocationType(value) {
  return normalizeEnum(value, ALLOCATION_TYPES, DEFAULT_ALLOCATION_TYPE);
}

function normalizeScheduleStatus(value) {
  return normalizeEnum(value, SCHEDULE_STATUSES, DEFAULT_SCHEDULE_STATUS);
}

function normalizeInstallmentStatus(value) {
  return normalizeEnum(value, INSTALLMENT_MODULE_STATUSES, DEFAULT_INSTALLMENT_STATUS);
}

/**
 * Read-only outstanding from expected vs allocated/paid figures.
 * Does not mutate rows or invent ledger entries.
 */
function calculateOutstanding({
  expectedAmount = 0,
  allocatedAmount = 0,
  receivedAmount = 0,
  totalPaid = null,
} = {}) {
  const expected = roundMoney(expectedAmount);
  const paid = totalPaid != null
    ? roundMoney(totalPaid)
    : roundMoney(Math.max(Number(allocatedAmount) || 0, Number(receivedAmount) || 0));
  return roundMoney(Math.max(0, expected - paid));
}

function summarizeInstallments(installments = []) {
  const rows = (Array.isArray(installments) ? installments : []).map(toPlain).filter(Boolean);
  let expectedTotal = 0;
  let allocatedTotal = 0;
  let outstandingTotal = 0;
  let paidCount = 0;
  let pendingCount = 0;
  let partialCount = 0;
  let overdueCount = 0;

  for (const row of rows) {
    const expected = roundMoney(row.expectedAmount ?? row.amount ?? 0);
    const allocated = roundMoney(row.allocatedAmount ?? row.paidAmount ?? 0);
    const outstanding = row.outstandingAmount != null
      ? roundMoney(row.outstandingAmount)
      : calculateOutstanding({ expectedAmount: expected, allocatedAmount: allocated });
    expectedTotal += expected;
    allocatedTotal += allocated;
    outstandingTotal += outstanding;

    const status = normalizeInstallmentStatus(row.installmentStatus || row.status);
    if (status === 'PAID') paidCount += 1;
    else if (status === 'PARTIAL') partialCount += 1;
    else if (status === 'OVERDUE') overdueCount += 1;
    else if (status === 'PENDING') pendingCount += 1;
  }

  return {
    count: rows.length,
    expectedTotal: roundMoney(expectedTotal),
    allocatedTotal: roundMoney(allocatedTotal),
    outstandingTotal: roundMoney(outstandingTotal),
    paidCount,
    pendingCount,
    partialCount,
    overdueCount,
  };
}

function summarizeSchedule(schedule) {
  const plain = toPlain(schedule) || {};
  const installmentSummary = summarizeInstallments(plain.installments || plain.lines || []);
  return {
    id: plain.id || null,
    scheduleNumber: plain.scheduleNumber || null,
    bookingId: plain.bookingId || null,
    scheduleStatus: normalizeScheduleStatus(plain.scheduleStatus),
    totalAmount: roundMoney(plain.totalAmount ?? installmentSummary.expectedTotal),
    outstandingAmount: roundMoney(
      plain.outstandingAmount != null
        ? plain.outstandingAmount
        : installmentSummary.outstandingTotal
    ),
    currency: plain.currency || DEFAULT_CURRENCY,
    installmentSummary,
  };
}

function defaultPaymentFields(overrides = {}) {
  return {
    paymentStatus: DEFAULT_PAYMENT_ENGINE_STATUS,
    currency: DEFAULT_CURRENCY,
    paymentMethod: DEFAULT_PAYMENT_METHOD,
    expectedAmount: 0,
    receivedAmount: 0,
    verifiedAmount: null,
    version: 1,
    isDeleted: false,
    metadata: {},
    attributes: {},
    ...overrides,
  };
}

function defaultReceiptFields(overrides = {}) {
  return {
    receiptStatus: DEFAULT_RECEIPT_STATUS,
    bookingSnapshot: {},
    customerSnapshot: {},
    paymentSnapshot: {},
    version: 1,
    metadata: {},
    attributes: {},
    ...overrides,
  };
}

function defaultScheduleFields(overrides = {}) {
  return {
    scheduleStatus: DEFAULT_SCHEDULE_STATUS,
    totalAmount: 0,
    outstandingAmount: 0,
    currency: DEFAULT_CURRENCY,
    version: 1,
    isDeleted: false,
    metadata: {},
    attributes: {},
    ...overrides,
  };
}

function mergeMetadata(prior, incoming) {
  const base = isPlainObject(prior) ? { ...prior } : {};
  if (!isPlainObject(incoming)) return base;
  for (const [key, value] of Object.entries(incoming)) {
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
    base[key] = value;
  }
  return base;
}

function readMetadata(row, key = null, fallback = undefined) {
  const plain = toPlain(row) || {};
  const meta = isPlainObject(plain.metadata) ? plain.metadata : {};
  if (key == null) return meta;
  return Object.prototype.hasOwnProperty.call(meta, key) ? meta[key] : fallback;
}

module.exports = {
  toPlain,
  roundMoney,
  normalizePaymentStatus,
  mapCanonicalToLegacyPaymentStatus,
  mapLegacyToCanonicalPaymentStatus,
  resolvePaymentStatus,
  isTerminalPaymentStatus,
  isPostedPaymentStatus,
  normalizeReceiptStatus,
  isReceiptActive,
  isReceiptVoided,
  normalizePaymentMethod,
  normalizeAdjustmentType,
  normalizeAllocationType,
  normalizeScheduleStatus,
  normalizeInstallmentStatus,
  calculateOutstanding,
  summarizeInstallments,
  summarizeSchedule,
  defaultPaymentFields,
  defaultReceiptFields,
  defaultScheduleFields,
  mergeMetadata,
  readMetadata,
};
