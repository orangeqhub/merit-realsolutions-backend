'use strict';

/**
 * Customer Module API service (M6/M7).
 * Reads + DTO shaping + orchestration into customerRuntime.
 * No new lifecycle / CRM / relationship business rules.
 *
 * M7 hardening:
 * - Allowlisted profile updates (no mass assignment / immutable fields)
 * - Pagination caps; list excludes internal attributes
 * - KYC id numbers masked in API responses
 */

const { Op } = require('sequelize');
const {
  Customer,
  CustomerAddress,
  CustomerDocument,
  CustomerKyc,
  CustomerNote,
  CustomerTag,
  CustomerPreference,
  CustomerCommunicationPreference,
  CustomerRelationship,
  CustomerRoleAssignment,
  CustomerTimeline,
  CustomerStatusHistory,
} = require('../../models');
const customerRuntime = require('./customerRuntime');
const {
  CustomerLifecycleError,
  customerNotFound,
} = require('./customerLifecycleErrors');
const {
  resolveCurrentLifecycleStatus,
} = require('./customerLifecycleTransitions');
const {
  CUSTOMER_UPDATE_ALLOWLIST,
} = require('./customerApiValidation');

const SENSITIVE_KYC_TYPES = new Set(['PAN', 'AADHAAR', 'PASSPORT', 'DRIVING_LICENSE', 'VOTER_ID']);

function toPlain(row) {
  if (!row) return null;
  return typeof row.get === 'function' ? row.get({ plain: true }) : row;
}

function maskSensitiveId(idType, idNumber) {
  if (idNumber == null || idNumber === '') return null;
  const raw = String(idNumber);
  if (raw.length <= 4) return '****';
  const visible = raw.slice(-4);
  return `${'*'.repeat(Math.min(raw.length - 4, 12))}${visible}`;
}

function serializeKyc(row) {
  const plain = toPlain(row);
  if (!plain) return null;
  const { idNumber, attributes, ...rest } = plain;
  const shouldMask = !plain.idType || SENSITIVE_KYC_TYPES.has(String(plain.idType).toUpperCase())
    || Boolean(idNumber);
  return {
    ...rest,
    idNumberMasked: shouldMask ? maskSensitiveId(plain.idType, idNumber) : null,
    hasIdNumber: Boolean(idNumber),
  };
}

function sanitizeMetadataMerge(prior, incoming) {
  const base = prior && typeof prior === 'object' && !Array.isArray(prior) ? { ...prior } : {};
  if (!incoming || typeof incoming !== 'object' || Array.isArray(incoming)) return base;
  for (const [key, value] of Object.entries(incoming)) {
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
    // Never accept KYC/PII keys into metadata via API merge
    if (/aadhaar|pan|passport|idNumber|token|password|secret/i.test(key)) continue;
    base[key] = value;
  }
  return base;
}

function pickAllowlistedUpdate(fields = {}) {
  const out = {};
  for (const key of CUSTOMER_UPDATE_ALLOWLIST) {
    if (!Object.prototype.hasOwnProperty.call(fields || {}, key)) continue;
    out[key] = fields[key];
  }
  return out;
}

function serializeCustomer(customer, { list = false } = {}) {
  const plain = toPlain(customer);
  if (!plain) return null;
  const data = {
    ...plain,
    lifecycleStatus: resolveCurrentLifecycleStatus(plain),
  };
  if (list) {
    delete data.attributes;
  }
  return data;
}

function runtimeOpts(actorUserId, context = {}) {
  return {
    actorUserId: actorUserId ?? context.actorUserId ?? null,
    requestId: context.requestId || null,
  };
}

async function loadCustomerOrThrow(idOrNumber) {
  const raw = String(idOrNumber || '').trim();
  if (!raw) throw customerNotFound(idOrNumber);

  let customer = null;
  if (/^\d+$/.test(raw)) {
    customer = await Customer.findByPk(Number(raw));
  }
  if (!customer) {
    customer = await Customer.findOne({
      where: {
        [Op.or]: [
          { customerNumber: raw },
          { customerRef: raw },
          { uuid: raw },
        ],
      },
    });
  }
  if (!customer) throw customerNotFound(idOrNumber);
  return customer;
}

async function createCustomer(payload, actorUserId = null, context = {}) {
  const opts = runtimeOpts(actorUserId, context);
  const result = await customerRuntime.createCustomer(payload, opts);
  return serializeCustomer(result.customer);
}

async function getCustomer(idOrNumber) {
  const customer = await loadCustomerOrThrow(idOrNumber);
  const [
    addresses,
    documents,
    kycRecords,
    notes,
    tags,
    preferences,
    communicationPreferences,
    relationships,
    roleAssignments,
    timeline,
    statusHistory,
  ] = await Promise.all([
    CustomerAddress.findAll({ where: { customerId: customer.id }, order: [['id', 'ASC']], limit: 50 }),
    CustomerDocument.findAll({
      where: { customerId: customer.id },
      order: [['id', 'DESC']],
      limit: 50,
      attributes: { exclude: ['attributes'] },
    }),
    CustomerKyc.findAll({ where: { customerId: customer.id }, order: [['id', 'ASC']], limit: 50 }),
    CustomerNote.findAll({
      where: { customerId: customer.id },
      order: [['id', 'DESC']],
      limit: 50,
      attributes: { exclude: ['attributes'] },
    }),
    CustomerTag.findAll({ where: { customerId: customer.id }, order: [['tagName', 'ASC']], limit: 50 }),
    CustomerPreference.findOne({ where: { customerId: customer.id } }),
    CustomerCommunicationPreference.findOne({ where: { customerId: customer.id } }),
    CustomerRelationship.findAll({ where: { customerId: customer.id }, order: [['id', 'ASC']], limit: 100 }),
    CustomerRoleAssignment.findAll({ where: { customerId: customer.id }, order: [['id', 'ASC']], limit: 20 }),
    CustomerTimeline.findAll({
      where: { customerId: customer.id },
      order: [['createdAt', 'DESC'], ['id', 'DESC']],
      limit: 50,
      attributes: { exclude: ['attributes'] },
    }),
    CustomerStatusHistory.findAll({
      where: { customerId: customer.id },
      order: [['createdAt', 'DESC'], ['id', 'DESC']],
      limit: 50,
      attributes: { exclude: ['attributes'] },
    }),
  ]);

  return {
    ...serializeCustomer(customer),
    addresses: addresses.map(toPlain),
    documents: documents.map(toPlain),
    kycRecords: kycRecords.map(serializeKyc),
    notes: notes.map(toPlain),
    tags: tags.map(toPlain),
    preferences: toPlain(preferences),
    communicationPreferences: toPlain(communicationPreferences),
    relationships: relationships.map(toPlain),
    roleAssignments: roleAssignments.map(toPlain),
    timeline: timeline.map(toPlain),
    statusHistory: statusHistory.map(toPlain),
  };
}

async function updateCustomer(idOrNumber, fields, actorUserId = null, context = {}) {
  const allowlisted = pickAllowlistedUpdate(fields);
  if (allowlisted.metadata !== undefined) {
    const customer = await loadCustomerOrThrow(idOrNumber);
    allowlisted.metadata = sanitizeMetadataMerge(customer.metadata, allowlisted.metadata);
  }
  const result = await customerRuntime.updateProfile(idOrNumber, allowlisted, runtimeOpts(actorUserId, context));
  return serializeCustomer(result.customer);
}

async function patchCustomerStatus(idOrNumber, payload, actorUserId = null, context = {}) {
  const result = await customerRuntime.transition(idOrNumber, payload.lifecycleStatus, {
    ...runtimeOpts(actorUserId, context),
    reason: payload.reason || `Status set to ${payload.lifecycleStatus}`,
    forceOverride: Boolean(payload.forceOverride),
  });
  return serializeCustomer(result.customer);
}

async function deleteCustomer(idOrNumber, actorUserId = null, context = {}) {
  const customer = await loadCustomerOrThrow(idOrNumber);
  const status = resolveCurrentLifecycleStatus(customer);
  if (status !== 'ARCHIVED' && status !== 'MERGED') {
    await customerRuntime.archive(customer.id, {
      ...runtimeOpts(actorUserId, context),
      reason: 'Deleted via API',
    });
  }
  await customer.destroy();
  const reloaded = await Customer.findByPk(customer.id, { paranoid: false });
  return serializeCustomer(reloaded);
}

async function listCustomers(filters = {}) {
  const page = Math.max(1, Number(filters.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(filters.limit) || 20));
  const sort = filters.sort || 'createdAt';
  const orderDir = filters.order === 'ASC' ? 'ASC' : 'DESC';
  const offset = (page - 1) * limit;

  const where = {};
  if (filters.customerRef) where.customerRef = { [Op.iLike]: `%${filters.customerRef}%` };
  if (filters.customerNumber) {
    where.customerNumber = { [Op.iLike]: `%${filters.customerNumber}%` };
  }
  if (filters.displayName) where.displayName = { [Op.iLike]: `%${filters.displayName}%` };
  if (filters.organizationName) {
    where.organizationName = { [Op.iLike]: `%${filters.organizationName}%` };
  }
  if (filters.primaryPhone) where.primaryPhone = { [Op.iLike]: `%${filters.primaryPhone}%` };
  if (filters.primaryEmail) where.primaryEmail = { [Op.iLike]: `%${filters.primaryEmail}%` };
  if (filters.customerType) where.customerType = filters.customerType;
  if (filters.entityType) where.entityType = filters.entityType;
  if (filters.lifecycleStatus) where.lifecycleStatus = filters.lifecycleStatus;

  if (filters.search) {
    const like = `%${filters.search}%`;
    where[Op.and] = [
      ...(where[Op.and] || []),
      {
        [Op.or]: [
          { displayName: { [Op.iLike]: like } },
          { organizationName: { [Op.iLike]: like } },
          { customerNumber: { [Op.iLike]: like } },
          { customerRef: { [Op.iLike]: like } },
          { primaryPhone: { [Op.iLike]: like } },
          { primaryEmail: { [Op.iLike]: like } },
        ],
      },
    ];
  }

  const include = [];
  const andIds = [];

  if (filters.kycFilters && filters.kycFilters.length) {
    for (const kyc of filters.kycFilters) {
      // eslint-disable-next-line no-await-in-loop
      const rows = await CustomerKyc.findAll({
        attributes: ['customerId'],
        where: {
          idType: kyc.idType,
          idNumber: { [Op.iLike]: `%${kyc.idNumber}%` },
        },
        raw: true,
      });
      andIds.push(new Set(rows.map((r) => r.customerId)));
    }
  }

  if (filters.city || filters.state) {
    const addrWhere = {};
    if (filters.city) addrWhere.city = { [Op.iLike]: `%${filters.city}%` };
    if (filters.state) addrWhere.state = { [Op.iLike]: `%${filters.state}%` };
    const rows = await CustomerAddress.findAll({
      attributes: ['customerId'],
      where: addrWhere,
      raw: true,
    });
    andIds.push(new Set(rows.map((r) => r.customerId)));
  }

  if (filters.tags) {
    const tagNames = String(filters.tags).split(',').map((t) => t.trim()).filter(Boolean);
    if (tagNames.length) {
      const rows = await CustomerTag.findAll({
        attributes: ['customerId'],
        where: {
          [Op.or]: tagNames.map((name) => ({ tagName: { [Op.iLike]: name } })),
        },
        raw: true,
      });
      andIds.push(new Set(rows.map((r) => r.customerId)));
    }
  }

  if (andIds.length) {
    let intersection = andIds[0];
    for (let i = 1; i < andIds.length; i += 1) {
      intersection = new Set([...intersection].filter((id) => andIds[i].has(id)));
    }
    const ids = [...intersection];
    where.id = ids.length ? { [Op.in]: ids } : { [Op.in]: [-1] };
  }

  const { rows, count } = await Customer.findAndCountAll({
    where,
    include,
    attributes: { exclude: ['attributes'] },
    order: [[sort, orderDir]],
    limit,
    offset,
    distinct: true,
  });

  return {
    items: rows.map((row) => serializeCustomer(row, { list: true })),
    pagination: {
      total: count,
      page,
      limit,
      totalPages: Math.ceil(count / limit) || 1,
      sort,
      order: orderDir,
    },
  };
}

/* ------------------------ Lifecycle ------------------------ */

function lifecycleOpts(payload = {}, actorUserId, context = {}) {
  return {
    ...runtimeOpts(actorUserId, context),
    reason: payload.reason,
    forceOverride: payload.forceOverride,
    skipProfileCheck: payload.skipProfileCheck,
    skipKycCheck: payload.skipKycCheck,
  };
}

async function markProfilePending(id, payload, actorUserId, context = {}) {
  const result = await customerRuntime.markProfilePending(id, lifecycleOpts(payload, actorUserId, context));
  return serializeCustomer(result.customer);
}

async function markKycPending(id, payload, actorUserId, context = {}) {
  const result = await customerRuntime.markKycPending(id, lifecycleOpts(payload, actorUserId, context));
  return serializeCustomer(result.customer);
}

async function submitKyc(id, payload, actorUserId, context = {}) {
  const result = await customerRuntime.submitKyc(id, lifecycleOpts(payload, actorUserId, context));
  return serializeCustomer(result.customer);
}

async function startReview(id, payload, actorUserId, context = {}) {
  const result = await customerRuntime.startReview(id, lifecycleOpts(payload, actorUserId, context));
  return serializeCustomer(result.customer);
}

async function verify(id, payload, actorUserId, context = {}) {
  const result = await customerRuntime.verify(id, lifecycleOpts(payload, actorUserId, context));
  return serializeCustomer(result.customer);
}

async function activate(id, payload, actorUserId, context = {}) {
  const result = await customerRuntime.activate(id, lifecycleOpts(payload, actorUserId, context));
  return serializeCustomer(result.customer);
}

async function reject(id, payload, actorUserId, context = {}) {
  const result = await customerRuntime.reject(id, lifecycleOpts(payload, actorUserId, context));
  return serializeCustomer(result.customer);
}

async function suspend(id, payload, actorUserId, context = {}) {
  const result = await customerRuntime.suspend(id, lifecycleOpts(payload, actorUserId, context));
  return serializeCustomer(result.customer);
}

async function unsuspend(id, payload, actorUserId, context = {}) {
  const result = await customerRuntime.unsuspend(id, lifecycleOpts(payload, actorUserId, context));
  return serializeCustomer(result.customer);
}

async function blacklist(id, payload, actorUserId, context = {}) {
  const result = await customerRuntime.blacklist(id, lifecycleOpts(payload, actorUserId, context));
  return serializeCustomer(result.customer);
}

async function archive(id, payload, actorUserId, context = {}) {
  const result = await customerRuntime.archive(id, lifecycleOpts(payload, actorUserId, context));
  return serializeCustomer(result.customer);
}

async function merge(id, payload, actorUserId, context = {}) {
  const result = await customerRuntime.mergeCustomers(id, payload.mergedCustomerId, {
    ...runtimeOpts(actorUserId, context),
    reason: payload.reason,
    forceOverride: payload.forceOverride,
  });
  return {
    primaryCustomer: serializeCustomer(result.primaryCustomer),
    mergedCustomer: serializeCustomer(result.mergedCustomer),
    fromStatus: result.fromStatus,
    toStatus: result.toStatus,
  };
}

/* ------------------------ CRM ------------------------ */

async function addNote(id, payload, actorUserId) {
  const result = await customerRuntime.addNote(id, payload, { actorUserId });
  return toPlain(result.entity);
}

async function updateNote(customerId, noteId, payload, actorUserId) {
  const customer = await loadCustomerOrThrow(customerId);
  const note = await CustomerNote.findByPk(Number(noteId));
  if (!note || Number(note.customerId) !== Number(customer.id)) {
    throw new CustomerLifecycleError(`Customer note not found: ${noteId}`, {
      code: 'CUSTOMER_NOTE_NOT_FOUND',
      status: 404,
      details: { noteId, customerId },
    });
  }
  const result = await customerRuntime.updateNote(noteId, payload, { actorUserId });
  return toPlain(result.entity);
}

async function archiveNote(customerId, noteId, actorUserId) {
  const customer = await loadCustomerOrThrow(customerId);
  const note = await CustomerNote.findByPk(Number(noteId), { paranoid: false });
  if (!note || Number(note.customerId) !== Number(customer.id)) {
    throw new CustomerLifecycleError(`Customer note not found: ${noteId}`, {
      code: 'CUSTOMER_NOTE_NOT_FOUND',
      status: 404,
      details: { noteId, customerId },
    });
  }
  const result = await customerRuntime.archiveNote(noteId, {
    actorUserId,
    reason: 'Deleted via API',
  });
  return toPlain(result.entity);
}

async function addTag(id, payload, actorUserId) {
  const result = await customerRuntime.addTag(id, payload.tagName, {
    color: payload.color,
    description: payload.description,
    actorUserId,
  });
  return toPlain(result.entity);
}

async function removeTag(customerId, tagId, actorUserId) {
  const customer = await loadCustomerOrThrow(customerId);
  let tag = null;
  if (/^\d+$/.test(String(tagId))) {
    tag = await CustomerTag.findByPk(Number(tagId));
  }
  if (!tag) {
    tag = await CustomerTag.findOne({
      where: {
        customerId: customer.id,
        tagName: { [Op.iLike]: String(tagId).trim() },
      },
    });
  }
  if (!tag || Number(tag.customerId) !== Number(customer.id)) {
    throw new CustomerLifecycleError(`Customer tag not found: ${tagId}`, {
      code: 'CUSTOMER_TAG_NOT_FOUND',
      status: 404,
      details: { tagId, customerId },
    });
  }
  const result = await customerRuntime.removeTag(customer.id, tag.tagName, { actorUserId });
  return toPlain(result.entity);
}

async function updatePreferences(id, payload, actorUserId) {
  const result = await customerRuntime.updatePreferences(id, payload, { actorUserId });
  return toPlain(result.entity);
}

async function updateCommunicationPreferences(id, payload, actorUserId) {
  const result = await customerRuntime.updateCommunicationPreferences(id, payload, {
    actorUserId,
  });
  return toPlain(result.entity);
}

/* ------------------------ Relationships ------------------------ */

async function addRelationship(id, payload, actorUserId) {
  const { allowMultiple, ...rest } = payload;
  const result = await customerRuntime.addRelationship(id, rest, {
    actorUserId,
    allowMultiple,
  });
  return toPlain(result.relationship);
}

async function updateRelationship(customerId, relationshipId, payload, actorUserId) {
  const customer = await loadCustomerOrThrow(customerId);
  const relationship = await CustomerRelationship.findByPk(Number(relationshipId));
  if (!relationship || Number(relationship.customerId) !== Number(customer.id)) {
    throw new CustomerLifecycleError(`Customer relationship not found: ${relationshipId}`, {
      code: 'CUSTOMER_RELATIONSHIP_NOT_FOUND',
      status: 404,
      details: { relationshipId, customerId },
    });
  }
  const { allowMultiple, ...rest } = payload;
  const result = await customerRuntime.updateRelationship(relationshipId, rest, {
    actorUserId,
    allowMultiple,
  });
  return toPlain(result.relationship);
}

async function removeRelationship(customerId, relationshipId, actorUserId) {
  const customer = await loadCustomerOrThrow(customerId);
  const relationship = await CustomerRelationship.findByPk(Number(relationshipId), {
    paranoid: false,
  });
  if (!relationship || Number(relationship.customerId) !== Number(customer.id)) {
    throw new CustomerLifecycleError(`Customer relationship not found: ${relationshipId}`, {
      code: 'CUSTOMER_RELATIONSHIP_NOT_FOUND',
      status: 404,
      details: { relationshipId, customerId },
    });
  }
  const result = await customerRuntime.removeRelationship(relationshipId, {
    actorUserId,
    reason: 'Deleted via API',
    force: true,
  });
  return toPlain(result.relationship);
}

/* ------------------------ Timeline / history ------------------------ */

async function listTimeline(idOrNumber, { page = 1, limit = 50 } = {}) {
  const customer = await loadCustomerOrThrow(idOrNumber);
  const safePage = Math.max(1, Number(page) || 1);
  const safeLimit = Math.min(100, Math.max(1, Number(limit) || 50));
  const offset = (safePage - 1) * safeLimit;
  const { rows, count } = await CustomerTimeline.findAndCountAll({
    where: { customerId: customer.id },
    order: [['createdAt', 'DESC'], ['id', 'DESC']],
    limit: safeLimit,
    offset,
  });
  return {
    items: rows.map(toPlain),
    pagination: {
      total: count,
      page: safePage,
      limit: safeLimit,
      totalPages: Math.ceil(count / safeLimit) || 1,
    },
  };
}

async function listStatusHistory(idOrNumber, { page = 1, limit = 50 } = {}) {
  const customer = await loadCustomerOrThrow(idOrNumber);
  const safePage = Math.max(1, Number(page) || 1);
  const safeLimit = Math.min(100, Math.max(1, Number(limit) || 50));
  const offset = (safePage - 1) * safeLimit;
  const { rows, count } = await CustomerStatusHistory.findAndCountAll({
    where: { customerId: customer.id },
    order: [['createdAt', 'DESC'], ['id', 'DESC']],
    limit: safeLimit,
    offset,
  });
  return {
    items: rows.map(toPlain),
    pagination: {
      total: count,
      page: safePage,
      limit: safeLimit,
      totalPages: Math.ceil(count / safeLimit) || 1,
    },
  };
}

module.exports = {
  createCustomer,
  getCustomer,
  updateCustomer,
  patchCustomerStatus,
  deleteCustomer,
  listCustomers,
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
  merge,
  addNote,
  updateNote,
  archiveNote,
  addTag,
  removeTag,
  updatePreferences,
  updateCommunicationPreferences,
  addRelationship,
  updateRelationship,
  removeRelationship,
  listTimeline,
  listStatusHistory,
  serializeCustomer,
  serializeKyc,
  maskSensitiveId,
  sanitizeMetadataMerge,
  pickAllowlistedUpdate,
  loadCustomerOrThrow,
  CUSTOMER_UPDATE_ALLOWLIST,
};
