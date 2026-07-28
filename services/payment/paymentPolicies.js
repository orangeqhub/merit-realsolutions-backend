'use strict';

/**
 * Payment Engine policies (methods, references, amounts).
 * No persistence workflows.
 */

const {
  PAYMENT_MODULE_METHODS,
  DEFAULT_PAYMENT_METHOD,
  DEFAULT_CURRENCY,
  PAYMENT_METHOD_ALIASES,
} = require('../../constants/paymentModule');

function roundMoney(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Number(n.toFixed(2));
}

function normalizeMethod(value) {
  if (value == null || value === '') return DEFAULT_PAYMENT_METHOD;
  const upper = String(value).trim().toUpperCase();
  if (PAYMENT_MODULE_METHODS.includes(upper)) return upper;
  if (PAYMENT_METHOD_ALIASES[upper]) return PAYMENT_METHOD_ALIASES[upper];
  return null;
}

/**
 * Method-specific reference expectations (format hints only).
 * Returns { ok, message } — validators decide whether to hard-fail.
 */
function validateReferenceForMethod(method, referenceNumber) {
  const ref = referenceNumber == null ? '' : String(referenceNumber).trim();
  const normalized = normalizeMethod(method) || method;

  if (normalized === 'CASH') {
    return { ok: true, optional: true };
  }
  if (normalized === 'CHEQUE' || normalized === 'DEMAND_DRAFT') {
    if (!ref) {
      return { ok: false, message: 'referenceNumber is required for CHEQUE/DEMAND_DRAFT' };
    }
    if (ref.length < 3) {
      return { ok: false, message: 'referenceNumber looks too short for CHEQUE/DEMAND_DRAFT' };
    }
    return { ok: true };
  }
  if (normalized === 'BANK_TRANSFER' || normalized === 'UPI') {
    if (!ref) {
      return { ok: false, message: `referenceNumber is required for ${normalized}` };
    }
    if (ref.length < 4) {
      return { ok: false, message: `referenceNumber looks too short for ${normalized}` };
    }
    return { ok: true };
  }
  return { ok: true, optional: true };
}

function resolveCreateAmounts(payload = {}) {
  const amount = roundMoney(payload.amount ?? payload.receivedAmount ?? 0);
  const expected = payload.expectedAmount != null
    ? roundMoney(payload.expectedAmount)
    : amount;
  const received = payload.receivedAmount != null
    ? roundMoney(payload.receivedAmount)
    : amount;
  return { amount, expectedAmount: expected, receivedAmount: received };
}

module.exports = {
  roundMoney,
  normalizeMethod,
  validateReferenceForMethod,
  resolveCreateAmounts,
  DEFAULT_PAYMENT_METHOD,
  DEFAULT_CURRENCY,
  PAYMENT_MODULE_METHODS,
};
