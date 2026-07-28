'use strict';

/**
 * Booking Module domain helpers (normalize / defaults / read only).
 * No reservation engine, booking engine, payment processing, or persistence workflows.
 */

const {
  BOOKING_MODULE_STATUSES,
  BOOKING_ENGINE_STATUSES,
  TERMINAL_BOOKING_STATUSES,
  LEGACY_BOOKING_STATUSES,
  LEGACY_BOOKING_STATUS_TO_CANONICAL,
  CANONICAL_TO_LEGACY_BOOKING_STATUS,
  RESERVATION_MODULE_STATUSES,
  RESERVATION_ENGINE_STATUSES,
  LEGACY_RESERVATION_TO_ENGINE_STATUS,
  TERMINAL_RESERVATION_STATUSES,
  TERMINAL_RESERVATION_ENGINE_STATUSES,
  RESERVATION_SOURCES,
  BOOKING_PARTY_ROLES,
  BOOKING_DOCUMENT_TYPES,
  BOOKING_NOTE_TYPES,
  BOOKING_STATUS_TRANSITION_TYPES,
  PAYMENT_PROJECTION_SOURCES,
  PAYMENT_PROJECTION_STATES,
  DEFAULT_BOOKING_MODULE_STATUS,
  DEFAULT_RESERVATION_MODULE_STATUS,
  DEFAULT_PARTY_ROLE,
  DEFAULT_DOCUMENT_TYPE,
  DEFAULT_NOTE_TYPE,
  DEFAULT_CURRENCY,
  DEFAULT_PROJECTION_SOURCE,
  DEFAULT_BOOKING_SOURCE,
} = require('../constants/bookingModule');

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function toPlain(row) {
  if (!row) return null;
  if (typeof row.get === 'function') return row.get({ plain: true });
  return row;
}

function isValidEnum(value, allowed) {
  if (value == null || value === '') return false;
  const normalized = String(value).trim().toUpperCase();
  return allowed.some((item) => String(item).toUpperCase() === normalized);
}

function normalizeEnum(value, allowed, fallback) {
  if (value == null || value === '') return fallback;
  const raw = String(value).trim();
  if (allowed.includes(raw)) return raw;
  const upper = raw.toUpperCase();
  const match = allowed.find((item) => String(item).toUpperCase() === upper);
  return match || fallback;
}

function normalizeBookingStatus(value) {
  if (value == null || value === '') return DEFAULT_BOOKING_MODULE_STATUS;
  const raw = String(value).trim();
  const upper = raw.toUpperCase();

  // Engine aliases
  if (upper === 'BOOKED') return 'CONFIRMED';
  if (upper === 'RESERVED') return 'DRAFT';
  if (upper === 'EXPIRED') return 'CANCELLED';

  if (BOOKING_ENGINE_STATUSES.includes(upper)) return upper;

  // Legacy ENUM labels
  if (LEGACY_BOOKING_STATUS_TO_CANONICAL[upper]) {
    return LEGACY_BOOKING_STATUS_TO_CANONICAL[upper];
  }
  if (LEGACY_BOOKING_STATUSES.includes(raw)) {
    return LEGACY_BOOKING_STATUS_TO_CANONICAL[raw] || DEFAULT_BOOKING_MODULE_STATUS;
  }

  if (BOOKING_MODULE_STATUSES.includes(upper)) return upper;

  return DEFAULT_BOOKING_MODULE_STATUS;
}

function normalizeLegacyBookingStatus(value) {
  if (value == null || value === '') return 'PAYMENT_PENDING';
  const raw = String(value).trim();
  if (LEGACY_BOOKING_STATUSES.includes(raw)) return raw;
  const upper = raw.toUpperCase();
  if (LEGACY_BOOKING_STATUSES.includes(upper)) return upper;
  const fromCanonical = CANONICAL_TO_LEGACY_BOOKING_STATUS[upper];
  if (fromCanonical) return fromCanonical;
  return 'PAYMENT_PENDING';
}

function mapLegacyBookingStatusToCanonical(legacyStatus) {
  return normalizeBookingStatus(legacyStatus);
}

function mapCanonicalToLegacyBookingStatus(canonicalStatus) {
  const canonical = normalizeBookingStatus(canonicalStatus);
  return CANONICAL_TO_LEGACY_BOOKING_STATUS[canonical] || 'PAYMENT_PENDING';
}

function isValidBookingStatus(value) {
  return isValidEnum(value, BOOKING_MODULE_STATUSES)
    || isValidEnum(value, LEGACY_BOOKING_STATUSES);
}

function isTerminalBookingState(value) {
  const status = normalizeBookingStatus(value);
  return TERMINAL_BOOKING_STATUSES.includes(status);
}

function normalizeReservationStatus(value) {
  if (value == null || value === '') return DEFAULT_RESERVATION_MODULE_STATUS;
  const raw = String(value).trim().toUpperCase();
  if (RESERVATION_ENGINE_STATUSES.includes(raw)) return raw;
  if (LEGACY_RESERVATION_TO_ENGINE_STATUS[raw]) {
    return LEGACY_RESERVATION_TO_ENGINE_STATUS[raw];
  }
  return normalizeEnum(value, RESERVATION_MODULE_STATUSES, DEFAULT_RESERVATION_MODULE_STATUS);
}

function isValidReservationStatus(value) {
  return isValidEnum(value, RESERVATION_ENGINE_STATUSES)
    || isValidEnum(value, RESERVATION_MODULE_STATUSES);
}

function isTerminalReservationState(value) {
  const status = normalizeReservationStatus(value);
  return TERMINAL_RESERVATION_ENGINE_STATUSES.includes(status)
    || TERMINAL_RESERVATION_STATUSES.includes(status);
}

/**
 * Reservation is expired when past expiryDate (and past graceEndsAt when set).
 * Does not mutate rows or change status.
 */
function isReservationExpired(row, now = new Date()) {
  const plain = toPlain(row) || {};
  const status = normalizeReservationStatus(plain.status);
  if (status === 'EXPIRED') return true;
  if (TERMINAL_RESERVATION_STATUSES.includes(status) && status !== 'EXPIRED') {
    return false;
  }

  const grace = plain.graceEndsAt ? new Date(plain.graceEndsAt) : null;
  const expiry = plain.expiryDate ? new Date(plain.expiryDate) : null;
  const cursor = Number.isNaN(now?.getTime?.() ?? Number.NaN) ? new Date() : now;

  if (grace && !Number.isNaN(grace.getTime())) {
    return cursor.getTime() > grace.getTime();
  }
  if (expiry && !Number.isNaN(expiry.getTime())) {
    return cursor.getTime() > expiry.getTime();
  }
  return false;
}

function normalizePartyRole(value) {
  return normalizeEnum(value, BOOKING_PARTY_ROLES, DEFAULT_PARTY_ROLE);
}

function isPrimaryParty(row) {
  const plain = toPlain(row) || {};
  if (plain.isPrimary === true) return true;
  return normalizePartyRole(plain.role) === 'PRIMARY_BUYER';
}

function normalizeDocumentType(value) {
  return normalizeEnum(value, BOOKING_DOCUMENT_TYPES, DEFAULT_DOCUMENT_TYPE);
}

function normalizeNoteType(value) {
  return normalizeEnum(value, BOOKING_NOTE_TYPES, DEFAULT_NOTE_TYPE);
}

function normalizeReservationSource(value) {
  return normalizeEnum(value, RESERVATION_SOURCES, DEFAULT_BOOKING_SOURCE);
}

function normalizeTransitionType(value) {
  return normalizeEnum(value, BOOKING_STATUS_TRANSITION_TYPES, 'BOOKING');
}

function normalizeProjectionSource(value) {
  return normalizeEnum(value, PAYMENT_PROJECTION_SOURCES, DEFAULT_PROJECTION_SOURCE);
}

/**
 * Derive projection state from amounts (domain view only).
 */
function derivePaymentProjectionState(row) {
  const plain = toPlain(row) || {};
  const expected = Number(plain.expectedTotal ?? plain.agreedSaleValue ?? 0);
  const paid = Number(plain.totalPaidProjected ?? 0);

  if (!Number.isFinite(expected) || expected <= 0) {
    return paid > 0 ? 'OVERPAID' : 'EMPTY';
  }
  if (paid <= 0) return 'EMPTY';
  if (paid < expected) return 'PARTIAL';
  if (paid > expected) return 'OVERPAID';
  return 'COMPLETE';
}

function isValidProjectionState(value) {
  return isValidEnum(value, PAYMENT_PROJECTION_STATES);
}

/**
 * Default additive Booking Module fields (does not replace legacy columns).
 */
function defaultBookingFields(overrides = {}) {
  return {
    bookingStatus: DEFAULT_BOOKING_MODULE_STATUS,
    source: DEFAULT_BOOKING_SOURCE,
    version: 1,
    isDeleted: false,
    metadata: {},
    attributes: {},
    ...overrides,
  };
}

/**
 * Read-normalized Booking Module view from a DB/model row (additive; does not mutate).
 */
function readBookingFields(row) {
  const plain = toPlain(row) || {};
  const legacyStatus = plain.status || 'PAYMENT_PENDING';
  const bookingStatus = plain.bookingStatus
    ? normalizeBookingStatus(plain.bookingStatus)
    : mapLegacyBookingStatusToCanonical(legacyStatus);

  return {
    id: plain.id ?? null,
    uuid: plain.uuid || null,
    bookingNumber: plain.bookingNumber || null,
    bookingReference: plain.bookingReference || null,
    entityType: plain.entityType || null,
    entityId: plain.entityId ?? null,
    status: legacyStatus,
    bookingStatus,
    reservationId: plain.reservationId ?? null,
    plotId: plain.plotId ?? (plain.entityType === 'PLOT' ? plain.entityId : null),
    plotRef: plain.plotRef || null,
    plotNumber: plain.plotNumber || null,
    layoutRef: plain.layoutRef || null,
    ventureRef: plain.ventureRef || null,
    source: plain.source ? normalizeReservationSource(plain.source) : null,
    customerUserId: plain.customerUserId ?? null,
    assigneeUserId: plain.assigneeUserId ?? null,
    customerName: plain.customerName || null,
    mobile: plain.mobile || null,
    email: plain.email || null,
    propertyPrice: plain.propertyPrice != null ? Number(plain.propertyPrice) : null,
    totalPaid: plain.totalPaid != null ? Number(plain.totalPaid) : null,
    remainingBalance: plain.remainingBalance != null ? Number(plain.remainingBalance) : null,
    registrationId: plain.registrationId ?? null,
    registrationRef: plain.registrationRef || null,
    version: plain.version != null ? Number(plain.version) : 1,
    isDeleted: Boolean(plain.isDeleted),
    isTerminal: isTerminalBookingState(bookingStatus),
    expiresAt: plain.expiresAt || null,
    graceEndsAt: plain.graceEndsAt || null,
    bookedAt: plain.bookedAt || null,
    cancelledAt: plain.cancelledAt || null,
    completedAt: plain.completedAt || null,
    metadata: isPlainObject(plain.metadata) ? plain.metadata : {},
    attributes: isPlainObject(plain.attributes) ? plain.attributes : {},
  };
}

/**
 * Read-normalized reservation view (additive).
 */
function readReservationFields(row) {
  const plain = toPlain(row) || {};
  const status = plain.reservationStatus
    ? normalizeReservationStatus(plain.reservationStatus)
    : normalizeReservationStatus(plain.status);
  return {
    id: plain.id ?? null,
    uuid: plain.uuid || null,
    reservationNumber: plain.reservationNumber || null,
    plotId: plain.plotId ?? null,
    plotRef: plain.plotRef || null,
    status,
    legacyStatus: plain.status || null,
    reservationStatus: status,
    source: plain.source ? normalizeReservationSource(plain.source) : null,
    bookingId: plain.bookingId ?? null,
    expiryDate: plain.expiryDate || null,
    graceEndsAt: plain.graceEndsAt || null,
    version: plain.version != null ? Number(plain.version) : 1,
    isDeleted: Boolean(plain.isDeleted),
    isTerminal: isTerminalReservationState(status),
    isExpired: isReservationExpired(plain),
    tokenAmount: plain.tokenAmount != null ? Number(plain.tokenAmount) : null,
    metadata: isPlainObject(plain.metadata) ? plain.metadata : {},
    attributes: isPlainObject(plain.attributes) ? plain.attributes : {},
  };
}

module.exports = {
  isPlainObject,
  toPlain,
  isValidEnum,
  normalizeBookingStatus,
  normalizeLegacyBookingStatus,
  mapLegacyBookingStatusToCanonical,
  mapCanonicalToLegacyBookingStatus,
  isValidBookingStatus,
  isTerminalBookingState,
  normalizeReservationStatus,
  isValidReservationStatus,
  isTerminalReservationState,
  isReservationExpired,
  normalizePartyRole,
  isPrimaryParty,
  normalizeDocumentType,
  normalizeNoteType,
  normalizeReservationSource,
  normalizeTransitionType,
  normalizeProjectionSource,
  derivePaymentProjectionState,
  isValidProjectionState,
  defaultBookingFields,
  readBookingFields,
  readReservationFields,
};
