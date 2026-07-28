'use strict';

/**
 * Customer relationship policies (uniqueness, removal, assignment rules).
 * No persistence workflows / timeline writes.
 */

const {
  CUSTOMER_RELATIONSHIP_TYPES,
} = require('../../constants/customerModule');
const {
  resolveCurrentLifecycleStatus,
} = require('./customerLifecycleTransitions');
const {
  DuplicateRelationshipError,
  InvalidRelationshipError,
  relationshipRemovalNotAllowed,
  selfRelationship,
  crmUpdateNotAllowed,
} = require('./customerCrmErrors');

/**
 * Types that allow only one active relationship per customer by default.
 * Override with allowMultiple: true on add/update.
 */
const UNIQUE_RELATIONSHIP_TYPES = Object.freeze([
  'NOMINEE',
  'LEGAL_GUARDIAN',
  'EMERGENCY_CONTACT',
  'SPOUSE',
  'AUTHORIZED_SIGNATORY',
]);

function toPlain(row) {
  if (!row) return null;
  return typeof row.get === 'function' ? row.get({ plain: true }) : row;
}

function isUniqueRelationshipType(relationshipType, { allowMultiple = false } = {}) {
  if (allowMultiple) return false;
  return UNIQUE_RELATIONSHIP_TYPES.includes(relationshipType);
}

function assertRelationshipCustomerWritable(customer) {
  const plain = toPlain(customer) || {};
  const status = resolveCurrentLifecycleStatus(plain);
  const number = plain.customerNumber || plain.id;
  if (status === 'MERGED') {
    throw crmUpdateNotAllowed('customer is MERGED', { customerNumber: number, status });
  }
  if (status === 'BLACKLISTED') {
    throw crmUpdateNotAllowed('customer is BLACKLISTED', { customerNumber: number, status });
  }
  if (status === 'ARCHIVED') {
    throw crmUpdateNotAllowed('customer is ARCHIVED', { customerNumber: number, status });
  }
  return status;
}

function assertNotSelfRelationship(customerId, relatedCustomerId) {
  if (relatedCustomerId == null) return;
  if (Number(customerId) === Number(relatedCustomerId)) {
    throw selfRelationship();
  }
}

function assertRelationshipUniqueness({
  customerId,
  relationshipType,
  existingActive = [],
  excludeId = null,
  allowMultiple = false,
}) {
  if (!isUniqueRelationshipType(relationshipType, { allowMultiple })) {
    return { ok: true, unique: false };
  }

  const conflicts = (Array.isArray(existingActive) ? existingActive : [])
    .map(toPlain)
    .filter((row) => row
      && !row.deletedAt
      && row.relationshipType === relationshipType
      && (excludeId == null || Number(row.id) !== Number(excludeId)));

  if (conflicts.length) {
    throw new DuplicateRelationshipError(relationshipType, customerId, {
      existingRelationshipId: conflicts[0].id,
    });
  }
  return { ok: true, unique: true };
}

function assertRelationshipRemovalPolicy(customer, relationship, {
  force = false,
  reason = null,
} = {}) {
  assertRelationshipCustomerWritable(customer);
  const plain = toPlain(relationship) || {};
  if (plain.deletedAt) {
    throw relationshipRemovalNotAllowed('relationship already removed', {
      relationshipId: plain.id,
    });
  }
  if (plain.isPrimary && !force) {
    const text = reason == null ? '' : String(reason).trim();
    if (!text) {
      throw relationshipRemovalNotAllowed(
        'removing a primary relationship requires reason or force=true',
        { relationshipId: plain.id, relationshipType: plain.relationshipType }
      );
    }
  }
  return { ok: true };
}

function assertValidRelationshipType(relationshipType) {
  if (!CUSTOMER_RELATIONSHIP_TYPES.includes(relationshipType)) {
    throw new InvalidRelationshipError(
      `Invalid relationship type: ${relationshipType}`,
      { relationshipType, allowed: CUSTOMER_RELATIONSHIP_TYPES }
    );
  }
  return relationshipType;
}

function assertAssignmentType(expectedType, relationshipType) {
  const expected = String(expectedType).toUpperCase();
  const actual = String(relationshipType).toUpperCase();
  if (expected !== actual) {
    throw new InvalidRelationshipError(
      `Expected relationship type ${expected}, got ${actual}`,
      { expected, actual }
    );
  }
  return actual;
}

module.exports = {
  UNIQUE_RELATIONSHIP_TYPES,
  toPlain,
  isUniqueRelationshipType,
  assertRelationshipCustomerWritable,
  assertNotSelfRelationship,
  assertRelationshipUniqueness,
  assertRelationshipRemovalPolicy,
  assertValidRelationshipType,
  assertAssignmentType,
};
