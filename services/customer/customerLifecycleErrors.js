'use strict';

/**
 * Domain errors for the Customer Lifecycle Engine.
 */

class CustomerLifecycleError extends Error {
  constructor(message, {
    code = 'CUSTOMER_LIFECYCLE_ERROR',
    status = 409,
    details = null,
    errors = null,
  } = {}) {
    super(message);
    this.name = 'CustomerLifecycleError';
    this.code = code;
    this.status = status;
    this.details = details;
    this.errors = errors;
  }
}

class InvalidLifecycleTransition extends CustomerLifecycleError {
  constructor(fromStatus, toStatus, allowed = []) {
    super(`Invalid customer lifecycle transition: ${fromStatus || 'null'} → ${toStatus}`, {
      code: 'INVALID_LIFECYCLE_TRANSITION',
      status: 409,
      details: { fromStatus, toStatus, allowed },
    });
    this.name = 'InvalidLifecycleTransition';
  }
}

class CustomerAlreadyActive extends CustomerLifecycleError {
  constructor(customerNumber) {
    super(`Customer is already ACTIVE: ${customerNumber}`, {
      code: 'CUSTOMER_ALREADY_ACTIVE',
      status: 409,
      details: { customerNumber },
    });
    this.name = 'CustomerAlreadyActive';
  }
}

class CustomerAlreadyMerged extends CustomerLifecycleError {
  constructor(customerNumber) {
    super(`Customer is already MERGED: ${customerNumber}`, {
      code: 'CUSTOMER_ALREADY_MERGED',
      status: 409,
      details: { customerNumber },
    });
    this.name = 'CustomerAlreadyMerged';
  }
}

class CustomerBlacklisted extends CustomerLifecycleError {
  constructor(customerNumber) {
    super(`Customer is BLACKLISTED: ${customerNumber}`, {
      code: 'CUSTOMER_BLACKLISTED',
      status: 409,
      details: { customerNumber },
    });
    this.name = 'CustomerBlacklisted';
  }
}

class CustomerArchived extends CustomerLifecycleError {
  constructor(customerNumber) {
    super(`Customer is ARCHIVED: ${customerNumber}`, {
      code: 'CUSTOMER_ARCHIVED',
      status: 409,
      details: { customerNumber },
    });
    this.name = 'CustomerArchived';
  }
}

class CustomerValidationError extends CustomerLifecycleError {
  constructor(message = 'Customer validation failed.', errors = null, details = null) {
    super(message, {
      code: 'CUSTOMER_VALIDATION_ERROR',
      status: 400,
      errors,
      details,
    });
    this.name = 'CustomerValidationError';
  }
}

function customerNotFound(identifier) {
  return new CustomerLifecycleError(`Customer not found: ${identifier}`, {
    code: 'CUSTOMER_NOT_FOUND',
    status: 404,
    details: { identifier },
  });
}

function customerDeleted(customerNumber) {
  return new CustomerLifecycleError(`Customer is soft-deleted: ${customerNumber}`, {
    code: 'CUSTOMER_DELETED',
    status: 409,
    details: { customerNumber },
  });
}

function invalidLifecycleStatus(value) {
  return new CustomerLifecycleError(`Invalid customer lifecycle status: ${value}`, {
    code: 'INVALID_LIFECYCLE_STATUS',
    status: 400,
    details: { value },
  });
}

function invalidLifecycleTransition(fromStatus, toStatus, allowed = []) {
  return new InvalidLifecycleTransition(fromStatus, toStatus, allowed);
}

function overrideReasonRequired() {
  return new CustomerValidationError(
    'Override reason is required for forced customer lifecycle transitions.',
    [{ field: 'reason', message: 'reason is required when forceOverride is true' }]
  );
}

function reasonRequired(action = 'this action') {
  return new CustomerValidationError(`Reason is required for ${action}.`, [
    { field: 'reason', message: `reason is required for ${action}` },
  ]);
}

function validationFailed(errors, message = 'Customer validation failed.') {
  return new CustomerValidationError(message, errors);
}

function alreadyActive(customerNumber) {
  return new CustomerAlreadyActive(customerNumber);
}

function alreadyMerged(customerNumber) {
  return new CustomerAlreadyMerged(customerNumber);
}

function blacklisted(customerNumber) {
  return new CustomerBlacklisted(customerNumber);
}

function archived(customerNumber) {
  return new CustomerArchived(customerNumber);
}

function mergeNotEligible(reason, details = {}) {
  return new CustomerLifecycleError(`Customer merge not eligible: ${reason}`, {
    code: 'CUSTOMER_MERGE_NOT_ELIGIBLE',
    status: 409,
    details,
  });
}

function archiveNotEligible(reason, details = {}) {
  return new CustomerLifecycleError(`Customer archive not eligible: ${reason}`, {
    code: 'CUSTOMER_ARCHIVE_NOT_ELIGIBLE',
    status: 409,
    details,
  });
}

function activationNotEligible(reason, details = {}) {
  return new CustomerLifecycleError(`Customer activation not eligible: ${reason}`, {
    code: 'CUSTOMER_ACTIVATION_NOT_ELIGIBLE',
    status: 409,
    details,
  });
}

function suspensionNotEligible(reason, details = {}) {
  return new CustomerLifecycleError(`Customer suspension not eligible: ${reason}`, {
    code: 'CUSTOMER_SUSPENSION_NOT_ELIGIBLE',
    status: 409,
    details,
  });
}

function rejectionNotEligible(reason, details = {}) {
  return new CustomerLifecycleError(`Customer rejection not eligible: ${reason}`, {
    code: 'CUSTOMER_REJECTION_NOT_ELIGIBLE',
    status: 409,
    details,
  });
}

function blacklistNotEligible(reason, details = {}) {
  return new CustomerLifecycleError(`Customer blacklist not eligible: ${reason}`, {
    code: 'CUSTOMER_BLACKLIST_NOT_ELIGIBLE',
    status: 409,
    details,
  });
}

function kycPrerequisitesFailed(message, details = {}) {
  return new CustomerValidationError(message || 'KYC prerequisites not met.', [
    { field: 'kyc', message: message || 'KYC prerequisites not met.' },
  ], details);
}

function duplicateCustomerNumber(customerNumber) {
  return new CustomerLifecycleError(`Customer number already exists: ${customerNumber}`, {
    code: 'DUPLICATE_CUSTOMER_NUMBER',
    status: 409,
    details: { customerNumber },
  });
}

function duplicateCustomerRef(customerRef) {
  return new CustomerLifecycleError(`Customer ref already exists: ${customerRef}`, {
    code: 'DUPLICATE_CUSTOMER_REF',
    status: 409,
    details: { customerRef },
  });
}

module.exports = {
  CustomerLifecycleError,
  InvalidLifecycleTransition,
  CustomerAlreadyActive,
  CustomerAlreadyMerged,
  CustomerBlacklisted,
  CustomerArchived,
  CustomerValidationError,
  customerNotFound,
  customerDeleted,
  invalidLifecycleStatus,
  invalidLifecycleTransition,
  overrideReasonRequired,
  reasonRequired,
  validationFailed,
  alreadyActive,
  alreadyMerged,
  blacklisted,
  archived,
  mergeNotEligible,
  archiveNotEligible,
  activationNotEligible,
  suspensionNotEligible,
  rejectionNotEligible,
  blacklistNotEligible,
  kycPrerequisitesFailed,
  duplicateCustomerNumber,
  duplicateCustomerRef,
};
