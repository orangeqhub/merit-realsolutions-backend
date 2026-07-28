'use strict';

/**
 * Layout module typed values (VARCHAR-backed; not PostgreSQL ENUMs).
 * Application-layer validation should use these sets.
 */

const LAYOUT_TYPES = Object.freeze([
  'MASTER_PLAN',
  'PHASE',
  'BLOCK',
  'SECTOR',
  'EXPANSION',
  'CONCEPT',
  'CUSTOM',
]);

const ENGINE_MODES = Object.freeze([
  'LEAFLET',
  'SVG',
  'GOOGLE_MAP',
  'HYBRID',
]);

const LIFECYCLE_STATUSES = Object.freeze([
  'DRAFT',
  'PUBLISHED',
  'ACTIVE',
  'ARCHIVED',
]);

/** Website-visible lifecycle statuses (derived visibility only). */
const WEBSITE_VISIBLE_LIFECYCLE = Object.freeze(['PUBLISHED', 'ACTIVE']);

const CREATED_FROM = Object.freeze([
  'MANUAL',
  'CLONE',
  'GENERATOR',
  'EXCEL',
  'IMPORT',
]);

const BACKGROUND_TYPES = Object.freeze([
  'NONE',
  'IMAGE',
  'SVG',
  'PDF',
  'CAD',
]);

const DEFAULT_ENGINE_MODE = 'LEAFLET';
const DEFAULT_LAYOUT_TYPE = 'CUSTOM';
const DEFAULT_LIFECYCLE_STATUS = 'DRAFT';
const DEFAULT_CREATED_FROM = 'MANUAL';
const DEFAULT_BACKGROUND_TYPE = 'NONE';
const DEFAULT_COORDINATE_SYSTEM = 'WGS84';

/** Plot statuses that auto-lock a layout (destructive ops blocked). */
const LOCK_TRIGGER_PLOT_STATUSES = Object.freeze([
  'Reserved',
  'Booked',
  'Sold',
  'Registered',
]);

const LOCK_REASONS = Object.freeze({
  AUTO_SALES_STATE: 'AUTO_SALES_STATE',
  MANUAL_ADMIN: 'MANUAL_ADMIN',
  MANUAL_OVERRIDE_UNLOCK: 'MANUAL_OVERRIDE_UNLOCK',
});

function isWebsiteVisibleLifecycle(status) {
  return WEBSITE_VISIBLE_LIFECYCLE.includes(String(status || '').toUpperCase());
}

module.exports = {
  LAYOUT_TYPES,
  ENGINE_MODES,
  LIFECYCLE_STATUSES,
  WEBSITE_VISIBLE_LIFECYCLE,
  CREATED_FROM,
  BACKGROUND_TYPES,
  DEFAULT_ENGINE_MODE,
  DEFAULT_LAYOUT_TYPE,
  DEFAULT_LIFECYCLE_STATUS,
  DEFAULT_CREATED_FROM,
  DEFAULT_BACKGROUND_TYPE,
  DEFAULT_COORDINATE_SYSTEM,
  LOCK_TRIGGER_PLOT_STATUSES,
  LOCK_REASONS,
  isWebsiteVisibleLifecycle,
};
