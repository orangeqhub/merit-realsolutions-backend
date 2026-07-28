'use strict';

/**
 * Customer Relationship Engine — profile relationship graph.
 *
 * Does NOT write CustomerTimeline / CustomerStatusHistory (M5).
 * Does NOT own booking parties (Booking Module).
 */

const {
  sequelize,
  CustomerRelationship,
} = require('../../models');
const { mergeMetadata } = require('../../utils/customerDomainHelpers');
const {
  CustomerCrmError,
  DuplicateRelationshipError,
  InvalidRelationshipError,
} = require('./customerCrmErrors');
const {
  UNIQUE_RELATIONSHIP_TYPES,
  assertRelationshipCustomerWritable,
  assertNotSelfRelationship,
  assertRelationshipUniqueness,
  assertRelationshipRemovalPolicy,
  assertAssignmentType,
  toPlain,
} = require('./customerRelationshipPolicies');
const {
  assertRelationshipPayload,
  loadRelationshipOrThrow,
  loadActiveRelationships,
  assertRelatedCustomerExists,
  assertCustomerReferenceRequired,
  loadCustomerOrThrow,
} = require('./customerRelationshipValidators');

const CALLER = 'customer.customerRelationshipEngine';

async function runInTransaction(externalTx, work) {
  if (externalTx) return work(externalTx);
  return sequelize.transaction(async (transaction) => work(transaction));
}

async function bumpCustomerVersion(customer, actorUserId, transaction, metaPatch = {}) {
  const plain = toPlain(customer);
  const nextVersion = Number(plain.version || 1) + 1;
  await customer.update({
    version: nextVersion,
    updatedBy: actorUserId,
    metadata: mergeMetadata(plain.metadata, {
      lastRelationshipAction: {
        at: new Date().toISOString(),
        source: CALLER,
        ...metaPatch,
      },
    }),
  }, { transaction });
  await customer.reload({ transaction });
  return customer;
}

function buildResult({ customer, relationship, action, metadata = {} }) {
  return {
    action,
    customer: toPlain(customer),
    relationship: toPlain(relationship),
    version: Number(toPlain(customer).version || 1),
    metadata: { source: CALLER, ...metadata },
  };
}

class CustomerRelationshipEngine {
  get uniqueTypes() {
    return UNIQUE_RELATIONSHIP_TYPES;
  }

  async addRelationship(customerIdOrNumber, payload = {}, {
    actorUserId = null,
    allowMultiple = false,
    transaction: externalTx = null,
  } = {}) {
    assertCustomerReferenceRequired(customerIdOrNumber);
    const data = assertRelationshipPayload(payload);

    return runInTransaction(externalTx, async (transaction) => {
      const customer = await loadCustomerOrThrow(customerIdOrNumber, transaction);
      assertRelationshipCustomerWritable(customer);
      assertNotSelfRelationship(customer.id, data.relatedCustomerId);

      if (data.relatedCustomerId) {
        await assertRelatedCustomerExists(data.relatedCustomerId, transaction);
      }

      const existing = await loadActiveRelationships(customer.id, transaction, {
        relationshipType: data.relationshipType,
      });
      assertRelationshipUniqueness({
        customerId: customer.id,
        relationshipType: data.relationshipType,
        existingActive: existing,
        allowMultiple,
      });

      const relationship = await CustomerRelationship.create({
        customerId: customer.id,
        relatedCustomerId: data.relatedCustomerId,
        relationshipType: data.relationshipType,
        relatedDisplayName: data.relatedDisplayName,
        relatedPhone: data.relatedPhone,
        relatedEmail: data.relatedEmail,
        sharePercent: data.sharePercent ?? null,
        isPrimary: Boolean(data.isPrimary),
        effectiveFrom: data.effectiveFrom ?? null,
        effectiveTo: data.effectiveTo ?? null,
        remarks: data.remarks ?? null,
        version: 1,
        createdBy: actorUserId,
        updatedBy: actorUserId,
        metadata: mergeMetadata(data.metadata, { source: CALLER }),
        attributes: {},
      }, { transaction });

      await bumpCustomerVersion(customer, actorUserId, transaction, {
        action: 'RELATIONSHIP_ADDED',
        relationshipId: relationship.id,
        relationshipType: data.relationshipType,
      });
      await relationship.reload({ transaction });
      return buildResult({
        customer,
        relationship,
        action: 'RELATIONSHIP_ADDED',
      });
    });
  }

  async updateRelationship(relationshipId, payload = {}, {
    actorUserId = null,
    allowMultiple = false,
    transaction: externalTx = null,
  } = {}) {
    const data = assertRelationshipPayload(payload, { partial: true });

    return runInTransaction(externalTx, async (transaction) => {
      const relationship = await loadRelationshipOrThrow(relationshipId, transaction, {
        paranoid: true,
      });
      const customer = await loadCustomerOrThrow(relationship.customerId, transaction);
      assertRelationshipCustomerWritable(customer);

      const nextType = data.relationshipType || relationship.relationshipType;
      const nextRelatedId = data.relatedCustomerId !== undefined
        ? data.relatedCustomerId
        : relationship.relatedCustomerId;

      assertNotSelfRelationship(customer.id, nextRelatedId);
      if (nextRelatedId) {
        await assertRelatedCustomerExists(nextRelatedId, transaction);
      }

      if (data.relationshipType || true) {
        const existing = await loadActiveRelationships(customer.id, transaction, {
          relationshipType: nextType,
        });
        assertRelationshipUniqueness({
          customerId: customer.id,
          relationshipType: nextType,
          existingActive: existing,
          excludeId: relationship.id,
          allowMultiple,
        });
      }

      const plain = toPlain(relationship);
      await relationship.update({
        ...data,
        version: Number(plain.version || 1) + 1,
        updatedBy: actorUserId,
        metadata: mergeMetadata(plain.metadata, {
          source: CALLER,
          ...(data.metadata || {}),
        }),
      }, { transaction });

      await bumpCustomerVersion(customer, actorUserId, transaction, {
        action: 'RELATIONSHIP_UPDATED',
        relationshipId: relationship.id,
      });
      await relationship.reload({ transaction });
      return buildResult({
        customer,
        relationship,
        action: 'RELATIONSHIP_UPDATED',
      });
    });
  }

  async removeRelationship(relationshipId, {
    actorUserId = null,
    reason = null,
    force = false,
    transaction: externalTx = null,
  } = {}) {
    return runInTransaction(externalTx, async (transaction) => {
      const relationship = await loadRelationshipOrThrow(relationshipId, transaction, {
        paranoid: false,
      });
      const customer = await loadCustomerOrThrow(relationship.customerId, transaction);
      assertRelationshipRemovalPolicy(customer, relationship, { force, reason });

      await relationship.update({
        version: Number(relationship.version || 1) + 1,
        updatedBy: actorUserId,
        metadata: mergeMetadata(toPlain(relationship).metadata, {
          removedAt: new Date().toISOString(),
          removedBy: actorUserId,
          removeReason: reason,
          source: CALLER,
        }),
      }, { transaction });
      await relationship.destroy({ transaction });

      await bumpCustomerVersion(customer, actorUserId, transaction, {
        action: 'RELATIONSHIP_REMOVED',
        relationshipId,
      });

      const removed = await CustomerRelationship.findByPk(relationshipId, {
        transaction,
        paranoid: false,
      });
      return buildResult({
        customer,
        relationship: removed,
        action: 'RELATIONSHIP_REMOVED',
      });
    });
  }

  async assignNominee(customerIdOrNumber, payload = {}, options = {}) {
    return this.#assignTyped(customerIdOrNumber, 'NOMINEE', payload, {
      ...options,
      defaultPrimary: true,
    });
  }

  async assignCoOwner(customerIdOrNumber, payload = {}, options = {}) {
    return this.#assignTyped(customerIdOrNumber, 'CO_OWNER', payload, {
      ...options,
      allowMultiple: true,
    });
  }

  async assignCoApplicant(customerIdOrNumber, payload = {}, options = {}) {
    return this.#assignTyped(customerIdOrNumber, 'CO_APPLICANT', payload, {
      ...options,
      allowMultiple: true,
    });
  }

  async assignEmergencyContact(customerIdOrNumber, payload = {}, options = {}) {
    return this.#assignTyped(customerIdOrNumber, 'EMERGENCY_CONTACT', payload, {
      ...options,
      defaultPrimary: true,
    });
  }

  async assignBusinessPartner(customerIdOrNumber, payload = {}, options = {}) {
    return this.#assignTyped(customerIdOrNumber, 'BUSINESS_PARTNER', payload, {
      ...options,
      allowMultiple: true,
    });
  }

  async assignGuardian(customerIdOrNumber, payload = {}, options = {}) {
    return this.#assignTyped(customerIdOrNumber, 'LEGAL_GUARDIAN', payload, {
      ...options,
      defaultPrimary: true,
    });
  }

  async #assignTyped(customerIdOrNumber, expectedType, payload = {}, {
    actorUserId = null,
    allowMultiple = false,
    defaultPrimary = false,
    transaction: externalTx = null,
  } = {}) {
    const relationshipType = payload.relationshipType
      ? assertAssignmentType(expectedType, payload.relationshipType)
      : expectedType;

    return this.addRelationship(customerIdOrNumber, {
      ...payload,
      relationshipType,
      isPrimary: payload.isPrimary != null ? payload.isPrimary : defaultPrimary,
    }, {
      actorUserId,
      allowMultiple,
      transaction: externalTx,
    });
  }
}

module.exports = new CustomerRelationshipEngine();
module.exports.CustomerRelationshipEngine = CustomerRelationshipEngine;
module.exports.CustomerCrmError = CustomerCrmError;
module.exports.DuplicateRelationshipError = DuplicateRelationshipError;
module.exports.InvalidRelationshipError = InvalidRelationshipError;
