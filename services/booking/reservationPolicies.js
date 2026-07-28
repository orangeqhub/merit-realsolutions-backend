'use strict';

/**
 * Reservation Engine policy knobs (hold / grace / sources).
 * No persistence — pure configuration helpers.
 */

const {
  DEFAULT_RESERVATION_HOLD_DAYS,
  DEFAULT_RESERVATION_GRACE_DAYS,
  DEFAULT_BOOKING_SOURCE,
} = require('../../constants/bookingModule');

function addDays(date, days) {
  const next = new Date(date);
  next.setDate(next.getDate() + Number(days || 0));
  return next;
}

function resolveHoldDays(value) {
  const n = Number(value);
  if (Number.isFinite(n) && n > 0) return Math.floor(n);
  return DEFAULT_RESERVATION_HOLD_DAYS;
}

function resolveGraceDays(value) {
  const n = Number(value);
  if (Number.isFinite(n) && n >= 0) return Math.floor(n);
  return DEFAULT_RESERVATION_GRACE_DAYS;
}

function computeExpiryDate({ reservationDate = null, expiryDate = null, holdDays = null } = {}) {
  if (expiryDate) return new Date(expiryDate);
  const start = reservationDate ? new Date(reservationDate) : new Date();
  return addDays(start, resolveHoldDays(holdDays));
}

function computeGraceEndsAt({ expiryDate, graceDays = null } = {}) {
  const days = resolveGraceDays(graceDays);
  if (!expiryDate || days <= 0) return null;
  return addDays(new Date(expiryDate), days);
}

function normalizeSource(source) {
  const raw = String(source || DEFAULT_BOOKING_SOURCE).trim().toUpperCase();
  // Legacy plot_reservations.source PG ENUM: WEBSITE | ADMIN | SALES_CRM
  if (raw === 'WEBSITE' || raw === 'ADMIN' || raw === 'SALES_CRM') return raw;
  if (raw === 'AGENT' || raw === 'API') return 'SALES_CRM';
  return 'ADMIN';
}

/**
 * Initial engine status on create.
 * autoActivate / autoApprove → ACTIVE; else CREATED.
 */
function initialEngineStatus({ autoActivate = false, autoApprove = false } = {}) {
  return autoActivate || autoApprove ? 'ACTIVE' : 'CREATED';
}

module.exports = {
  addDays,
  resolveHoldDays,
  resolveGraceDays,
  computeExpiryDate,
  computeGraceEndsAt,
  normalizeSource,
  initialEngineStatus,
  DEFAULT_RESERVATION_HOLD_DAYS,
  DEFAULT_RESERVATION_GRACE_DAYS,
};
