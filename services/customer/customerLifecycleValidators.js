'use strict';

/**
 * Customer Lifecycle Engine input / domain validators (no workflows).
 */

const { Op } = require('sequelize');
const { Customer, CustomerKyc } = require('../../models');
const {
  CUSTOMER_TYPES,
  CUSTOMER_ENTITY_TYPES,
  CUSTOMER_LIFECYCLE_STATUSES,
} = require('../../constants/customerModule');
const {
  generateDisplayName,
  normalizeCustomerType,
  normalizeEntityType,
  normalizeLifecycleStatus,
  normalizePriority,
  formatCustomerNumber,
  formatCustomerRef,
} = require('../../utils/customerDomainHelpers');
const {
  customerNotFound,
  customerDeleted,
  validationFailed,
  duplicateCustomerNumber,
  duplicateCustomerRef,
  alreadyMerged,
  blacklisted,
  archived,
} = require('./customerLifecycleErrors');
const {
  resolveCurrentLifecycleStatus,
} = require('./customerLifecycleTransitions');
const {
  assertKycPolicy,
  isValidEntityType,
  isValidCustomerType,
  toPlain,
} = require('./customerLifecyclePolicies');

function assertCreatePayload(payload = {}) {
  const errors = [];
  const entityType = normalizeEntityType(payload.entityType);
  const customerType = normalizeCustomerType(payload.customerType);

  if (!isValidEntityType(entityType)) {
    errors.push({
      field: 'entityType',
      message: `entityType must be one of: ${CUSTOMER_ENTITY_TYPES.join(', ')}`,
    });
  }
  if (!isValidCustomerType(customerType)) {
    errors.push({
      field: 'customerType',
      message: `customerType must be one of: ${CUSTOMER_TYPES.join(', ')}`,
    });
  }

  const firstName = payload.firstName != null ? String(payload.firstName).trim() : '';
  const middleName = payload.middleName != null ? String(payload.middleName).trim() : '';
  const lastName = payload.lastName != null ? String(payload.lastName).trim() : '';
  const organizationName = payload.organizationName != null
    ? String(payload.organizationName).trim()
    : '';
  const displayName = generateDisplayName({
    displayName: payload.displayName,
    firstName,
    middleName,
    lastName,
    organizationName,
    entityType,
  });

  if (!displayName || displayName === 'Unknown Customer') {
    if (entityType === 'ORGANIZATION') {
      errors.push({ field: 'organizationName', message: 'organizationName or displayName is required' });
    } else {
      errors.push({ field: 'displayName', message: 'name fields or displayName are required' });
    }
  }

  const primaryPhone = payload.primaryPhone != null ? String(payload.primaryPhone).trim() : '';
  const primaryEmail = payload.primaryEmail != null ? String(payload.primaryEmail).trim() : '';
  if (!primaryPhone && !primaryEmail) {
    errors.push({
      field: 'primaryPhone',
      message: 'primaryPhone or primaryEmail is required',
    });
  }

  if (entityType === 'ORGANIZATION' && !organizationName && !payload.displayName) {
    errors.push({ field: 'organizationName', message: 'organizationName is required for ORGANIZATION' });
  }

  if (errors.length) throw validationFailed(errors);

  return {
    entityType,
    customerType,
    lifecycleStatus: normalizeLifecycleStatus(payload.lifecycleStatus || 'CREATED'),
    firstName: firstName || null,
    middleName: middleName || null,
    lastName: lastName || null,
    displayName,
    organizationName: organizationName || null,
    primaryPhone: primaryPhone || null,
    secondaryPhone: payload.secondaryPhone != null ? String(payload.secondaryPhone).trim() : null,
    primaryEmail: primaryEmail || null,
    secondaryEmail: payload.secondaryEmail != null ? String(payload.secondaryEmail).trim() : null,
    dateOfBirth: payload.dateOfBirth || null,
    gender: payload.gender || null,
    nationality: payload.nationality || null,
    profilePhoto: payload.profilePhoto || null,
    leadSource: payload.leadSource || null,
    priority: normalizePriority(payload.priority),
    userId: payload.userId ?? null,
    customerNumber: payload.customerNumber
      ? formatCustomerNumber(payload.customerNumber)
      : null,
    customerRef: payload.customerRef
      ? formatCustomerRef(payload.customerRef)
      : null,
    metadata: payload.metadata && typeof payload.metadata === 'object' ? payload.metadata : {},
    attributes: payload.attributes && typeof payload.attributes === 'object' ? payload.attributes : {},
  };
}

/**
 * Profile completeness for PROFILE_PENDING → KYC_PENDING (and later gates).
 */
function assertProfileFields(customer, { requireContact = true } = {}) {
  const plain = toPlain(customer) || {};
  const errors = [];
  const entityType = normalizeEntityType(plain.entityType);

  if (!plain.displayName || !String(plain.displayName).trim()) {
    errors.push({ field: 'displayName', message: 'displayName is required' });
  }
  if (!CUSTOMER_ENTITY_TYPES.includes(entityType)) {
    errors.push({ field: 'entityType', message: 'entityType is invalid' });
  }
  if (!CUSTOMER_TYPES.includes(normalizeCustomerType(plain.customerType))) {
    errors.push({ field: 'customerType', message: 'customerType is invalid' });
  }
  if (entityType === 'ORGANIZATION' && !plain.organizationName) {
    errors.push({ field: 'organizationName', message: 'organizationName is required' });
  }
  if (requireContact && !plain.primaryPhone && !plain.primaryEmail) {
    errors.push({ field: 'primaryPhone', message: 'primaryPhone or primaryEmail is required' });
  }

  if (errors.length) {
    throw validationFailed(errors, 'Customer profile is incomplete.');
  }

  return { ok: true, entityType, customerType: normalizeCustomerType(plain.customerType) };
}

function assertCustomerStatus(customer, { allowStatuses = null } = {}) {
  const plain = toPlain(customer) || {};
  const status = resolveCurrentLifecycleStatus(plain);
  if (!CUSTOMER_LIFECYCLE_STATUSES.includes(status)) {
    throw validationFailed([
      { field: 'lifecycleStatus', message: `invalid status: ${plain.lifecycleStatus}` },
    ]);
  }
  if (Array.isArray(allowStatuses) && allowStatuses.length && !allowStatuses.includes(status)) {
    throw validationFailed([
      {
        field: 'lifecycleStatus',
        message: `expected one of [${allowStatuses.join(', ')}], got ${status}`,
      },
    ], 'Customer status not allowed for this action.');
  }
  return status;
}

function assertEntityType(customerOrValue) {
  const value = typeof customerOrValue === 'string' || customerOrValue == null
    ? customerOrValue
    : toPlain(customerOrValue)?.entityType;
  const entityType = normalizeEntityType(value);
  if (!isValidEntityType(entityType)) {
    throw validationFailed([
      { field: 'entityType', message: `entityType must be one of: ${CUSTOMER_ENTITY_TYPES.join(', ')}` },
    ]);
  }
  return entityType;
}

function assertCustomerType(customerOrValue) {
  const value = typeof customerOrValue === 'string' || customerOrValue == null
    ? customerOrValue
    : toPlain(customerOrValue)?.customerType;
  const customerType = normalizeCustomerType(value);
  if (!isValidCustomerType(customerType)) {
    throw validationFailed([
      { field: 'customerType', message: `customerType must be one of: ${CUSTOMER_TYPES.join(', ')}` },
    ]);
  }
  return customerType;
}

async function loadCustomerOrThrow(idOrNumber, transaction, { paranoid = true } = {}) {
  if (idOrNumber == null || idOrNumber === '') {
    throw customerNotFound(idOrNumber);
  }

  let customer = null;
  const asNumber = Number(idOrNumber);
  if (Number.isInteger(asNumber) && String(asNumber) === String(idOrNumber).trim()) {
    customer = await Customer.findByPk(asNumber, { transaction, paranoid });
  }
  if (!customer) {
    const key = String(idOrNumber).trim();
    customer = await Customer.findOne({
      where: {
        [Op.or]: [
          { customerNumber: key },
          { customerRef: key },
          { uuid: key },
        ],
      },
      transaction,
      paranoid,
    });
  }

  if (!customer) throw customerNotFound(idOrNumber);
  if (customer.deletedAt) throw customerDeleted(customer.customerNumber || customer.id);
  return customer;
}

async function loadKycRows(customerId, transaction) {
  return CustomerKyc.findAll({
    where: { customerId },
    transaction,
  });
}

async function assertKycPrerequisites(customer, transaction, options = {}) {
  const plain = toPlain(customer);
  const rows = await loadKycRows(plain.id, transaction);
  return assertKycPolicy(customer, rows, options);
}

function assertMergeEligibility(primaryCustomer, mergedCustomer, options = {}) {
  const { assertMergePolicy } = require('./customerLifecyclePolicies');
  return assertMergePolicy(primaryCustomer, mergedCustomer, options);
}

function assertArchiveEligibility(customer, options = {}) {
  const { assertArchivePolicy } = require('./customerLifecyclePolicies');
  return assertArchivePolicy(customer, options);
}

function assertWritableCustomer(customer) {
  const plain = toPlain(customer) || {};
  const status = resolveCurrentLifecycleStatus(plain);
  const number = plain.customerNumber || plain.id;
  if (status === 'MERGED') throw alreadyMerged(number);
  if (status === 'BLACKLISTED') throw blacklisted(number);
  if (status === 'ARCHIVED') throw archived(number);
  return status;
}

async function assertCustomerNumberAvailable(customerNumber, transaction, { excludeId = null } = {}) {
  if (!customerNumber) return;
  const where = { customerNumber };
  if (excludeId) where.id = { [Op.ne]: excludeId };
  const existing = await Customer.findOne({ where, transaction, paranoid: false });
  if (existing) throw duplicateCustomerNumber(customerNumber);
}

async function assertCustomerRefAvailable(customerRef, transaction, { excludeId = null } = {}) {
  if (!customerRef) return;
  const where = { customerRef };
  if (excludeId) where.id = { [Op.ne]: excludeId };
  const existing = await Customer.findOne({ where, transaction, paranoid: false });
  if (existing) throw duplicateCustomerRef(customerRef);
}

function assertReason(reason, action) {
  const { assertReasonFor } = require('./customerLifecyclePolicies');
  return assertReasonFor(action, reason);
}

module.exports = {
  assertCreatePayload,
  assertProfileFields,
  assertCustomerStatus,
  assertEntityType,
  assertCustomerType,
  loadCustomerOrThrow,
  loadKycRows,
  assertKycPrerequisites,
  assertMergeEligibility,
  assertArchiveEligibility,
  assertWritableCustomer,
  assertCustomerNumberAvailable,
  assertCustomerRefAvailable,
  assertReason,
};
