'use strict';

/**
 * Customer relationship validators.
 */

const { Op } = require('sequelize');
const { CustomerRelationship } = require('../../models');
const {
  CUSTOMER_RELATIONSHIP_TYPES,
} = require('../../constants/customerModule');
const {
  normalizeRelationshipType,
} = require('../../utils/customerDomainHelpers');
const {
  InvalidRelationshipError,
  relationshipNotFound,
  crmValidationFailed,
} = require('./customerCrmErrors');
const {
  assertValidRelationshipType,
  assertNotSelfRelationship,
  toPlain,
} = require('./customerRelationshipPolicies');
const {
  loadCustomerOrThrow,
} = require('./customerLifecycleValidators');

function assertRelationshipPayload(payload = {}, { partial = false } = {}) {
  const errors = [];
  const result = {};

  if (!partial || payload.relationshipType !== undefined) {
    const type = normalizeRelationshipType(payload.relationshipType);
    if (!CUSTOMER_RELATIONSHIP_TYPES.includes(type)) {
      errors.push({
        field: 'relationshipType',
        message: `relationshipType must be one of: ${CUSTOMER_RELATIONSHIP_TYPES.join(', ')}`,
      });
    } else {
      result.relationshipType = assertValidRelationshipType(type);
    }
  }

  if (payload.relatedCustomerId !== undefined) {
    if (payload.relatedCustomerId == null || payload.relatedCustomerId === '') {
      result.relatedCustomerId = null;
    } else {
      const id = Number(payload.relatedCustomerId);
      if (!Number.isInteger(id) || id <= 0) {
        errors.push({ field: 'relatedCustomerId', message: 'relatedCustomerId must be a positive integer' });
      } else {
        result.relatedCustomerId = id;
      }
    }
  } else if (!partial) {
    result.relatedCustomerId = null;
  }

  if (!partial) {
    const hasRelated = result.relatedCustomerId != null;
    const hasSnapshot = Boolean(
      (payload.relatedDisplayName && String(payload.relatedDisplayName).trim())
      || (payload.relatedPhone && String(payload.relatedPhone).trim())
      || (payload.relatedEmail && String(payload.relatedEmail).trim())
    );
    if (!hasRelated && !hasSnapshot) {
      errors.push({
        field: 'relatedCustomerId',
        message: 'relatedCustomerId or related person snapshot (name/phone/email) is required',
      });
    }
  }

  if (payload.relatedDisplayName !== undefined) {
    result.relatedDisplayName = payload.relatedDisplayName == null
      ? null
      : String(payload.relatedDisplayName).trim() || null;
  } else if (!partial) {
    result.relatedDisplayName = payload.relatedDisplayName
      ? String(payload.relatedDisplayName).trim()
      : null;
  }

  if (payload.relatedPhone !== undefined) {
    result.relatedPhone = payload.relatedPhone == null
      ? null
      : String(payload.relatedPhone).trim() || null;
  } else if (!partial) {
    result.relatedPhone = payload.relatedPhone ? String(payload.relatedPhone).trim() : null;
  }

  if (payload.relatedEmail !== undefined) {
    result.relatedEmail = payload.relatedEmail == null
      ? null
      : String(payload.relatedEmail).trim() || null;
  } else if (!partial) {
    result.relatedEmail = payload.relatedEmail ? String(payload.relatedEmail).trim() : null;
  }

  if (payload.sharePercent !== undefined) {
    if (payload.sharePercent == null || payload.sharePercent === '') {
      result.sharePercent = null;
    } else {
      const n = Number(payload.sharePercent);
      if (!Number.isFinite(n) || n < 0 || n > 100) {
        errors.push({ field: 'sharePercent', message: 'sharePercent must be between 0 and 100' });
      } else {
        result.sharePercent = n;
      }
    }
  }

  if (payload.isPrimary !== undefined) {
    result.isPrimary = Boolean(payload.isPrimary);
  } else if (!partial) {
    result.isPrimary = false;
  }

  if (payload.effectiveFrom !== undefined) result.effectiveFrom = payload.effectiveFrom || null;
  if (payload.effectiveTo !== undefined) result.effectiveTo = payload.effectiveTo || null;
  if (payload.remarks !== undefined) {
    result.remarks = payload.remarks == null ? null : String(payload.remarks);
  }
  if (payload.metadata !== undefined) {
    result.metadata = payload.metadata && typeof payload.metadata === 'object'
      ? payload.metadata
      : {};
  }

  if (errors.length) {
    throw new InvalidRelationshipError('Invalid relationship payload.', null, errors);
  }

  return result;
}

async function loadRelationshipOrThrow(relationshipId, transaction, { paranoid = false } = {}) {
  const row = await CustomerRelationship.findByPk(Number(relationshipId), {
    transaction,
    paranoid,
  });
  if (!row) throw relationshipNotFound(relationshipId);
  return row;
}

async function loadActiveRelationships(customerId, transaction, { relationshipType = null } = {}) {
  const where = { customerId };
  if (relationshipType) where.relationshipType = relationshipType;
  return CustomerRelationship.findAll({
    where,
    transaction,
  });
}

async function assertRelatedCustomerExists(relatedCustomerId, transaction) {
  if (relatedCustomerId == null) return null;
  return loadCustomerOrThrow(relatedCustomerId, transaction);
}

function assertCustomerReferenceRequired(customerId) {
  if (customerId == null || customerId === '') {
    throw crmValidationFailed([
      { field: 'customerId', message: 'customerId is required' },
    ]);
  }
  return customerId;
}

module.exports = {
  assertRelationshipPayload,
  loadRelationshipOrThrow,
  loadActiveRelationships,
  assertRelatedCustomerExists,
  assertCustomerReferenceRequired,
  assertNotSelfRelationship,
  loadCustomerOrThrow,
  normalizeRelationshipType,
  toPlain,
  Op,
};
