'use strict';

/**
 * Booking Engine transition matrix (canonical VARCHAR statuses).
 */

const {
  BOOKING_ENGINE_STATUSES,
  CANONICAL_TO_LEGACY_BOOKING_STATUS,
  LEGACY_BOOKING_STATUS_TO_CANONICAL,
  DEFAULT_BOOKING_ENGINE_STATUS,
} = require('../../constants/bookingModule');
const {
  invalidBookingStatus,
  invalidBookingTransition,
  overrideReasonRequired,
} = require('./bookingErrors');

const BOOKING_TRANSITIONS = Object.freeze({
  DRAFT: Object.freeze(['CONFIRMED', 'CANCELLED', 'VOID']),
  CONFIRMED: Object.freeze([
    'PARTIALLY_PAID',
    'FULLY_PAID',
    'CANCELLED',
    'TRANSFERRED',
    'VOID',
  ]),
  PARTIALLY_PAID: Object.freeze([
    'FULLY_PAID',
    'CANCELLED',
    'TRANSFERRED',
    'VOID',
  ]),
  FULLY_PAID: Object.freeze([
    'READY_FOR_REGISTRATION',
    'REGISTERED',
    'CANCELLED',
    'TRANSFERRED',
  ]),
  READY_FOR_REGISTRATION: Object.freeze(['REGISTERED', 'CANCELLED']),
  REGISTERED: Object.freeze(['COMPLETED']),
  COMPLETED: Object.freeze(['REOPENED']),
  CANCELLED: Object.freeze(['REOPENED']),
  TRANSFERRED: Object.freeze([]),
  VOID: Object.freeze([]),
  REOPENED: Object.freeze(['CONFIRMED', 'CANCELLED', 'VOID']),
});

function normalizeEngineStatus(value) {
  if (value == null || value === '') return DEFAULT_BOOKING_ENGINE_STATUS;
  const raw = String(value).trim().toUpperCase();
  if (raw === 'BOOKED') return 'CONFIRMED';
  if (raw === 'RESERVED') return 'DRAFT';
  if (raw === 'EXPIRED') return 'CANCELLED';
  if (BOOKING_ENGINE_STATUSES.includes(raw)) return raw;
  if (LEGACY_BOOKING_STATUS_TO_CANONICAL[raw]) {
    return LEGACY_BOOKING_STATUS_TO_CANONICAL[raw];
  }
  return null;
}

function mapEngineToLegacyStatus(engineStatus) {
  const status = normalizeEngineStatus(engineStatus);
  return CANONICAL_TO_LEGACY_BOOKING_STATUS[status] || 'BOOKED';
}

function resolveCurrentEngineStatus(booking) {
  const plain = typeof booking?.get === 'function'
    ? booking.get({ plain: true })
    : (booking || {});
  if (plain.bookingStatus) {
    const normalized = normalizeEngineStatus(plain.bookingStatus);
    if (normalized) return normalized;
  }
  return normalizeEngineStatus(plain.status) || DEFAULT_BOOKING_ENGINE_STATUS;
}

function getAllowedTransitions(fromStatus) {
  const from = normalizeEngineStatus(fromStatus);
  return [...(BOOKING_TRANSITIONS[from] || [])];
}

function canTransition(fromStatus, toStatus, { forceOverride = false } = {}) {
  const to = normalizeEngineStatus(toStatus);
  if (!to || !BOOKING_ENGINE_STATUSES.includes(to)) return false;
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
  if (!to || !BOOKING_ENGINE_STATUSES.includes(to)) {
    throw invalidBookingStatus(toStatus);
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
    throw invalidBookingTransition(from, to, allowed);
  }
  return { from, to, noop: false, override: false };
}

module.exports = {
  BOOKING_TRANSITIONS,
  normalizeEngineStatus,
  mapEngineToLegacyStatus,
  resolveCurrentEngineStatus,
  getAllowedTransitions,
  canTransition,
  assertTransition,
};
