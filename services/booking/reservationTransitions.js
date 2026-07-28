'use strict';

/**
 * Reservation Engine transition matrix (canonical VARCHAR statuses).
 */

const {
  RESERVATION_ENGINE_STATUSES,
  RESERVATION_ENGINE_TO_LEGACY_STATUS,
  LEGACY_RESERVATION_TO_ENGINE_STATUS,
  DEFAULT_RESERVATION_ENGINE_STATUS,
} = require('../../constants/bookingModule');
const {
  invalidReservationStatus,
  invalidReservationTransition,
  overrideReasonRequired,
} = require('./reservationErrors');

const RESERVATION_TRANSITIONS = Object.freeze({
  CREATED: Object.freeze(['ACTIVE', 'CANCELLED', 'RELEASED']),
  ACTIVE: Object.freeze([
    'GRACE_PERIOD',
    'EXPIRED',
    'CONVERTED',
    'CANCELLED',
    'RELEASED',
  ]),
  GRACE_PERIOD: Object.freeze([
    'ACTIVE',
    'EXPIRED',
    'CONVERTED',
    'CANCELLED',
    'RELEASED',
  ]),
  EXPIRED: Object.freeze(['RELEASED']),
  CONVERTED: Object.freeze([]),
  CANCELLED: Object.freeze([]),
  RELEASED: Object.freeze([]),
});

function normalizeEngineStatus(value) {
  if (value == null || value === '') return DEFAULT_RESERVATION_ENGINE_STATUS;
  const raw = String(value).trim().toUpperCase();
  if (RESERVATION_ENGINE_STATUSES.includes(raw)) return raw;
  if (LEGACY_RESERVATION_TO_ENGINE_STATUS[raw]) {
    return LEGACY_RESERVATION_TO_ENGINE_STATUS[raw];
  }
  return null;
}

function mapEngineToLegacyStatus(engineStatus) {
  const status = normalizeEngineStatus(engineStatus);
  return RESERVATION_ENGINE_TO_LEGACY_STATUS[status] || 'PENDING_APPROVAL';
}

function mapLegacyToEngineStatus(legacyStatus) {
  const raw = String(legacyStatus || '').trim().toUpperCase();
  return LEGACY_RESERVATION_TO_ENGINE_STATUS[raw] || DEFAULT_RESERVATION_ENGINE_STATUS;
}

function resolveCurrentEngineStatus(reservation) {
  const plain = typeof reservation?.get === 'function'
    ? reservation.get({ plain: true })
    : (reservation || {});
  if (plain.reservationStatus) {
    const normalized = normalizeEngineStatus(plain.reservationStatus);
    if (normalized) return normalized;
  }
  return mapLegacyToEngineStatus(plain.status);
}

function getAllowedTransitions(fromStatus) {
  const from = normalizeEngineStatus(fromStatus);
  return [...(RESERVATION_TRANSITIONS[from] || [])];
}

function canTransition(fromStatus, toStatus, { forceOverride = false } = {}) {
  const to = normalizeEngineStatus(toStatus);
  if (!to || !RESERVATION_ENGINE_STATUSES.includes(to)) return false;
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
  if (!to || !RESERVATION_ENGINE_STATUSES.includes(to)) {
    throw invalidReservationStatus(toStatus);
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
    throw invalidReservationTransition(from, to, allowed);
  }

  return { from, to, noop: false, override: false };
}

module.exports = {
  RESERVATION_TRANSITIONS,
  normalizeEngineStatus,
  mapEngineToLegacyStatus,
  mapLegacyToEngineStatus,
  resolveCurrentEngineStatus,
  getAllowedTransitions,
  canTransition,
  assertTransition,
};
