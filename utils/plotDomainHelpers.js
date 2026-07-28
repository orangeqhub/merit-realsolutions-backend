'use strict';

/**
 * Lightweight Plot Module domain helpers (enum normalize / defaults only).
 * No lifecycle engine, pricing, booking, or persistence logic.
 */

const {
  PROPERTY_TYPES,
  LIFECYCLE_STATUSES,
  BOOKING_STATES,
  OWNERSHIP_TYPES,
  AREA_UNITS,
  SHAPE_TYPES,
  LEGACY_PLOT_STATUSES,
  PRICE_HISTORY_REASONS,
  STATUS_TRANSITION_TYPES,
  DEFAULT_PROPERTY_TYPE,
  DEFAULT_LIFECYCLE_STATUS,
  DEFAULT_BOOKING_STATE,
  DEFAULT_OWNERSHIP_TYPE,
  DEFAULT_AREA_UNIT,
  DEFAULT_SHAPE_TYPE,
  DEFAULT_LEGACY_STATUS,
  LEGACY_STATUS_TO_LIFECYCLE,
  LIFECYCLE_TO_LEGACY_STATUS,
  LEGACY_STATUS_TO_BOOKING_STATE,
} = require('../constants/plot');

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function toPlain(row) {
  if (!row) return null;
  if (typeof row.get === 'function') return row.get({ plain: true });
  return row;
}

function normalizeEnum(value, allowed, fallback) {
  if (value == null || value === '') return fallback;
  const normalized = String(value).trim().toUpperCase();
  if (allowed.includes(normalized)) return normalized;
  // Legacy Title-case status values (Available, Reserved, …)
  if (allowed.includes(value)) return value;
  const titleMatch = allowed.find((item) => String(item).toUpperCase() === normalized);
  return titleMatch || fallback;
}

function isValidEnum(value, allowed) {
  if (value == null || value === '') return false;
  const normalized = String(value).trim().toUpperCase();
  return allowed.some((item) => String(item).toUpperCase() === normalized);
}

function normalizePropertyType(value) {
  return normalizeEnum(value, PROPERTY_TYPES, DEFAULT_PROPERTY_TYPE);
}

function normalizeLifecycleStatus(value) {
  return normalizeEnum(value, LIFECYCLE_STATUSES, DEFAULT_LIFECYCLE_STATUS);
}

function normalizeBookingState(value) {
  return normalizeEnum(value, BOOKING_STATES, DEFAULT_BOOKING_STATE);
}

function normalizeOwnershipType(value) {
  return normalizeEnum(value, OWNERSHIP_TYPES, DEFAULT_OWNERSHIP_TYPE);
}

function normalizeAreaUnit(value) {
  return normalizeEnum(value, AREA_UNITS, DEFAULT_AREA_UNIT);
}

function normalizeShapeType(value) {
  return normalizeEnum(value, SHAPE_TYPES, DEFAULT_SHAPE_TYPE);
}

function normalizeLegacyStatus(value) {
  if (value == null || value === '') return DEFAULT_LEGACY_STATUS;
  const raw = String(value).trim();
  if (LEGACY_PLOT_STATUSES.includes(raw)) return raw;
  const upper = raw.toUpperCase();
  const fromLifecycle = LIFECYCLE_TO_LEGACY_STATUS[upper];
  if (fromLifecycle) return fromLifecycle;
  const title = LEGACY_PLOT_STATUSES.find((s) => s.toUpperCase() === upper);
  return title || DEFAULT_LEGACY_STATUS;
}

function mapLegacyStatusToLifecycle(legacyStatus) {
  const legacy = normalizeLegacyStatus(legacyStatus);
  return LEGACY_STATUS_TO_LIFECYCLE[legacy] || DEFAULT_LIFECYCLE_STATUS;
}

function mapLifecycleToLegacyStatus(lifecycleStatus) {
  const lifecycle = normalizeLifecycleStatus(lifecycleStatus);
  return LIFECYCLE_TO_LEGACY_STATUS[lifecycle] || DEFAULT_LEGACY_STATUS;
}

function mapLegacyStatusToBookingState(legacyStatus) {
  const legacy = normalizeLegacyStatus(legacyStatus);
  return LEGACY_STATUS_TO_BOOKING_STATE[legacy] || DEFAULT_BOOKING_STATE;
}

function normalizePriceHistoryReason(value) {
  return normalizeEnum(value, PRICE_HISTORY_REASONS, 'OTHER');
}

function normalizeTransitionType(value) {
  return normalizeEnum(value, STATUS_TRANSITION_TYPES, 'LEGACY_STATUS');
}

/**
 * Default typed field bag for new Plot Module rows (does not replace legacy columns).
 */
function defaultPlotModuleFields(overrides = {}) {
  return {
    propertyType: DEFAULT_PROPERTY_TYPE,
    areaUnit: DEFAULT_AREA_UNIT,
    lifecycleStatus: DEFAULT_LIFECYCLE_STATUS,
    bookingState: DEFAULT_BOOKING_STATE,
    ownershipType: DEFAULT_OWNERSHIP_TYPE,
    shapeType: DEFAULT_SHAPE_TYPE,
    isCorner: false,
    isPremium: false,
    isBlocked: false,
    isLitigation: false,
    isMortgaged: false,
    isVerified: false,
    isFeatured: false,
    isDeleted: false,
    attributes: {},
    ...overrides,
  };
}

/**
 * Read-normalized Plot Module view from a DB/model row (additive; does not mutate).
 */
function readPlotModuleFields(row) {
  const plain = toPlain(row) || {};
  const legacyStatus = plain.status || DEFAULT_LEGACY_STATUS;

  return {
    plotRef: plain.plotRef || null,
    plotNumber: plain.plotNumber || null,
    unitCode: plain.unitCode || null,
    displayName: plain.displayName || plain.plotNumber || null,
    layoutRef: plain.layoutRef || null,
    ventureRef: plain.ventureRef || null,
    propertyType: normalizePropertyType(plain.propertyType),
    propertySubtype: plain.propertySubtype || null,
    customTypeLabel: plain.customTypeLabel || null,
    area: plain.area != null ? Number(plain.area) : (plain.areaSqYards != null ? Number(plain.areaSqYards) : null),
    areaUnit: normalizeAreaUnit(plain.areaUnit),
    areaSqYards: plain.areaSqYards != null ? Number(plain.areaSqYards) : null,
    facing: plain.facing || null,
    roadWidth: plain.roadWidth != null ? Number(plain.roadWidth) : null,
    shapeType: normalizeShapeType(plain.shapeType),
    lifecycleStatus: plain.lifecycleStatus
      ? normalizeLifecycleStatus(plain.lifecycleStatus)
      : mapLegacyStatusToLifecycle(legacyStatus),
    bookingState: plain.bookingState
      ? normalizeBookingState(plain.bookingState)
      : mapLegacyStatusToBookingState(legacyStatus),
    ownershipType: normalizeOwnershipType(plain.ownershipType),
    currentOwnerRef: plain.currentOwnerRef || null,
    currentPrice: plain.currentPrice != null
      ? Number(plain.currentPrice)
      : (plain.totalPrice != null ? Number(plain.totalPrice) : null),
    basePrice: plain.basePrice != null ? Number(plain.basePrice) : null,
    status: normalizeLegacyStatus(legacyStatus),
    isCorner: Boolean(plain.isCorner),
    isPremium: Boolean(plain.isPremium),
    isBlocked: Boolean(plain.isBlocked),
    isLitigation: Boolean(plain.isLitigation),
    isMortgaged: Boolean(plain.isMortgaged),
    isVerified: Boolean(plain.isVerified),
    isFeatured: Boolean(plain.isFeatured),
    isDeleted: Boolean(plain.isDeleted),
    attributes: isPlainObject(plain.attributes) ? { ...plain.attributes } : {},
  };
}

module.exports = {
  toPlain,
  isPlainObject,
  normalizeEnum,
  isValidEnum,
  normalizePropertyType,
  normalizeLifecycleStatus,
  normalizeBookingState,
  normalizeOwnershipType,
  normalizeAreaUnit,
  normalizeShapeType,
  normalizeLegacyStatus,
  mapLegacyStatusToLifecycle,
  mapLifecycleToLegacyStatus,
  mapLegacyStatusToBookingState,
  normalizePriceHistoryReason,
  normalizeTransitionType,
  defaultPlotModuleFields,
  readPlotModuleFields,
  isValidPropertyType: (v) => isValidEnum(v, PROPERTY_TYPES),
  isValidLifecycleStatus: (v) => isValidEnum(v, LIFECYCLE_STATUSES),
  isValidBookingState: (v) => isValidEnum(v, BOOKING_STATES),
  isValidOwnershipType: (v) => isValidEnum(v, OWNERSHIP_TYPES),
  isValidAreaUnit: (v) => isValidEnum(v, AREA_UNITS),
};
