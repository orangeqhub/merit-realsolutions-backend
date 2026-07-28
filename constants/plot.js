'use strict';

/**
 * Plot Module typed values (VARCHAR-backed; not PostgreSQL ENUMs).
 * Legacy `plot_inventory_plots.status` PG ENUM remains unchanged for BC.
 */

const PROPERTY_TYPES = Object.freeze([
  'RESIDENTIAL_PLOT',
  'COMMERCIAL_PLOT',
  'VILLA',
  'FARM_LAND',
  'APARTMENT',
  'INDEPENDENT_HOUSE',
  'CUSTOM',
]);

const LIFECYCLE_STATUSES = Object.freeze([
  'AVAILABLE',
  'HOLD',
  'RESERVED',
  'BOOKED',
  'PARTIALLY_PAID',
  'SOLD',
  'REGISTERED',
  'COMPLETED',
  'BLOCKED',
  'CANCELLED_SALE',
]);

const BOOKING_STATES = Object.freeze([
  'NONE',
  'AVAILABLE',
  'RESERVED',
  'BOOKED',
  'PAYMENT_PENDING',
  'PAYMENT_PARTIAL',
  'PAYMENT_COMPLETED',
  'EXPIRED',
  'CANCELLED',
]);

const OWNERSHIP_TYPES = Object.freeze([
  'COMPANY',
  'PARTNER',
  'JOINT_VENTURE',
  'EXTERNAL',
  'TRANSFERRED',
  'RESALE',
]);

const AREA_UNITS = Object.freeze([
  'SQ_YARDS',
  'SQ_METERS',
  'SQ_FEET',
  'ACRES',
  'CENTS',
  'HECTARES',
]);

const SHAPE_TYPES = Object.freeze([
  'POLYGON',
  'RECTANGLE',
  'IRREGULAR',
  'POINT',
  'MULTI_POLYGON',
]);

/** Legacy PG ENUM values on plot_inventory_plots.status (do not replace). */
const LEGACY_PLOT_STATUSES = Object.freeze([
  'Available',
  'Reserved',
  'Booked',
  'Registered',
  'Sold',
  'Blocked',
]);

const PRICE_HISTORY_REASONS = Object.freeze([
  'REVISION',
  'LAUNCH',
  'CAMPAIGN',
  'CORRECTION',
  'NEGOTIATION',
  'SALE_CLOSE',
  'IMPORT',
  'OTHER',
]);

const STATUS_TRANSITION_TYPES = Object.freeze([
  'LEGACY_STATUS',
  'LIFECYCLE',
  'BOOKING',
  'ADMIN_OVERRIDE',
]);

/**
 * Allowed Plot Module lifecycle transitions (inventory truth).
 * Admin override may bypass this matrix when forceOverride=true + reason.
 */
const LIFECYCLE_TRANSITIONS = Object.freeze({
  AVAILABLE: Object.freeze(['HOLD', 'RESERVED', 'BLOCKED']),
  HOLD: Object.freeze(['AVAILABLE', 'RESERVED', 'BLOCKED']),
  RESERVED: Object.freeze(['BOOKED', 'AVAILABLE', 'CANCELLED_SALE', 'BLOCKED']),
  // Includes sales-engine path BOOKED → REGISTERED (BC) and architecture BOOKED → SOLD / PARTIALLY_PAID.
  BOOKED: Object.freeze([
    'PARTIALLY_PAID',
    'SOLD',
    'REGISTERED',
    'CANCELLED_SALE',
    'AVAILABLE',
  ]),
  PARTIALLY_PAID: Object.freeze(['SOLD', 'CANCELLED_SALE', 'BOOKED']),
  // Architecture: SOLD → REGISTERED. Sales may also land on SOLD first.
  SOLD: Object.freeze(['REGISTERED']),
  // Architecture: REGISTERED → COMPLETED. Sales path: REGISTERED → SOLD.
  REGISTERED: Object.freeze(['COMPLETED', 'SOLD']),
  COMPLETED: Object.freeze([]),
  BLOCKED: Object.freeze(['AVAILABLE']),
  CANCELLED_SALE: Object.freeze(['AVAILABLE']),
});

/** Timeline event types owned by the Plot Lifecycle Engine. */
const LIFECYCLE_TIMELINE_EVENTS = Object.freeze({
  LIFECYCLE_CHANGED: 'LIFECYCLE_CHANGED',
  LIFECYCLE_OVERRIDE: 'LIFECYCLE_OVERRIDE',
});

/** Forward commercial states blocked when isLitigation / isMortgaged (unless override). */
const RESTRICTED_FORWARD_LIFECYCLE = Object.freeze([
  'RESERVED',
  'BOOKED',
  'PARTIALLY_PAID',
  'SOLD',
  'REGISTERED',
  'COMPLETED',
]);

const DEFAULT_PROPERTY_TYPE = 'RESIDENTIAL_PLOT';
const DEFAULT_LIFECYCLE_STATUS = 'AVAILABLE';
const DEFAULT_BOOKING_STATE = 'NONE';
const DEFAULT_OWNERSHIP_TYPE = 'COMPANY';
const DEFAULT_AREA_UNIT = 'SQ_YARDS';
const DEFAULT_SHAPE_TYPE = 'POLYGON';
const DEFAULT_LEGACY_STATUS = 'Available';
const DEFAULT_CURRENCY = 'INR';

/** Map legacy Title-case status → Plot Module lifecycleStatus. */
const LEGACY_STATUS_TO_LIFECYCLE = Object.freeze({
  Available: 'AVAILABLE',
  Reserved: 'RESERVED',
  Booked: 'BOOKED',
  Sold: 'SOLD',
  Registered: 'REGISTERED',
  Blocked: 'BLOCKED',
});

/** Map lifecycleStatus → legacy Title-case status (best-effort; additive states collapse). */
const LIFECYCLE_TO_LEGACY_STATUS = Object.freeze({
  AVAILABLE: 'Available',
  HOLD: 'Available',
  RESERVED: 'Reserved',
  BOOKED: 'Booked',
  PARTIALLY_PAID: 'Booked',
  SOLD: 'Sold',
  REGISTERED: 'Registered',
  COMPLETED: 'Registered',
  BLOCKED: 'Blocked',
  CANCELLED_SALE: 'Available',
});

const LEGACY_STATUS_TO_BOOKING_STATE = Object.freeze({
  Available: 'NONE',
  Reserved: 'RESERVED',
  Booked: 'BOOKED',
  Sold: 'PAYMENT_COMPLETED',
  Registered: 'PAYMENT_COMPLETED',
  Blocked: 'NONE',
});

module.exports = {
  PROPERTY_TYPES,
  LIFECYCLE_STATUSES,
  BOOKING_STATES,
  OWNERSHIP_TYPES,
  AREA_UNITS,
  SHAPE_TYPES,
  LEGACY_PLOT_STATUSES,
  PRICE_HISTORY_REASONS,
  STATUS_TRANSITION_TYPES,
  LIFECYCLE_TRANSITIONS,
  LIFECYCLE_TIMELINE_EVENTS,
  RESTRICTED_FORWARD_LIFECYCLE,
  DEFAULT_PROPERTY_TYPE,
  DEFAULT_LIFECYCLE_STATUS,
  DEFAULT_BOOKING_STATE,
  DEFAULT_OWNERSHIP_TYPE,
  DEFAULT_AREA_UNIT,
  DEFAULT_SHAPE_TYPE,
  DEFAULT_LEGACY_STATUS,
  DEFAULT_CURRENCY,
  LEGACY_STATUS_TO_LIFECYCLE,
  LIFECYCLE_TO_LEGACY_STATUS,
  LEGACY_STATUS_TO_BOOKING_STATE,
};
