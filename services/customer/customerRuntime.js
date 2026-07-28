'use strict';

/**
 * Customer Module runtime orchestrator (M5).
 *
 * Canonical pipeline:
 *   Legacy facade → Customer Runtime
 *     → Lifecycle / CRM / Relationship Engines
 *     → Timeline + Status History
 *     → Commit
 *
 * Single transaction boundary — join caller TX or create one.
 * Does NOT own HTTP controllers/routes.
 */

const {
  sequelize,
  Customer,
  CustomerTimeline,
  CustomerStatusHistory,
} = require('../../models');
const {
  CUSTOMER_TIMELINE_EVENTS,
} = require('../../constants/customerModule');
const {
  generateDisplayName,
  mergeMetadata,
  normalizeCustomerType,
} = require('../../utils/customerDomainHelpers');
const customerLifecycleEngine = require('./customerLifecycleEngine');
const customerCrmEngine = require('./customerCrmEngine');
const customerRelationshipEngine = require('./customerRelationshipEngine');
const { resolveCurrentLifecycleStatus } = require('./customerLifecycleTransitions');

const CALLER = 'customer.customerRuntime';

const LIFECYCLE_EVENT_MAP = Object.freeze({
  CREATED: CUSTOMER_TIMELINE_EVENTS.CUSTOMER_CREATED,
  PROFILE_PENDING: CUSTOMER_TIMELINE_EVENTS.PROFILE_PENDING,
  KYC_PENDING: CUSTOMER_TIMELINE_EVENTS.KYC_PENDING,
  KYC_SUBMITTED: CUSTOMER_TIMELINE_EVENTS.KYC_SUBMITTED,
  UNDER_REVIEW: CUSTOMER_TIMELINE_EVENTS.REVIEW_STARTED,
  VERIFIED: CUSTOMER_TIMELINE_EVENTS.VERIFIED,
  ACTIVE: CUSTOMER_TIMELINE_EVENTS.ACTIVATED,
  REJECTED: CUSTOMER_TIMELINE_EVENTS.REJECTED,
  SUSPENDED: CUSTOMER_TIMELINE_EVENTS.SUSPENDED,
  BLACKLISTED: CUSTOMER_TIMELINE_EVENTS.BLACKLISTED,
  ARCHIVED: CUSTOMER_TIMELINE_EVENTS.ARCHIVED,
  MERGED: CUSTOMER_TIMELINE_EVENTS.MERGED,
});

function toPlain(row) {
  if (!row) return null;
  return typeof row.get === 'function' ? row.get({ plain: true }) : row;
}

async function runInTransaction(externalTx, work) {
  if (externalTx) return work(externalTx);
  return sequelize.transaction(async (transaction) => work(transaction));
}

async function writeTimeline({
  customerId,
  eventType,
  title = null,
  remarks = null,
  actorUserId = null,
  metadata = {},
  transaction,
}) {
  return CustomerTimeline.create({
    customerId,
    eventType,
    title: title || eventType,
    remarks: remarks || null,
    actorUserId: actorUserId || null,
    createdBy: actorUserId || null,
    updatedBy: actorUserId || null,
    version: 1,
    metadata: {
      source: CALLER,
      ...metadata,
    },
    attributes: {},
  }, { transaction });
}

async function writeStatusHistory({
  customerId,
  fromStatus = null,
  toStatus,
  transitionType = 'LIFECYCLE',
  actorUserId = null,
  reason = null,
  metadata = {},
  transaction,
}) {
  if (!toStatus || fromStatus === toStatus) return null;
  return CustomerStatusHistory.create({
    customerId,
    fromStatus: fromStatus || null,
    toStatus,
    transitionType,
    actorUserId: actorUserId || null,
    reason: reason || null,
    createdBy: actorUserId || null,
    updatedBy: actorUserId || null,
    version: 1,
    metadata: {
      source: CALLER,
      ...metadata,
    },
    attributes: {},
  }, { transaction });
}

async function persistLifecycleAudit(result, {
  actorUserId = null,
  transaction,
  eventType = null,
  title = null,
  requestId = null,
} = {}) {
  if (!result || !result.customer) return result;
  if (result.noop) return result;

  const customerId = result.customer.id;
  const to = result.toStatus;
  const from = result.fromStatus;
  const mappedEvent = eventType
    || LIFECYCLE_EVENT_MAP[to]
    || CUSTOMER_TIMELINE_EVENTS.STATUS_CHANGED;

  const auditMeta = {
    fromStatus: from,
    toStatus: to,
    transitionType: result.transitionType,
    override: Boolean(result.override),
    ...(requestId ? { requestId } : {}),
    ...(result.metadata || {}),
  };

  await writeTimeline({
    customerId,
    eventType: mappedEvent,
    title: title || mappedEvent.replace(/_/g, ' '),
    remarks: result.reason || title || mappedEvent,
    actorUserId,
    metadata: auditMeta,
    transaction,
  });

  await writeStatusHistory({
    customerId,
    fromStatus: from,
    toStatus: to,
    transitionType: result.override ? 'ADMIN_OVERRIDE' : (result.transitionType || 'LIFECYCLE'),
    actorUserId,
    reason: result.reason,
    metadata: {
      ...(result.metadata || {}),
      ...(requestId ? { requestId } : {}),
    },
    transaction,
  });

  return result;
}

function splitName(name) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return { firstName: null, lastName: null };
  if (parts.length === 1) return { firstName: parts[0], lastName: null };
  return { firstName: parts[0], lastName: parts.slice(1).join(' ') };
}

async function createCustomer(payload = {}, {
  actorUserId = null,
  transaction: externalTx = null,
  requestId = null,
} = {}) {
  return runInTransaction(externalTx, async (transaction) => {
    const result = await customerLifecycleEngine.createCustomer(payload, {
      actorUserId,
      transaction,
    });
    await persistLifecycleAudit(result, {
      actorUserId,
      transaction,
      eventType: CUSTOMER_TIMELINE_EVENTS.CUSTOMER_CREATED,
      title: 'Customer created',
      requestId,
    });
    return result;
  });
}

async function runLifecycle(method, idOrNumber, options = {}) {
  const {
    actorUserId = null,
    transaction: externalTx = null,
    eventType = null,
    title = null,
    requestId = null,
    ...rest
  } = options;

  return runInTransaction(externalTx, async (transaction) => {
    const result = await customerLifecycleEngine[method](idOrNumber, {
      ...rest,
      actorUserId,
      transaction,
    });
    await persistLifecycleAudit(result, {
      actorUserId,
      transaction,
      eventType,
      title,
      requestId,
    });
    return result;
  });
}

async function markProfilePending(idOrNumber, options = {}) {
  return runLifecycle('markProfilePending', idOrNumber, {
    ...options,
    eventType: CUSTOMER_TIMELINE_EVENTS.PROFILE_PENDING,
    title: 'Profile pending',
  });
}

async function markKycPending(idOrNumber, options = {}) {
  return runLifecycle('markKycPending', idOrNumber, {
    ...options,
    eventType: CUSTOMER_TIMELINE_EVENTS.KYC_PENDING,
    title: 'KYC pending',
  });
}

async function submitKyc(idOrNumber, options = {}) {
  return runLifecycle('submitKyc', idOrNumber, {
    ...options,
    eventType: CUSTOMER_TIMELINE_EVENTS.KYC_SUBMITTED,
    title: 'KYC submitted',
  });
}

async function startReview(idOrNumber, options = {}) {
  return runLifecycle('startReview', idOrNumber, {
    ...options,
    eventType: CUSTOMER_TIMELINE_EVENTS.REVIEW_STARTED,
    title: 'Review started',
  });
}

async function verify(idOrNumber, options = {}) {
  return runLifecycle('verify', idOrNumber, {
    ...options,
    eventType: CUSTOMER_TIMELINE_EVENTS.VERIFIED,
    title: 'Customer verified',
  });
}

async function activate(idOrNumber, options = {}) {
  return runLifecycle('activate', idOrNumber, {
    ...options,
    eventType: CUSTOMER_TIMELINE_EVENTS.ACTIVATED,
    title: 'Customer activated',
  });
}

async function reject(idOrNumber, options = {}) {
  return runLifecycle('reject', idOrNumber, {
    ...options,
    eventType: CUSTOMER_TIMELINE_EVENTS.REJECTED,
    title: 'Customer rejected',
  });
}

async function suspend(idOrNumber, options = {}) {
  return runLifecycle('suspend', idOrNumber, {
    ...options,
    eventType: CUSTOMER_TIMELINE_EVENTS.SUSPENDED,
    title: 'Customer suspended',
  });
}

async function unsuspend(idOrNumber, options = {}) {
  return runLifecycle('unsuspend', idOrNumber, {
    ...options,
    eventType: CUSTOMER_TIMELINE_EVENTS.UNSUSPENDED,
    title: 'Customer unsuspended',
  });
}

async function blacklist(idOrNumber, options = {}) {
  return runLifecycle('blacklist', idOrNumber, {
    ...options,
    eventType: CUSTOMER_TIMELINE_EVENTS.BLACKLISTED,
    title: 'Customer blacklisted',
  });
}

async function archive(idOrNumber, options = {}) {
  return runLifecycle('archive', idOrNumber, {
    ...options,
    eventType: CUSTOMER_TIMELINE_EVENTS.ARCHIVED,
    title: 'Customer archived',
  });
}

async function mergeCustomers(primaryIdOrNumber, mergedIdOrNumber, {
  actorUserId = null,
  reason = null,
  forceOverride = false,
  transaction: externalTx = null,
  requestId = null,
} = {}) {
  return runInTransaction(externalTx, async (transaction) => {
    const result = await customerLifecycleEngine.mergeCustomers(
      primaryIdOrNumber,
      mergedIdOrNumber,
      { actorUserId, reason, forceOverride, transaction }
    );
    await persistLifecycleAudit(result, {
      actorUserId,
      transaction,
      eventType: CUSTOMER_TIMELINE_EVENTS.MERGED,
      title: 'Customer merged',
      requestId,
    });
    // Also note on primary
    if (result.primaryCustomer?.id) {
      await writeTimeline({
        customerId: result.primaryCustomer.id,
        eventType: CUSTOMER_TIMELINE_EVENTS.MERGED,
        title: 'Merged another customer into this profile',
        remarks: reason,
        actorUserId,
        metadata: {
          mergedCustomerId: result.mergedCustomer?.id,
          mergedCustomerNumber: result.mergedCustomer?.customerNumber,
          ...(requestId ? { requestId } : {}),
        },
        transaction,
      });
    }
    return result;
  });
}

async function transitionStatus(idOrNumber, toStatus, {
  actorUserId = null,
  reason = null,
  forceOverride = false,
  transitionType = 'LIFECYCLE',
  transaction: externalTx = null,
  metadata = {},
  requestId = null,
} = {}) {
  return runInTransaction(externalTx, async (transaction) => {
    const result = await customerLifecycleEngine.transition(idOrNumber, toStatus, {
      actorUserId,
      reason,
      forceOverride,
      transitionType,
      transaction,
      metadata,
    });
    await persistLifecycleAudit(result, { actorUserId, transaction, requestId });
    return result;
  });
}

const PROFILE_UPDATE_FIELDS = Object.freeze([
  'firstName',
  'middleName',
  'lastName',
  'displayName',
  'organizationName',
  'primaryPhone',
  'secondaryPhone',
  'primaryEmail',
  'secondaryEmail',
  'dateOfBirth',
  'gender',
  'nationality',
  'profilePhoto',
  'leadSource',
  'priority',
  'customerType',
  'entityType',
  'metadata',
  'reason',
]);

async function updateProfile(idOrNumber, patch = {}, {
  actorUserId = null,
  transaction: externalTx = null,
  requestId = null,
} = {}) {
  return runInTransaction(externalTx, async (transaction) => {
    const { loadCustomerOrThrow } = require('./customerLifecycleValidators');
    const customer = await loadCustomerOrThrow(idOrNumber, transaction);
    const plain = toPlain(customer);

    // Only apply allowlisted profile fields — ignore uuid/ref/number/version/lifecycle.
    const safePatch = {};
    for (const key of PROFILE_UPDATE_FIELDS) {
      if (Object.prototype.hasOwnProperty.call(patch || {}, key)) {
        safePatch[key] = patch[key];
      }
    }

    const next = {
      firstName: safePatch.firstName !== undefined ? safePatch.firstName : plain.firstName,
      middleName: safePatch.middleName !== undefined ? safePatch.middleName : plain.middleName,
      lastName: safePatch.lastName !== undefined ? safePatch.lastName : plain.lastName,
      organizationName: safePatch.organizationName !== undefined
        ? safePatch.organizationName
        : plain.organizationName,
      primaryPhone: safePatch.primaryPhone !== undefined ? safePatch.primaryPhone : plain.primaryPhone,
      secondaryPhone: safePatch.secondaryPhone !== undefined ? safePatch.secondaryPhone : plain.secondaryPhone,
      primaryEmail: safePatch.primaryEmail !== undefined ? safePatch.primaryEmail : plain.primaryEmail,
      secondaryEmail: safePatch.secondaryEmail !== undefined ? safePatch.secondaryEmail : plain.secondaryEmail,
      dateOfBirth: safePatch.dateOfBirth !== undefined ? safePatch.dateOfBirth : plain.dateOfBirth,
      gender: safePatch.gender !== undefined ? safePatch.gender : plain.gender,
      nationality: safePatch.nationality !== undefined ? safePatch.nationality : plain.nationality,
      profilePhoto: safePatch.profilePhoto !== undefined ? safePatch.profilePhoto : plain.profilePhoto,
      leadSource: safePatch.leadSource !== undefined ? safePatch.leadSource : plain.leadSource,
      priority: safePatch.priority !== undefined ? safePatch.priority : plain.priority,
      customerType: safePatch.customerType !== undefined
        ? normalizeCustomerType(safePatch.customerType)
        : plain.customerType,
      entityType: safePatch.entityType !== undefined ? safePatch.entityType : plain.entityType,
    };

    const displayName = safePatch.displayName
      || generateDisplayName({
        ...next,
        entityType: next.entityType,
        displayName: safePatch.displayName,
      });

    const metadataBase = safePatch.metadata !== undefined
      ? mergeMetadata(plain.metadata, safePatch.metadata)
      : (plain.metadata || {});

    await customer.update({
      ...next,
      displayName,
      version: Number(plain.version || 1) + 1,
      updatedBy: actorUserId,
      metadata: mergeMetadata(metadataBase, {
        lastProfileUpdate: {
          at: new Date().toISOString(),
          source: CALLER,
          actorUserId,
          ...(requestId ? { requestId } : {}),
        },
      }),
    }, { transaction });
    await customer.reload({ transaction });

    await writeTimeline({
      customerId: customer.id,
      eventType: CUSTOMER_TIMELINE_EVENTS.PROFILE_UPDATED,
      title: 'Profile updated',
      remarks: safePatch.reason || 'Profile updated',
      actorUserId,
      metadata: {
        fields: Object.keys(safePatch).filter((k) => k !== 'reason' && k !== 'metadata'),
        ...(requestId ? { requestId } : {}),
      },
      transaction,
    });

    return {
      customer: toPlain(customer),
      action: 'PROFILE_UPDATED',
      version: Number(customer.version || 1),
    };
  });
}

/* ------------------------ CRM wrappers ------------------------ */

async function addNote(customerIdOrNumber, payload, options = {}) {
  const { actorUserId = null, transaction: externalTx = null } = options;
  return runInTransaction(externalTx, async (transaction) => {
    const result = await customerCrmEngine.addNote(customerIdOrNumber, payload, {
      actorUserId,
      transaction,
    });
    await writeTimeline({
      customerId: result.customer.id,
      eventType: CUSTOMER_TIMELINE_EVENTS.NOTE_ADDED,
      title: 'Note added',
      remarks: result.entity?.title || result.entity?.body?.slice(0, 120) || 'Note added',
      actorUserId,
      metadata: { noteId: result.entity?.id },
      transaction,
    });
    return result;
  });
}

async function updateNote(noteId, payload, options = {}) {
  const { actorUserId = null, transaction: externalTx = null } = options;
  return runInTransaction(externalTx, async (transaction) => {
    const result = await customerCrmEngine.updateNote(noteId, payload, {
      actorUserId,
      transaction,
    });
    await writeTimeline({
      customerId: result.customer.id,
      eventType: CUSTOMER_TIMELINE_EVENTS.PROFILE_UPDATED,
      title: 'Note updated',
      remarks: `Note ${noteId} updated`,
      actorUserId,
      metadata: { noteId, action: 'NOTE_UPDATED' },
      transaction,
    });
    return result;
  });
}

async function archiveNote(noteId, options = {}) {
  const { actorUserId = null, reason = null, transaction: externalTx = null } = options;
  return runInTransaction(externalTx, async (transaction) => {
    const result = await customerCrmEngine.archiveNote(noteId, {
      actorUserId,
      reason,
      transaction,
    });
    await writeTimeline({
      customerId: result.customer.id,
      eventType: CUSTOMER_TIMELINE_EVENTS.NOTE_ARCHIVED,
      title: 'Note archived',
      remarks: reason || 'Note archived',
      actorUserId,
      metadata: { noteId },
      transaction,
    });
    return result;
  });
}

async function addTag(customerIdOrNumber, tagName, options = {}) {
  const { actorUserId = null, transaction: externalTx = null, ...rest } = options;
  return runInTransaction(externalTx, async (transaction) => {
    const result = await customerCrmEngine.addTag(customerIdOrNumber, tagName, {
      ...rest,
      actorUserId,
      transaction,
    });
    await writeTimeline({
      customerId: result.customer.id,
      eventType: CUSTOMER_TIMELINE_EVENTS.TAG_ADDED,
      title: 'Tag added',
      remarks: `Tag ${tagName}`,
      actorUserId,
      metadata: { tagName },
      transaction,
    });
    return result;
  });
}

async function removeTag(customerIdOrNumber, tagName, options = {}) {
  const { actorUserId = null, transaction: externalTx = null } = options;
  return runInTransaction(externalTx, async (transaction) => {
    const result = await customerCrmEngine.removeTag(customerIdOrNumber, tagName, {
      actorUserId,
      transaction,
    });
    await writeTimeline({
      customerId: result.customer.id,
      eventType: CUSTOMER_TIMELINE_EVENTS.TAG_REMOVED,
      title: 'Tag removed',
      remarks: `Tag ${tagName}`,
      actorUserId,
      metadata: { tagName },
      transaction,
    });
    return result;
  });
}

async function replaceTags(customerIdOrNumber, tagNames, options = {}) {
  const { actorUserId = null, transaction: externalTx = null, ...rest } = options;
  return runInTransaction(externalTx, async (transaction) => {
    const result = await customerCrmEngine.replaceTags(customerIdOrNumber, tagNames, {
      ...rest,
      actorUserId,
      transaction,
    });
    await writeTimeline({
      customerId: result.customer.id,
      eventType: CUSTOMER_TIMELINE_EVENTS.TAG_ADDED,
      title: 'Tags replaced',
      remarks: `Tags: ${(tagNames || []).join(', ')}`,
      actorUserId,
      metadata: { tags: tagNames, action: 'TAGS_REPLACED' },
      transaction,
    });
    return result;
  });
}

async function updatePreferences(customerIdOrNumber, payload, options = {}) {
  const { actorUserId = null, transaction: externalTx = null } = options;
  return runInTransaction(externalTx, async (transaction) => {
    const result = await customerCrmEngine.updatePreferences(customerIdOrNumber, payload, {
      actorUserId,
      transaction,
    });
    await writeTimeline({
      customerId: result.customer.id,
      eventType: CUSTOMER_TIMELINE_EVENTS.PREFERENCE_UPDATED,
      title: 'Preferences updated',
      remarks: 'Customer preferences updated',
      actorUserId,
      metadata: { fields: Object.keys(payload || {}) },
      transaction,
    });
    return result;
  });
}

async function updateCommunicationPreferences(customerIdOrNumber, payload, options = {}) {
  const { actorUserId = null, transaction: externalTx = null } = options;
  return runInTransaction(externalTx, async (transaction) => {
    const result = await customerCrmEngine.updateCommunicationPreferences(
      customerIdOrNumber,
      payload,
      { actorUserId, transaction }
    );
    await writeTimeline({
      customerId: result.customer.id,
      eventType: CUSTOMER_TIMELINE_EVENTS.COMMUNICATION_PREFERENCE_UPDATED,
      title: 'Communication preferences updated',
      remarks: 'Communication preferences updated',
      actorUserId,
      metadata: { fields: Object.keys(payload || {}) },
      transaction,
    });
    return result;
  });
}

/* ------------------------ Relationship wrappers ------------------------ */

async function addRelationship(customerIdOrNumber, payload, options = {}) {
  const { actorUserId = null, transaction: externalTx = null, ...rest } = options;
  return runInTransaction(externalTx, async (transaction) => {
    const result = await customerRelationshipEngine.addRelationship(
      customerIdOrNumber,
      payload,
      { ...rest, actorUserId, transaction }
    );
    await writeTimeline({
      customerId: result.customer.id,
      eventType: CUSTOMER_TIMELINE_EVENTS.RELATIONSHIP_ADDED,
      title: 'Relationship added',
      remarks: result.relationship?.relationshipType || 'Relationship added',
      actorUserId,
      metadata: {
        relationshipId: result.relationship?.id,
        relationshipType: result.relationship?.relationshipType,
      },
      transaction,
    });
    return result;
  });
}

async function removeRelationship(relationshipId, options = {}) {
  const {
    actorUserId = null,
    reason = null,
    force = false,
    transaction: externalTx = null,
  } = options;
  return runInTransaction(externalTx, async (transaction) => {
    const result = await customerRelationshipEngine.removeRelationship(relationshipId, {
      actorUserId,
      reason,
      force,
      transaction,
    });
    await writeTimeline({
      customerId: result.customer.id,
      eventType: CUSTOMER_TIMELINE_EVENTS.RELATIONSHIP_REMOVED,
      title: 'Relationship removed',
      remarks: reason || result.relationship?.relationshipType || 'Relationship removed',
      actorUserId,
      metadata: {
        relationshipId,
        relationshipType: result.relationship?.relationshipType,
      },
      transaction,
    });
    return result;
  });
}

async function assignNominee(customerIdOrNumber, payload, options = {}) {
  const { actorUserId = null, transaction: externalTx = null, ...rest } = options;
  return runInTransaction(externalTx, async (transaction) => {
    const result = await customerRelationshipEngine.assignNominee(
      customerIdOrNumber,
      payload,
      { ...rest, actorUserId, transaction }
    );
    await writeTimeline({
      customerId: result.customer.id,
      eventType: CUSTOMER_TIMELINE_EVENTS.RELATIONSHIP_ADDED,
      title: 'Nominee assigned',
      remarks: 'NOMINEE',
      actorUserId,
      metadata: { relationshipId: result.relationship?.id, relationshipType: 'NOMINEE' },
      transaction,
    });
    return result;
  });
}

async function updateRelationship(relationshipId, payload = {}, options = {}) {
  const { actorUserId = null, transaction: externalTx = null, ...rest } = options;
  return runInTransaction(externalTx, async (transaction) => {
    const result = await customerRelationshipEngine.updateRelationship(
      relationshipId,
      payload,
      { ...rest, actorUserId, transaction }
    );
    await writeTimeline({
      customerId: result.customer.id,
      eventType: CUSTOMER_TIMELINE_EVENTS.PROFILE_UPDATED,
      title: 'Relationship updated',
      remarks: result.relationship?.relationshipType || 'Relationship updated',
      actorUserId,
      metadata: {
        relationshipId,
        relationshipType: result.relationship?.relationshipType,
        action: 'RELATIONSHIP_UPDATED',
      },
      transaction,
    });
    return result;
  });
}

/* ------------------------ Legacy User sync ------------------------ */

async function findCustomerByUserId(userId, transaction) {
  if (userId == null) return null;
  return Customer.findOne({
    where: { userId: Number(userId) },
    transaction,
  });
}

/**
 * Ensure a Customer row exists for a legacy Users(role=CUSTOMER) record.
 * Idempotent — returns existing linked customer when present.
 */
async function ensureCustomerForLegacyUser(userLike, {
  actorUserId = null,
  customerType = 'BUYER',
  notes = null,
  transaction: externalTx = null,
} = {}) {
  const user = toPlain(userLike) || {};
  if (!user.id) {
    throw new Error('LEGACY_USER_REQUIRED');
  }

  return runInTransaction(externalTx, async (transaction) => {
    const existing = await findCustomerByUserId(user.id, transaction);
    if (existing) {
      return {
        customer: toPlain(existing),
        created: false,
        action: 'LEGACY_CUSTOMER_EXISTS',
      };
    }

    const { firstName, lastName } = splitName(user.name);
    const result = await createCustomer({
      firstName,
      lastName,
      displayName: user.name || generateDisplayName({ firstName, lastName }),
      primaryPhone: user.mobile || null,
      primaryEmail: user.email || null,
      customerType: normalizeCustomerType(user.customerType || customerType),
      entityType: 'INDIVIDUAL',
      userId: user.id,
      leadSource: user.createdByRole || 'LEGACY_USER',
      metadata: {
        legacyUserId: user.id,
        legacyNotes: notes || user.customerNotes || null,
        source: CALLER,
      },
    }, { actorUserId: actorUserId || user.createdBy || null, transaction });

    if (notes || user.customerNotes) {
      await addNote(result.customer.id, {
        title: 'Legacy notes',
        body: String(notes || user.customerNotes),
        noteType: 'INTERNAL',
      }, { actorUserId: actorUserId || user.createdBy || null, transaction });
    }

    return {
      ...result,
      created: true,
      action: 'LEGACY_CUSTOMER_CREATED',
    };
  });
}

async function syncLegacyUserProfile(userLike, payload = {}, {
  actorUserId = null,
  transaction: externalTx = null,
} = {}) {
  const user = toPlain(userLike) || {};
  return runInTransaction(externalTx, async (transaction) => {
    const ensured = await ensureCustomerForLegacyUser(user, {
      actorUserId,
      transaction,
    });
    const { firstName, lastName } = splitName(payload.name || user.name);
    return updateProfile(ensured.customer.id, {
      firstName: payload.firstName !== undefined ? payload.firstName : firstName,
      lastName: payload.lastName !== undefined ? payload.lastName : lastName,
      displayName: payload.name || payload.displayName || user.name,
      primaryPhone: payload.mobile !== undefined ? payload.mobile : user.mobile,
      primaryEmail: payload.email !== undefined ? payload.email : user.email,
      customerType: payload.customerType,
      reason: 'Legacy profile sync',
    }, { actorUserId, transaction });
  });
}

/**
 * Map legacy Users.status ACTIVE/INACTIVE onto Customer lifecycle when linked.
 */
async function syncLegacyUserStatus(userId, legacyStatus, {
  actorUserId = null,
  transaction: externalTx = null,
} = {}) {
  return runInTransaction(externalTx, async (transaction) => {
    const customer = await findCustomerByUserId(userId, transaction);
    if (!customer) {
      return { synced: false, reason: 'NO_LINKED_CUSTOMER' };
    }

    const status = resolveCurrentLifecycleStatus(customer);
    const target = String(legacyStatus || '').toUpperCase();

    if (target === 'ACTIVE' && status === 'SUSPENDED') {
      return unsuspend(customer.id, {
        actorUserId,
        reason: 'Legacy user status ACTIVE',
        transaction,
      });
    }
    if (target === 'ACTIVE' && status === 'VERIFIED') {
      return activate(customer.id, {
        actorUserId,
        reason: 'Legacy user status ACTIVE',
        transaction,
      });
    }
    if (target === 'ACTIVE' && !['ACTIVE', 'VERIFIED'].includes(status)) {
      return transitionStatus(customer.id, 'ACTIVE', {
        actorUserId,
        reason: 'Legacy user status ACTIVE',
        forceOverride: true,
        transaction,
      });
    }
    if (target === 'INACTIVE' && status === 'ACTIVE') {
      return suspend(customer.id, {
        actorUserId,
        reason: 'Legacy user status INACTIVE',
        transaction,
      });
    }

    return {
      synced: true,
      noop: true,
      customer: toPlain(customer),
      lifecycleStatus: status,
      legacyStatus: target,
    };
  });
}

module.exports = {
  CALLER,
  runInTransaction,
  writeTimeline,
  writeStatusHistory,
  createCustomer,
  markProfilePending,
  markKycPending,
  submitKyc,
  startReview,
  verify,
  activate,
  reject,
  suspend,
  unsuspend,
  blacklist,
  archive,
  mergeCustomers,
  transition: transitionStatus,
  updateProfile,
  addNote,
  updateNote,
  archiveNote,
  addTag,
  removeTag,
  replaceTags,
  updatePreferences,
  updateCommunicationPreferences,
  addRelationship,
  removeRelationship,
  assignNominee,
  updateRelationship,
  ensureCustomerForLegacyUser,
  syncLegacyUserProfile,
  syncLegacyUserStatus,
  findCustomerByUserId,
  customerLifecycleEngine,
  customerCrmEngine,
  customerRelationshipEngine,
};
