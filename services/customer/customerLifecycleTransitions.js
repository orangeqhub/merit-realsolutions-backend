'use strict';

/**
 * Customer Lifecycle Engine transition matrix (canonical VARCHAR statuses).
 */

const {
  CUSTOMER_LIFECYCLE_STATUSES,
  DEFAULT_CUSTOMER_LIFECYCLE_STATUS,
} = require('../../constants/customerModule');
const {
  invalidLifecycleStatus,
  invalidLifecycleTransition,
  overrideReasonRequired,
} = require('./customerLifecycleErrors');

/**
 * Happy-path + admin alternative transitions (Architecture §5.2).
 */
const CUSTOMER_LIFECYCLE_TRANSITIONS = Object.freeze({
  CREATED: Object.freeze(['PROFILE_PENDING', 'KYC_PENDING', 'ARCHIVED']),
  PROFILE_PENDING: Object.freeze(['KYC_PENDING', 'KYC_SUBMITTED', 'ARCHIVED', 'REJECTED']),
  KYC_PENDING: Object.freeze(['KYC_SUBMITTED', 'ARCHIVED', 'REJECTED']),
  KYC_SUBMITTED: Object.freeze(['UNDER_REVIEW', 'KYC_PENDING']),
  UNDER_REVIEW: Object.freeze(['VERIFIED', 'REJECTED', 'KYC_PENDING']),
  VERIFIED: Object.freeze(['ACTIVE', 'SUSPENDED', 'ARCHIVED']),
  ACTIVE: Object.freeze(['SUSPENDED', 'BLACKLISTED', 'ARCHIVED', 'MERGED']),
  SUSPENDED: Object.freeze(['ACTIVE', 'BLACKLISTED', 'ARCHIVED']),
  REJECTED: Object.freeze(['PROFILE_PENDING', 'ARCHIVED']),
  BLACKLISTED: Object.freeze(['ARCHIVED']),
  MERGED: Object.freeze([]),
  ARCHIVED: Object.freeze([]),
});

function normalizeLifecycleStatus(value) {
  if (value == null || value === '') return DEFAULT_CUSTOMER_LIFECYCLE_STATUS;
  const raw = String(value).trim().toUpperCase().replace(/[\s-]+/g, '_');
  if (CUSTOMER_LIFECYCLE_STATUSES.includes(raw)) return raw;
  return null;
}

function resolveCurrentLifecycleStatus(customer) {
  const plain = typeof customer?.get === 'function'
    ? customer.get({ plain: true })
    : (customer || {});
  return normalizeLifecycleStatus(plain.lifecycleStatus) || DEFAULT_CUSTOMER_LIFECYCLE_STATUS;
}

function getAllowedTransitions(fromStatus) {
  const from = normalizeLifecycleStatus(fromStatus);
  return [...(CUSTOMER_LIFECYCLE_TRANSITIONS[from] || [])];
}

function canTransition(fromStatus, toStatus, { forceOverride = false } = {}) {
  const to = normalizeLifecycleStatus(toStatus);
  if (!to || !CUSTOMER_LIFECYCLE_STATUSES.includes(to)) return false;
  const from = normalizeLifecycleStatus(fromStatus);
  if (from === to) return true;
  if (forceOverride) return true;
  return getAllowedTransitions(from).includes(to);
}

function assertTransition(fromStatus, toStatus, {
  forceOverride = false,
  reason = null,
} = {}) {
  const to = normalizeLifecycleStatus(toStatus);
  if (!to || !CUSTOMER_LIFECYCLE_STATUSES.includes(to)) {
    throw invalidLifecycleStatus(toStatus);
  }
  const from = normalizeLifecycleStatus(fromStatus) || DEFAULT_CUSTOMER_LIFECYCLE_STATUS;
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
    throw invalidLifecycleTransition(from, to, allowed);
  }
  return { from, to, noop: false, override: false };
}

module.exports = {
  CUSTOMER_LIFECYCLE_TRANSITIONS,
  normalizeLifecycleStatus,
  resolveCurrentLifecycleStatus,
  getAllowedTransitions,
  canTransition,
  assertTransition,
};
