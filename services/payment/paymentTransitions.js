'use strict';

/**
 * Payment Engine transition matrix (canonical VARCHAR statuses).
 */

const {
  PAYMENT_ENGINE_STATUSES,
  LEGACY_PAYMENT_STATUS_TO_CANONICAL,
  CANONICAL_TO_LEGACY_PAYMENT_STATUS,
  DEFAULT_PAYMENT_ENGINE_STATUS,
} = require('../../constants/paymentModule');
const {
  invalidPaymentStatus,
  invalidPaymentTransition,
  overrideReasonRequired,
} = require('./paymentErrors');

const PAYMENT_TRANSITIONS = Object.freeze({
  CREATED: Object.freeze(['PENDING_VERIFICATION', 'VOID', 'REJECTED']),
  PENDING_VERIFICATION: Object.freeze(['VERIFIED', 'REJECTED', 'VOID']),
  VERIFIED: Object.freeze(['APPROVED', 'REJECTED', 'VOID']),
  APPROVED: Object.freeze(['POSTED', 'VOID']),
  POSTED: Object.freeze(['REVERSED']),
  REJECTED: Object.freeze([]),
  VOID: Object.freeze([]),
  REVERSED: Object.freeze([]),
});

function normalizeEngineStatus(value) {
  if (value == null || value === '') return DEFAULT_PAYMENT_ENGINE_STATUS;
  const raw = String(value).trim().toUpperCase();
  if (PAYMENT_ENGINE_STATUSES.includes(raw)) return raw;
  if (LEGACY_PAYMENT_STATUS_TO_CANONICAL[raw]) {
    return LEGACY_PAYMENT_STATUS_TO_CANONICAL[raw];
  }
  return null;
}

function mapEngineToLegacyStatus(engineStatus) {
  const status = normalizeEngineStatus(engineStatus);
  return CANONICAL_TO_LEGACY_PAYMENT_STATUS[status] || 'INITIATED';
}

function resolveCurrentEngineStatus(payment) {
  const plain = typeof payment?.get === 'function'
    ? payment.get({ plain: true })
    : (payment || {});
  if (plain.paymentStatus) {
    const normalized = normalizeEngineStatus(plain.paymentStatus);
    if (normalized) return normalized;
  }
  return normalizeEngineStatus(plain.status) || DEFAULT_PAYMENT_ENGINE_STATUS;
}

function getAllowedTransitions(fromStatus) {
  const from = normalizeEngineStatus(fromStatus);
  return [...(PAYMENT_TRANSITIONS[from] || [])];
}

function canTransition(fromStatus, toStatus, { forceOverride = false } = {}) {
  const to = normalizeEngineStatus(toStatus);
  if (!to || !PAYMENT_ENGINE_STATUSES.includes(to)) return false;
  const from = normalizeEngineStatus(fromStatus);
  if (from === to) return true;
  if (forceOverride) return true;
  return getAllowedTransitions(from).includes(to);
}

function assertTransition(fromStatus, toStatus, {
  forceOverride = false,
  reason = null,
} = {}) {
  const to = normalizeEngineStatus(toStatus);
  if (!to || !PAYMENT_ENGINE_STATUSES.includes(to)) {
    throw invalidPaymentStatus(toStatus);
  }
  const from = normalizeEngineStatus(fromStatus);
  if (from === to) {
    return { from, to, noop: true, override: false };
  }
  if (forceOverride) {
    const text = reason == null ? '' : String(reason).trim();
    if (!text) throw overrideReasonRequired();
    return { from, to, noop: false, override: true };
  }
  const allowed = getAllowedTransitions(from);
  if (!allowed.includes(to)) {
    throw invalidPaymentTransition(from, to, allowed);
  }
  return { from, to, noop: false, override: false };
}

module.exports = {
  PAYMENT_TRANSITIONS,
  normalizeEngineStatus,
  mapEngineToLegacyStatus,
  resolveCurrentEngineStatus,
  getAllowedTransitions,
  canTransition,
  assertTransition,
};
