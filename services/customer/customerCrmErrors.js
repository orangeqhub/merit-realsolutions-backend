'use strict';

/**
 * Domain errors for Customer CRM & Relationship engines.
 */

class CustomerCrmError extends Error {
  constructor(message, {
    code = 'CUSTOMER_CRM_ERROR',
    status = 409,
    details = null,
    errors = null,
  } = {}) {
    super(message);
    this.name = 'CustomerCrmError';
    this.code = code;
    this.status = status;
    this.details = details;
    this.errors = errors;
  }
}

class DuplicateRelationshipError extends CustomerCrmError {
  constructor(relationshipType, customerId, details = {}) {
    super(`Duplicate active relationship of type ${relationshipType}`, {
      code: 'DUPLICATE_RELATIONSHIP',
      status: 409,
      details: { relationshipType, customerId, ...details },
    });
    this.name = 'DuplicateRelationshipError';
  }
}

class InvalidRelationshipError extends CustomerCrmError {
  constructor(message, details = null, errors = null) {
    super(message || 'Invalid customer relationship.', {
      code: 'INVALID_RELATIONSHIP',
      status: 400,
      details,
      errors,
    });
    this.name = 'InvalidRelationshipError';
  }
}

class DuplicateTagError extends CustomerCrmError {
  constructor(tagName, customerId) {
    super(`Duplicate tag for customer: ${tagName}`, {
      code: 'DUPLICATE_TAG',
      status: 409,
      details: { tagName, customerId },
    });
    this.name = 'DuplicateTagError';
  }
}

class CustomerNoteError extends CustomerCrmError {
  constructor(message, details = null, errors = null) {
    super(message || 'Customer note error.', {
      code: 'CUSTOMER_NOTE_ERROR',
      status: 400,
      details,
      errors,
    });
    this.name = 'CustomerNoteError';
  }
}

class CustomerPreferenceError extends CustomerCrmError {
  constructor(message, details = null, errors = null) {
    super(message || 'Customer preference error.', {
      code: 'CUSTOMER_PREFERENCE_ERROR',
      status: 400,
      details,
      errors,
    });
    this.name = 'CustomerPreferenceError';
  }
}

function crmValidationFailed(errors, message = 'Customer CRM validation failed.') {
  return new CustomerCrmError(message, {
    code: 'CUSTOMER_CRM_VALIDATION_ERROR',
    status: 400,
    errors,
  });
}

function noteNotFound(identifier) {
  return new CustomerNoteError(`Customer note not found: ${identifier}`, {
    identifier,
  });
}

function noteArchived(identifier) {
  return new CustomerNoteError(`Customer note is already archived: ${identifier}`, {
    identifier,
  }, null);
}

function tagNotFound(tagName, customerId) {
  return new CustomerCrmError(`Customer tag not found: ${tagName}`, {
    code: 'CUSTOMER_TAG_NOT_FOUND',
    status: 404,
    details: { tagName, customerId },
  });
}

function tagLimitExceeded(limit, customerId) {
  return new CustomerCrmError(`Customer tag limit exceeded (max ${limit})`, {
    code: 'CUSTOMER_TAG_LIMIT_EXCEEDED',
    status: 409,
    details: { limit, customerId },
  });
}

function relationshipNotFound(identifier) {
  return new InvalidRelationshipError(`Customer relationship not found: ${identifier}`, {
    identifier,
  });
}

function relationshipRemovalNotAllowed(reason, details = {}) {
  return new CustomerCrmError(`Relationship removal not allowed: ${reason}`, {
    code: 'RELATIONSHIP_REMOVAL_NOT_ALLOWED',
    status: 409,
    details,
  });
}

function crmUpdateNotAllowed(reason, details = {}) {
  return new CustomerCrmError(`CRM update not allowed: ${reason}`, {
    code: 'CRM_UPDATE_NOT_ALLOWED',
    status: 409,
    details,
  });
}

function preferenceUpdateNotAllowed(reason, details = {}) {
  return new CustomerPreferenceError(reason || 'Preference update not allowed.', details);
}

function selfRelationship() {
  return new InvalidRelationshipError('A customer cannot have a relationship to itself.', {
    code: 'SELF_RELATIONSHIP',
  });
}

module.exports = {
  CustomerCrmError,
  DuplicateRelationshipError,
  InvalidRelationshipError,
  DuplicateTagError,
  CustomerNoteError,
  CustomerPreferenceError,
  crmValidationFailed,
  noteNotFound,
  noteArchived,
  tagNotFound,
  tagLimitExceeded,
  relationshipNotFound,
  relationshipRemovalNotAllowed,
  crmUpdateNotAllowed,
  preferenceUpdateNotAllowed,
  selfRelationship,
};
