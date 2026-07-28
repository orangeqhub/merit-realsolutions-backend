'use strict';

/**
 * Customer Lifecycle Engine — canonical authority for customer state transitions.
 *
 * Owns create + happy-path / admin lifecycle transitions.
 * Does NOT write CustomerTimeline / CustomerStatusHistory (M5).
 * Does NOT manage CRM notes, tags, relationships, or merge history rows (M4).
 */

const { Op } = require('sequelize');
const { sequelize, Customer } = require('../../models');
const {
  CUSTOMER_STATUS_TRANSITION_TYPES,
} = require('../../constants/customerModule');
const {
  formatCustomerNumber,
  formatCustomerRef,
  mergeMetadata,
} = require('../../utils/customerDomainHelpers');
const {
  CustomerLifecycleError,
  InvalidLifecycleTransition,
  CustomerAlreadyActive,
  CustomerAlreadyMerged,
  CustomerBlacklisted,
  CustomerArchived,
  CustomerValidationError,
} = require('./customerLifecycleErrors');
const {
  CUSTOMER_LIFECYCLE_TRANSITIONS,
  assertTransition,
  resolveCurrentLifecycleStatus,
  canTransition,
  getAllowedTransitions,
  normalizeLifecycleStatus,
} = require('./customerLifecycleTransitions');
const {
  assertActivationPolicy,
  assertSuspensionPolicy,
  assertBlacklistPolicy,
  assertRejectionPolicy,
  assertArchivePolicy,
  assertMergePolicy,
  trimReason,
  toPlain,
} = require('./customerLifecyclePolicies');
const {
  assertCreatePayload,
  assertProfileFields,
  assertCustomerStatus,
  assertEntityType,
  assertCustomerType,
  loadCustomerOrThrow,
  assertKycPrerequisites,
  assertCustomerNumberAvailable,
  assertCustomerRefAvailable,
} = require('./customerLifecycleValidators');

const CALLER = 'customer.customerLifecycleEngine';

async function runInTransaction(externalTx, work) {
  if (externalTx) return work(externalTx);
  return sequelize.transaction(async (transaction) => work(transaction));
}

async function generateCustomerNumber(transaction) {
  const last = await Customer.findOne({
    where: { customerNumber: { [Op.like]: 'CUS-%' } },
    order: [['id', 'DESC']],
    transaction,
    paranoid: false,
  });
  let next = 1;
  if (last?.customerNumber) {
    const parsed = parseInt(String(last.customerNumber).replace(/^CUS-/, ''), 10);
    if (!Number.isNaN(parsed)) next = parsed + 1;
  }
  return formatCustomerNumber(next);
}

async function generateCustomerRef(transaction) {
  const last = await Customer.findOne({
    where: { customerRef: { [Op.like]: 'CUS-REF-%' } },
    order: [['id', 'DESC']],
    transaction,
    paranoid: false,
  });
  let next = 1;
  if (last?.customerRef) {
    const parsed = parseInt(String(last.customerRef).replace(/^CUS-REF-/, ''), 10);
    if (!Number.isNaN(parsed)) next = parsed + 1;
  }
  return formatCustomerRef(next);
}

function buildTransitionResult({
  customer,
  from,
  to,
  noop = false,
  override = false,
  reason = null,
  transitionType = 'LIFECYCLE',
  actorUserId = null,
  metadata = {},
}) {
  const plain = toPlain(customer);
  return {
    customer: plain,
    fromStatus: from,
    toStatus: to,
    noop,
    override,
    version: Number(plain.version || 1),
    transitionType: override ? 'ADMIN_OVERRIDE' : transitionType,
    reason: trimReason(reason),
    actorUserId: actorUserId || null,
    metadata: {
      source: CALLER,
      ...metadata,
    },
  };
}

class CustomerLifecycleEngine {
  get transitions() {
    return CUSTOMER_LIFECYCLE_TRANSITIONS;
  }

  canTransition(fromStatus, toStatus, options) {
    return canTransition(fromStatus, toStatus, options);
  }

  getAllowedTransitions(fromStatus) {
    return getAllowedTransitions(fromStatus);
  }

  resolveStatus(customer) {
    return resolveCurrentLifecycleStatus(customer);
  }

  /**
   * Create a customer in CREATED status.
   */
  async createCustomer(payload = {}, {
    actorUserId = null,
    transaction: externalTx = null,
  } = {}) {
    const data = assertCreatePayload(payload);
    assertEntityType(data.entityType);
    assertCustomerType(data.customerType);

    return runInTransaction(externalTx, async (transaction) => {
      const customerNumber = data.customerNumber || await generateCustomerNumber(transaction);
      const customerRef = data.customerRef || await generateCustomerRef(transaction);
      await assertCustomerNumberAvailable(customerNumber, transaction);
      await assertCustomerRefAvailable(customerRef, transaction);

      const customer = await Customer.create({
        customerNumber,
        customerRef,
        customerType: data.customerType,
        entityType: data.entityType,
        lifecycleStatus: 'CREATED',
        firstName: data.firstName,
        middleName: data.middleName,
        lastName: data.lastName,
        displayName: data.displayName,
        organizationName: data.organizationName,
        primaryPhone: data.primaryPhone,
        secondaryPhone: data.secondaryPhone,
        primaryEmail: data.primaryEmail,
        secondaryEmail: data.secondaryEmail,
        dateOfBirth: data.dateOfBirth,
        gender: data.gender,
        nationality: data.nationality,
        profilePhoto: data.profilePhoto,
        leadSource: data.leadSource,
        priority: data.priority,
        userId: data.userId,
        version: 1,
        createdBy: actorUserId,
        updatedBy: actorUserId,
        metadata: mergeMetadata(data.metadata, { source: CALLER }),
        attributes: data.attributes,
      }, { transaction });

      await customer.reload({ transaction });
      return buildTransitionResult({
        customer,
        from: null,
        to: 'CREATED',
        noop: false,
        reason: 'Customer created',
        transitionType: 'LIFECYCLE',
        actorUserId,
        metadata: { customerNumber, customerRef },
      });
    });
  }

  async markProfilePending(idOrNumber, options = {}) {
    return this.transition(idOrNumber, 'PROFILE_PENDING', {
      ...options,
      transitionType: 'PROFILE',
      reason: options.reason || 'Profile pending',
    });
  }

  async markKycPending(idOrNumber, options = {}) {
    const {
      actorUserId = null,
      reason = 'KYC pending',
      forceOverride = false,
      transaction: externalTx = null,
      skipProfileCheck = false,
    } = options;

    return runInTransaction(externalTx, async (transaction) => {
      const customer = await loadCustomerOrThrow(idOrNumber, transaction);
      if (!skipProfileCheck && !forceOverride) {
        assertProfileFields(customer);
      }
      return this.#transition(customer, 'KYC_PENDING', {
        actorUserId,
        reason,
        forceOverride,
        transitionType: 'KYC',
        transaction,
      });
    });
  }

  async submitKyc(idOrNumber, options = {}) {
    const {
      actorUserId = null,
      reason = 'KYC submitted',
      forceOverride = false,
      transaction: externalTx = null,
      skipKycCheck = false,
    } = options;

    return runInTransaction(externalTx, async (transaction) => {
      const customer = await loadCustomerOrThrow(idOrNumber, transaction);
      if (!skipKycCheck && !forceOverride) {
        await assertKycPrerequisites(customer, transaction, {
          requiredStatuses: ['SUBMITTED', 'UNDER_REVIEW', 'VERIFIED', 'UPLOADED'],
        });
      }
      return this.#transition(customer, 'KYC_SUBMITTED', {
        actorUserId,
        reason,
        forceOverride,
        transitionType: 'KYC',
        transaction,
      });
    });
  }

  async startReview(idOrNumber, options = {}) {
    return this.transition(idOrNumber, 'UNDER_REVIEW', {
      ...options,
      transitionType: 'KYC',
      reason: options.reason || 'Under review',
    });
  }

  async verify(idOrNumber, options = {}) {
    const {
      actorUserId = null,
      reason = 'Customer verified',
      forceOverride = false,
      transaction: externalTx = null,
      skipKycCheck = false,
    } = options;

    return runInTransaction(externalTx, async (transaction) => {
      const customer = await loadCustomerOrThrow(idOrNumber, transaction);
      if (!skipKycCheck && !forceOverride) {
        await assertKycPrerequisites(customer, transaction, { requireVerified: true });
      }
      return this.#transition(customer, 'VERIFIED', {
        actorUserId,
        reason,
        forceOverride,
        transitionType: 'KYC',
        transaction,
        extraUpdates: {
          approvedBy: actorUserId,
          approvedAt: new Date(),
        },
      });
    });
  }

  async activate(idOrNumber, {
    actorUserId = null,
    reason = 'Customer activated',
    forceOverride = false,
    transaction: externalTx = null,
  } = {}) {
    return runInTransaction(externalTx, async (transaction) => {
      const customer = await loadCustomerOrThrow(idOrNumber, transaction);
      assertActivationPolicy(customer, { reason, forceOverride });
      return this.#transition(customer, 'ACTIVE', {
        actorUserId,
        reason,
        forceOverride,
        transitionType: 'LIFECYCLE',
        transaction,
      });
    });
  }

  async reject(idOrNumber, {
    actorUserId = null,
    reason = null,
    forceOverride = false,
    transaction: externalTx = null,
  } = {}) {
    return runInTransaction(externalTx, async (transaction) => {
      const customer = await loadCustomerOrThrow(idOrNumber, transaction);
      const { reasonRequired } = require('./customerLifecycleErrors');
      if (!forceOverride) {
        assertRejectionPolicy(customer, { reason });
      } else if (!trimReason(reason)) {
        throw reasonRequired('rejection');
      }
      return this.#transition(customer, 'REJECTED', {
        actorUserId,
        reason,
        forceOverride,
        transitionType: 'LIFECYCLE',
        transaction,
      });
    });
  }

  async suspend(idOrNumber, {
    actorUserId = null,
    reason = null,
    forceOverride = false,
    transaction: externalTx = null,
  } = {}) {
    return runInTransaction(externalTx, async (transaction) => {
      const customer = await loadCustomerOrThrow(idOrNumber, transaction);
      if (!forceOverride) {
        assertSuspensionPolicy(customer, { reason });
      }
      return this.#transition(customer, 'SUSPENDED', {
        actorUserId,
        reason,
        forceOverride,
        transitionType: 'SUSPEND',
        transaction,
      });
    });
  }

  async unsuspend(idOrNumber, options = {}) {
    return this.activate(idOrNumber, {
      ...options,
      reason: options.reason || 'Customer unsuspended',
    });
  }

  async blacklist(idOrNumber, {
    actorUserId = null,
    reason = null,
    forceOverride = false,
    transaction: externalTx = null,
  } = {}) {
    return runInTransaction(externalTx, async (transaction) => {
      const customer = await loadCustomerOrThrow(idOrNumber, transaction);
      if (!forceOverride) {
        assertBlacklistPolicy(customer, { reason });
      } else if (!trimReason(reason)) {
        throw require('./customerLifecycleErrors').reasonRequired('blacklisting');
      }
      return this.#transition(customer, 'BLACKLISTED', {
        actorUserId,
        reason,
        forceOverride,
        transitionType: 'BLACKLIST',
        transaction,
      });
    });
  }

  async archive(idOrNumber, {
    actorUserId = null,
    reason = null,
    forceOverride = false,
    transaction: externalTx = null,
  } = {}) {
    return runInTransaction(externalTx, async (transaction) => {
      const customer = await loadCustomerOrThrow(idOrNumber, transaction);
      assertArchivePolicy(customer, { reason, forceOverride });
      return this.#transition(customer, 'ARCHIVED', {
        actorUserId,
        reason,
        forceOverride,
        transitionType: 'ARCHIVE',
        transaction,
      });
    });
  }

  /**
   * Mark merged customer MERGED. Primary stays ACTIVE.
   * Does not write customer_merge_history (M4).
   */
  async mergeCustomers(primaryIdOrNumber, mergedIdOrNumber, {
    actorUserId = null,
    reason = null,
    forceOverride = false,
    transaction: externalTx = null,
  } = {}) {
    return runInTransaction(externalTx, async (transaction) => {
      const primary = await loadCustomerOrThrow(primaryIdOrNumber, transaction);
      const merged = await loadCustomerOrThrow(mergedIdOrNumber, transaction);
      assertMergePolicy(primary, merged, { reason, forceOverride });

      const result = await this.#transition(merged, 'MERGED', {
        actorUserId,
        reason,
        forceOverride,
        transitionType: 'MERGE',
        transaction,
        metadata: {
          primaryCustomerId: primary.id,
          primaryCustomerNumber: primary.customerNumber,
        },
        extraUpdates: {
          metadata: mergeMetadata(toPlain(merged).metadata, {
            mergedIntoCustomerId: primary.id,
            mergedIntoCustomerNumber: primary.customerNumber,
            mergedAt: new Date().toISOString(),
            mergedBy: actorUserId,
            mergeReason: trimReason(reason),
          }),
        },
      });

      return {
        ...result,
        primaryCustomer: toPlain(primary),
        mergedCustomer: result.customer,
      };
    });
  }

  /**
   * Generic transition entry-point.
   */
  async transition(idOrNumber, toStatus, {
    actorUserId = null,
    reason = null,
    forceOverride = false,
    transitionType = 'LIFECYCLE',
    transaction: externalTx = null,
    metadata = {},
    extraUpdates = {},
  } = {}) {
    return runInTransaction(externalTx, async (transaction) => {
      const customer = await loadCustomerOrThrow(idOrNumber, transaction);
      assertCustomerStatus(customer);
      return this.#transition(customer, toStatus, {
        actorUserId,
        reason,
        forceOverride,
        transitionType,
        transaction,
        metadata,
        extraUpdates,
      });
    });
  }

  async #transition(customer, toStatus, {
    actorUserId,
    reason,
    forceOverride = false,
    transaction,
    transitionType = 'LIFECYCLE',
    extraUpdates = {},
    metadata = {},
  }) {
    const from = resolveCurrentLifecycleStatus(customer);
    const decided = assertTransition(from, toStatus, {
      forceOverride,
      reason,
    });

    if (decided.noop) {
      await customer.reload({ transaction });
      return buildTransitionResult({
        customer,
        from: decided.from,
        to: decided.to,
        noop: true,
        override: false,
        reason,
        transitionType,
        actorUserId,
        metadata,
      });
    }

    const plain = toPlain(customer);
    const nextVersion = Number(plain.version || 1) + 1;
    const transitionMeta = {
      lastTransition: {
        from: decided.from,
        to: decided.to,
        at: new Date().toISOString(),
        actorUserId: actorUserId || null,
        reason: trimReason(reason),
        override: decided.override,
        transitionType: decided.override ? 'ADMIN_OVERRIDE' : transitionType,
        source: CALLER,
        ...metadata,
      },
    };

    const updates = {
      lifecycleStatus: decided.to,
      updatedBy: actorUserId,
      version: nextVersion,
      metadata: mergeMetadata(plain.metadata, transitionMeta),
      ...extraUpdates,
    };

    // If extraUpdates already set metadata, merge carefully
    if (extraUpdates.metadata) {
      updates.metadata = mergeMetadata(
        mergeMetadata(plain.metadata, transitionMeta),
        extraUpdates.metadata
      );
    }

    await customer.update(updates, { transaction });
    await customer.reload({ transaction });

    return buildTransitionResult({
      customer,
      from: decided.from,
      to: decided.to,
      noop: false,
      override: decided.override,
      reason,
      transitionType: CUSTOMER_STATUS_TRANSITION_TYPES.includes(transitionType)
        ? transitionType
        : 'LIFECYCLE',
      actorUserId,
      metadata,
    });
  }
}

module.exports = new CustomerLifecycleEngine();
module.exports.CustomerLifecycleEngine = CustomerLifecycleEngine;
module.exports.CustomerLifecycleError = CustomerLifecycleError;
module.exports.InvalidLifecycleTransition = InvalidLifecycleTransition;
module.exports.CustomerAlreadyActive = CustomerAlreadyActive;
module.exports.CustomerAlreadyMerged = CustomerAlreadyMerged;
module.exports.CustomerBlacklisted = CustomerBlacklisted;
module.exports.CustomerArchived = CustomerArchived;
module.exports.CustomerValidationError = CustomerValidationError;
module.exports.normalizeLifecycleStatus = normalizeLifecycleStatus;
module.exports.resolveCurrentLifecycleStatus = resolveCurrentLifecycleStatus;
module.exports.canTransition = canTransition;
module.exports.getAllowedTransitions = getAllowedTransitions;
module.exports.CUSTOMER_LIFECYCLE_TRANSITIONS = CUSTOMER_LIFECYCLE_TRANSITIONS;
