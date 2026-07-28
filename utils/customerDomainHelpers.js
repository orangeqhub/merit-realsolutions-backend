'use strict';

/**
 * Customer Module domain helpers (normalize / defaults / read-only).
 * No lifecycle engine, merge engine, persistence workflows, or APIs.
 */

const {
  CUSTOMER_TYPES,
  CUSTOMER_ROLE_TYPES,
  CUSTOMER_ENTITY_TYPES,
  CUSTOMER_LIFECYCLE_STATUSES,
  TERMINAL_CUSTOMER_LIFECYCLE_STATUSES,
  ACTIVE_CUSTOMER_LIFECYCLE_STATUSES,
  CUSTOMER_ADDRESS_TYPES,
  CUSTOMER_DOCUMENT_CATEGORIES,
  CUSTOMER_DOCUMENT_APPROVAL_STATUSES,
  CUSTOMER_DOCUMENT_VISIBILITY,
  CUSTOMER_KYC_ID_TYPES,
  CUSTOMER_KYC_VERIFICATION_STATUSES,
  CUSTOMER_RELATIONSHIP_TYPES,
  CUSTOMER_PRIORITY_LEVELS,
  CUSTOMER_COMMUNICATION_METHODS,
  CUSTOMER_NOTE_VISIBILITY,
  CUSTOMER_NOTE_TYPES,
  DEFAULT_CUSTOMER_TYPE,
  DEFAULT_CUSTOMER_ENTITY_TYPE,
  DEFAULT_CUSTOMER_LIFECYCLE_STATUS,
  DEFAULT_CUSTOMER_PRIORITY,
  DEFAULT_ADDRESS_TYPE,
  DEFAULT_DOCUMENT_CATEGORY,
  DEFAULT_DOCUMENT_APPROVAL_STATUS,
  DEFAULT_DOCUMENT_VISIBILITY,
  DEFAULT_KYC_VERIFICATION_STATUS,
  DEFAULT_COMMUNICATION_METHOD,
  DEFAULT_NOTE_VISIBILITY,
  DEFAULT_NOTE_TYPE,
  DEFAULT_COUNTRY,
} = require('../constants/customerModule');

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
  const raw = String(value).trim();
  if (allowed.includes(raw)) return raw;
  const upper = raw.toUpperCase().replace(/[\s-]+/g, '_');
  const match = allowed.find((item) => String(item).toUpperCase() === upper);
  return match || fallback;
}

function normalizeLifecycleStatus(value) {
  return normalizeEnum(value, CUSTOMER_LIFECYCLE_STATUSES, DEFAULT_CUSTOMER_LIFECYCLE_STATUS);
}

function isTerminalLifecycleStatus(value) {
  return TERMINAL_CUSTOMER_LIFECYCLE_STATUSES.includes(normalizeLifecycleStatus(value));
}

function isActiveLifecycleStatus(value) {
  return ACTIVE_CUSTOMER_LIFECYCLE_STATUSES.includes(normalizeLifecycleStatus(value));
}

function normalizeCustomerType(value) {
  return normalizeEnum(value, CUSTOMER_TYPES, DEFAULT_CUSTOMER_TYPE);
}

function normalizeEntityType(value) {
  return normalizeEnum(value, CUSTOMER_ENTITY_TYPES, DEFAULT_CUSTOMER_ENTITY_TYPE);
}

function normalizeRole(value) {
  return normalizeEnum(value, CUSTOMER_ROLE_TYPES, DEFAULT_CUSTOMER_TYPE);
}

function normalizeRoles(values) {
  const list = Array.isArray(values) ? values : (values == null || values === '' ? [] : [values]);
  const normalized = [];
  const seen = new Set();
  for (const item of list) {
    const role = normalizeRole(item);
    if (seen.has(role)) continue;
    seen.add(role);
    normalized.push(role);
  }
  return normalized;
}

function normalizeAddressType(value) {
  return normalizeEnum(value, CUSTOMER_ADDRESS_TYPES, DEFAULT_ADDRESS_TYPE);
}

function normalizeDocumentCategory(value) {
  return normalizeEnum(value, CUSTOMER_DOCUMENT_CATEGORIES, DEFAULT_DOCUMENT_CATEGORY);
}

function normalizeDocumentApprovalStatus(value) {
  return normalizeEnum(value, CUSTOMER_DOCUMENT_APPROVAL_STATUSES, DEFAULT_DOCUMENT_APPROVAL_STATUS);
}

function normalizeDocumentVisibility(value) {
  return normalizeEnum(value, CUSTOMER_DOCUMENT_VISIBILITY, DEFAULT_DOCUMENT_VISIBILITY);
}

function normalizeKycIdType(value) {
  return normalizeEnum(value, CUSTOMER_KYC_ID_TYPES, 'OTHER');
}

function normalizeKycVerificationStatus(value) {
  return normalizeEnum(value, CUSTOMER_KYC_VERIFICATION_STATUSES, DEFAULT_KYC_VERIFICATION_STATUS);
}

function normalizeRelationshipType(value) {
  return normalizeEnum(value, CUSTOMER_RELATIONSHIP_TYPES, 'EMERGENCY_CONTACT');
}

function normalizePriority(value) {
  return normalizeEnum(value, CUSTOMER_PRIORITY_LEVELS, DEFAULT_CUSTOMER_PRIORITY);
}

function normalizeCommunicationMethod(value) {
  return normalizeEnum(value, CUSTOMER_COMMUNICATION_METHODS, DEFAULT_COMMUNICATION_METHOD);
}

function normalizeNoteVisibility(value) {
  return normalizeEnum(value, CUSTOMER_NOTE_VISIBILITY, DEFAULT_NOTE_VISIBILITY);
}

function normalizeNoteType(value) {
  return normalizeEnum(value, CUSTOMER_NOTE_TYPES, DEFAULT_NOTE_TYPE);
}

/**
 * Build display name from person/org fields (read-only helper).
 */
function generateDisplayName({
  displayName,
  firstName,
  middleName,
  lastName,
  organizationName,
  entityType,
} = {}) {
  if (displayName != null && String(displayName).trim()) {
    return String(displayName).trim();
  }
  const entity = normalizeEntityType(entityType);
  if (entity === 'ORGANIZATION' && organizationName) {
    return String(organizationName).trim();
  }
  const parts = [firstName, middleName, lastName]
    .map((p) => (p == null ? '' : String(p).trim()))
    .filter(Boolean);
  if (parts.length) return parts.join(' ');
  if (organizationName) return String(organizationName).trim();
  return 'Unknown Customer';
}

/**
 * Format business references.
 * customerRef  → CUS-REF-000123 (or passthrough when already prefixed)
 * customerNumber → CUS-000123
 */
function formatCustomerRef(value, { pad = 6, prefix = 'CUS-REF-' } = {}) {
  if (value == null || value === '') return null;
  const raw = String(value).trim();
  if (/^CUS[-_]/i.test(raw)) return raw.toUpperCase();
  const digits = raw.replace(/\D/g, '');
  if (digits) return `${prefix}${digits.padStart(pad, '0')}`;
  return raw.toUpperCase();
}

function formatCustomerNumber(value, { pad = 6, prefix = 'CUS-' } = {}) {
  if (value == null || value === '') return null;
  const raw = String(value).trim();
  if (/^CUS-\d+$/i.test(raw)) return raw.toUpperCase();
  const digits = raw.replace(/\D/g, '');
  if (digits) return `${prefix}${digits.padStart(pad, '0')}`;
  return raw.toUpperCase();
}

function calculateAge(dateOfBirth, asOf = new Date()) {
  if (!dateOfBirth) return null;
  const dob = dateOfBirth instanceof Date ? dateOfBirth : new Date(dateOfBirth);
  if (Number.isNaN(dob.getTime())) return null;
  const ref = asOf instanceof Date ? asOf : new Date(asOf);
  if (Number.isNaN(ref.getTime())) return null;
  let age = ref.getFullYear() - dob.getFullYear();
  const m = ref.getMonth() - dob.getMonth();
  if (m < 0 || (m === 0 && ref.getDate() < dob.getDate())) age -= 1;
  return age >= 0 ? age : null;
}

function resolvePrimaryContact(customer) {
  const plain = toPlain(customer) || {};
  return {
    phone: plain.primaryPhone || plain.secondaryPhone || null,
    email: plain.primaryEmail || plain.secondaryEmail || null,
    secondaryPhone: plain.secondaryPhone || null,
    secondaryEmail: plain.secondaryEmail || null,
  };
}

function resolvePreferredLanguage(customerOrPrefs) {
  const plain = toPlain(customerOrPrefs) || {};
  if (plain.preferredLanguage) return String(plain.preferredLanguage).trim();
  if (plain.communicationPreferences && plain.communicationPreferences.preferredLanguage) {
    return String(plain.communicationPreferences.preferredLanguage).trim();
  }
  if (plain.preferences && plain.preferences.preferredLanguage) {
    return String(plain.preferences.preferredLanguage).trim();
  }
  const meta = isPlainObject(plain.metadata) ? plain.metadata : {};
  if (meta.preferredLanguage) return String(meta.preferredLanguage).trim();
  return null;
}

function summarizeKyc(kycRows = []) {
  const rows = (Array.isArray(kycRows) ? kycRows : []).map(toPlain).filter(Boolean);
  const byStatus = {};
  const byType = {};
  let verifiedCount = 0;
  let rejectedCount = 0;
  let pendingCount = 0;

  for (const row of rows) {
    const status = normalizeKycVerificationStatus(row.verificationStatus);
    const idType = normalizeKycIdType(row.idType);
    byStatus[status] = (byStatus[status] || 0) + 1;
    byType[idType] = (byType[idType] || 0) + 1;
    if (status === 'VERIFIED') verifiedCount += 1;
    else if (status === 'REJECTED') rejectedCount += 1;
    else pendingCount += 1;
  }

  return {
    count: rows.length,
    verifiedCount,
    rejectedCount,
    pendingCount,
    byStatus,
    byType,
    isFullyVerified: rows.length > 0 && verifiedCount === rows.length,
  };
}

function summarizeDocuments(documents = []) {
  const rows = (Array.isArray(documents) ? documents : []).map(toPlain).filter(Boolean);
  const byCategory = {};
  const byApproval = {};
  let approvedCount = 0;
  let pendingCount = 0;
  let rejectedCount = 0;

  for (const row of rows) {
    if (row.deletedAt) continue;
    const category = normalizeDocumentCategory(row.documentCategory || row.category);
    const approval = normalizeDocumentApprovalStatus(row.approvalStatus);
    byCategory[category] = (byCategory[category] || 0) + 1;
    byApproval[approval] = (byApproval[approval] || 0) + 1;
    if (approval === 'APPROVED') approvedCount += 1;
    else if (approval === 'REJECTED') rejectedCount += 1;
    else pendingCount += 1;
  }

  return {
    count: Object.values(byCategory).reduce((a, b) => a + b, 0),
    approvedCount,
    pendingCount,
    rejectedCount,
    byCategory,
    byApproval,
  };
}

/** Soft-delete filter for non-paranoid queries / raw where clauses. */
function softDeleteFilter({ includeDeleted = false } = {}) {
  if (includeDeleted) return {};
  return { deletedAt: null };
}

function notDeletedWhere(extra = {}) {
  return { ...extra, deletedAt: null };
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

/** Optimistic locking preparation — does not persist. */
function nextVersion(current) {
  const n = Number(current);
  if (!Number.isFinite(n) || n < 1) return 2;
  return Math.floor(n) + 1;
}

function assertOptimisticVersion(row, expectedVersion) {
  const plain = toPlain(row) || {};
  const current = Number(plain.version);
  const expected = Number(expectedVersion);
  if (!Number.isFinite(expected)) {
    return { ok: false, reason: 'expected_version_invalid', current: current || null };
  }
  if (!Number.isFinite(current)) {
    return { ok: false, reason: 'row_version_invalid', current: null };
  }
  if (current !== expected) {
    return { ok: false, reason: 'version_conflict', current, expected };
  }
  return { ok: true, current, expected };
}

function defaultCustomerFields(overrides = {}) {
  const firstName = overrides.firstName;
  const middleName = overrides.middleName;
  const lastName = overrides.lastName;
  const organizationName = overrides.organizationName;
  const entityType = normalizeEntityType(overrides.entityType);
  const displayName = overrides.displayName
    || generateDisplayName({
      firstName,
      middleName,
      lastName,
      organizationName,
      entityType,
    });

  return {
    customerType: normalizeCustomerType(overrides.customerType),
    entityType,
    lifecycleStatus: normalizeLifecycleStatus(overrides.lifecycleStatus),
    priority: normalizePriority(overrides.priority),
    displayName,
    firstName: firstName || null,
    middleName: middleName || null,
    lastName: lastName || null,
    organizationName: organizationName || null,
    version: 1,
    metadata: {},
    attributes: {},
    ...overrides,
    displayName: overrides.displayName || displayName,
    customerType: normalizeCustomerType(overrides.customerType),
    entityType,
    lifecycleStatus: normalizeLifecycleStatus(overrides.lifecycleStatus),
    priority: normalizePriority(overrides.priority),
  };
}

function defaultAddressFields(overrides = {}) {
  return {
    addressType: normalizeAddressType(overrides.addressType),
    country: overrides.country || DEFAULT_COUNTRY,
    isPrimary: Boolean(overrides.isPrimary),
    version: 1,
    metadata: {},
    attributes: {},
    ...overrides,
    addressType: normalizeAddressType(overrides.addressType),
  };
}

module.exports = {
  toPlain,
  normalizeLifecycleStatus,
  isTerminalLifecycleStatus,
  isActiveLifecycleStatus,
  normalizeCustomerType,
  normalizeEntityType,
  normalizeRole,
  normalizeRoles,
  normalizeAddressType,
  normalizeDocumentCategory,
  normalizeDocumentApprovalStatus,
  normalizeDocumentVisibility,
  normalizeKycIdType,
  normalizeKycVerificationStatus,
  normalizeRelationshipType,
  normalizePriority,
  normalizeCommunicationMethod,
  normalizeNoteVisibility,
  normalizeNoteType,
  generateDisplayName,
  formatCustomerRef,
  formatCustomerNumber,
  calculateAge,
  resolvePrimaryContact,
  resolvePreferredLanguage,
  summarizeKyc,
  summarizeDocuments,
  softDeleteFilter,
  notDeletedWhere,
  mergeMetadata,
  readMetadata,
  nextVersion,
  assertOptimisticVersion,
  defaultCustomerFields,
  defaultAddressFields,
};
