'use strict';

/**
 * Customer Lifecycle policies (activation, suspension, blacklist, merge, archive, rejection).
 * No persistence workflows.
 */

const {
  CUSTOMER_ENTITY_TYPES,
  CUSTOMER_TYPES,
  CUSTOMER_KYC_VERIFICATION_STATUSES,
} = require('../../constants/customerModule');
const {
  resolveCurrentLifecycleStatus,
} = require('./customerLifecycleTransitions');
const {
  alreadyActive,
  alreadyMerged,
  blacklisted,
  archived,
  reasonRequired,
  mergeNotEligible,
  archiveNotEligible,
  activationNotEligible,
  suspensionNotEligible,
  rejectionNotEligible,
  blacklistNotEligible,
  kycPrerequisitesFailed,
} = require('./customerLifecycleErrors');

function toPlain(row) {
  if (!row) return null;
  return typeof row.get === 'function' ? row.get({ plain: true }) : row;
}

function trimReason(reason) {
  if (reason == null) return null;
  const text = String(reason).trim();
  return text || null;
}

function assertReasonFor(action, reason) {
  const text = trimReason(reason);
  if (!text) throw reasonRequired(action);
  return text;
}

function assertNotTerminalBlocked(customer, { allowArchived = false } = {}) {
  const plain = toPlain(customer) || {};
  const status = resolveCurrentLifecycleStatus(plain);
  const number = plain.customerNumber || plain.id;

  if (status === 'MERGED') throw alreadyMerged(number);
  if (status === 'BLACKLISTED') throw blacklisted(number);
  if (status === 'ARCHIVED' && !allowArchived) throw archived(number);
  return status;
}

/**
 * Activation: VERIFIED → ACTIVE (or noop if already ACTIVE).
 */
function assertActivationPolicy(customer, { reason = null, forceOverride = false } = {}) {
  const plain = toPlain(customer) || {};
  const status = resolveCurrentLifecycleStatus(plain);
  const number = plain.customerNumber || plain.id;

  if (status === 'ACTIVE') throw alreadyActive(number);
  if (status === 'MERGED') throw alreadyMerged(number);
  if (status === 'BLACKLISTED') throw blacklisted(number);
  if (status === 'ARCHIVED' && !forceOverride) throw archived(number);

  if (status !== 'VERIFIED' && status !== 'SUSPENDED' && !forceOverride) {
    throw activationNotEligible(
      `activation requires VERIFIED or SUSPENDED (got ${status})`,
      { customerNumber: number, status }
    );
  }

  if (forceOverride) {
    assertReasonFor('forced activation', reason);
  }

  return { ok: true, status, customerNumber: number };
}

function assertSuspensionPolicy(customer, { reason = null } = {}) {
  const plain = toPlain(customer) || {};
  const status = assertNotTerminalBlocked(customer);
  const number = plain.customerNumber || plain.id;

  if (status !== 'ACTIVE' && status !== 'VERIFIED') {
    throw suspensionNotEligible(
      `suspension requires ACTIVE or VERIFIED (got ${status})`,
      { customerNumber: number, status }
    );
  }

  const text = assertReasonFor('suspension', reason);
  return { ok: true, status, reason: text, customerNumber: number };
}

function assertBlacklistPolicy(customer, { reason = null } = {}) {
  const plain = toPlain(customer) || {};
  const status = resolveCurrentLifecycleStatus(plain);
  const number = plain.customerNumber || plain.id;

  if (status === 'MERGED') throw alreadyMerged(number);
  if (status === 'BLACKLISTED') throw blacklisted(number);
  if (status === 'ARCHIVED') throw archived(number);

  if (status !== 'ACTIVE' && status !== 'SUSPENDED') {
    throw blacklistNotEligible(
      `blacklist requires ACTIVE or SUSPENDED (got ${status})`,
      { customerNumber: number, status }
    );
  }

  const text = assertReasonFor('blacklisting', reason);
  return { ok: true, status, reason: text, customerNumber: number };
}

function assertRejectionPolicy(customer, { reason = null } = {}) {
  const plain = toPlain(customer) || {};
  const status = assertNotTerminalBlocked(customer);
  const number = plain.customerNumber || plain.id;

  const rejectable = ['PROFILE_PENDING', 'KYC_PENDING', 'KYC_SUBMITTED', 'UNDER_REVIEW'];
  if (!rejectable.includes(status)) {
    throw rejectionNotEligible(
      `rejection not allowed from ${status}`,
      { customerNumber: number, status, allowedFrom: rejectable }
    );
  }

  const text = assertReasonFor('rejection', reason);
  return { ok: true, status, reason: text, customerNumber: number };
}

function assertArchivePolicy(customer, { reason = null, forceOverride = false } = {}) {
  const plain = toPlain(customer) || {};
  const status = resolveCurrentLifecycleStatus(plain);
  const number = plain.customerNumber || plain.id;

  if (status === 'MERGED') throw alreadyMerged(number);
  if (status === 'ARCHIVED') throw archived(number);

  const text = assertReasonFor('archive', reason);

  // BLACKLISTED may archive; MERGED cannot
  if (status === 'CREATED' || forceOverride || [
    'PROFILE_PENDING',
    'KYC_PENDING',
    'VERIFIED',
    'ACTIVE',
    'SUSPENDED',
    'REJECTED',
    'BLACKLISTED',
  ].includes(status)) {
    return { ok: true, status, reason: text, customerNumber: number };
  }

  throw archiveNotEligible(`cannot archive from ${status}`, {
    customerNumber: number,
    status,
  });
}

/**
 * Merge: primary remains operable; merged must be ACTIVE (or force).
 */
function assertMergePolicy(primaryCustomer, mergedCustomer, {
  reason = null,
  forceOverride = false,
} = {}) {
  const primary = toPlain(primaryCustomer) || {};
  const merged = toPlain(mergedCustomer) || {};
  const primaryStatus = resolveCurrentLifecycleStatus(primary);
  const mergedStatus = resolveCurrentLifecycleStatus(merged);

  if (!primary.id || !merged.id) {
    throw mergeNotEligible('both primary and merged customers are required');
  }
  if (Number(primary.id) === Number(merged.id)) {
    throw mergeNotEligible('cannot merge a customer into itself', {
      customerId: primary.id,
    });
  }

  if (primaryStatus === 'MERGED') {
    throw alreadyMerged(primary.customerNumber || primary.id);
  }
  if (primaryStatus === 'BLACKLISTED') {
    throw blacklisted(primary.customerNumber || primary.id);
  }
  if (primaryStatus === 'ARCHIVED') {
    throw archived(primary.customerNumber || primary.id);
  }
  if (mergedStatus === 'MERGED') {
    throw alreadyMerged(merged.customerNumber || merged.id);
  }
  if (mergedStatus === 'BLACKLISTED') {
    throw blacklisted(merged.customerNumber || merged.id);
  }
  if (mergedStatus === 'ARCHIVED') {
    throw archived(merged.customerNumber || merged.id);
  }

  if (primaryStatus !== 'ACTIVE' && !forceOverride) {
    throw mergeNotEligible('primary customer must be ACTIVE', {
      primaryStatus,
      primaryCustomerNumber: primary.customerNumber,
    });
  }

  if (mergedStatus !== 'ACTIVE' && !forceOverride) {
    throw mergeNotEligible('merged customer must be ACTIVE', {
      mergedStatus,
      mergedCustomerNumber: merged.customerNumber,
    });
  }

  const text = assertReasonFor('merge', reason);
  return {
    ok: true,
    reason: text,
    primaryStatus,
    mergedStatus,
    primaryCustomerNumber: primary.customerNumber,
    mergedCustomerNumber: merged.customerNumber,
  };
}

/**
 * KYC gate for advancing into submitted / review / verified.
 * requiredStatuses: minimum acceptable verification statuses on any proof.
 */
function evaluateKycPrerequisites(customer, kycRows = [], {
  requiredStatuses = ['SUBMITTED', 'UNDER_REVIEW', 'VERIFIED'],
  requireVerified = false,
} = {}) {
  const plain = toPlain(customer) || {};
  const entityType = plain.entityType || 'INDIVIDUAL';
  const rows = (Array.isArray(kycRows) ? kycRows : [])
    .map(toPlain)
    .filter((row) => row && !row.deletedAt);

  if (requireVerified) {
    const verified = rows.filter((row) => row.verificationStatus === 'VERIFIED');
    if (!verified.length) {
      return {
        ok: false,
        message: 'At least one VERIFIED KYC record is required',
        entityType,
        count: rows.length,
      };
    }
    return { ok: true, entityType, count: rows.length, verifiedCount: verified.length };
  }

  const acceptable = rows.filter((row) => requiredStatuses.includes(row.verificationStatus));
  if (!acceptable.length) {
    return {
      ok: false,
      message: `At least one KYC record in [${requiredStatuses.join(', ')}] is required`,
      entityType,
      count: rows.length,
    };
  }

  return { ok: true, entityType, count: rows.length, acceptableCount: acceptable.length };
}

function assertKycPolicy(customer, kycRows, options = {}) {
  const result = evaluateKycPrerequisites(customer, kycRows, options);
  if (!result.ok) {
    throw kycPrerequisitesFailed(result.message, result);
  }
  return result;
}

function isValidEntityType(value) {
  return CUSTOMER_ENTITY_TYPES.includes(String(value || '').toUpperCase());
}

function isValidCustomerType(value) {
  return CUSTOMER_TYPES.includes(String(value || '').toUpperCase());
}

function isVerifiedKycStatus(value) {
  return value === 'VERIFIED' || CUSTOMER_KYC_VERIFICATION_STATUSES.includes(value);
}

module.exports = {
  toPlain,
  trimReason,
  assertReasonFor,
  assertNotTerminalBlocked,
  assertActivationPolicy,
  assertSuspensionPolicy,
  assertBlacklistPolicy,
  assertRejectionPolicy,
  assertArchivePolicy,
  assertMergePolicy,
  evaluateKycPrerequisites,
  assertKycPolicy,
  isValidEntityType,
  isValidCustomerType,
  isVerifiedKycStatus,
};
