'use strict';

/**
 * Customer Module API validation (M6).
 * Input shaping only — lifecycle/CRM/relationship rules stay in engines/runtime.
 */

const {
  CUSTOMER_TYPES,
  CUSTOMER_ENTITY_TYPES,
  CUSTOMER_LIFECYCLE_STATUSES,
  CUSTOMER_RELATIONSHIP_TYPES,
  CUSTOMER_NOTE_TYPES,
  CUSTOMER_NOTE_VISIBILITY,
  CUSTOMER_COMMUNICATION_METHODS,
  CUSTOMER_PRIORITY_LEVELS,
  CUSTOMER_KYC_ID_TYPES,
} = require('../../constants/customerModule');

function validationError(errors, message = 'Validation failed.') {
  const error = new Error(message);
  error.name = 'CustomerApiValidationError';
  error.status = 400;
  error.code = 'VALIDATION_ERROR';
  error.errors = errors;
  return error;
}

function asOptionalNumber(value, field, errors) {
  if (value === undefined || value === null || value === '') return undefined;
  const n = Number(value);
  if (!Number.isFinite(n)) {
    errors.push({ field, message: `${field} must be a number` });
    return undefined;
  }
  return n;
}

function asOptionalBoolean(value, field, errors) {
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value === 'boolean') return value;
  if (value === 'true' || value === '1') return true;
  if (value === 'false' || value === '0') return false;
  errors.push({ field, message: `${field} must be a boolean` });
  return undefined;
}

function asOptionalEnum(value, allowed, field, errors) {
  if (value === undefined || value === null || value === '') return undefined;
  const upper = String(value).trim().toUpperCase().replace(/[\s-]+/g, '_');
  const match = allowed.find((item) => String(item).toUpperCase() === upper);
  if (!match) {
    errors.push({ field, message: `${field} must be one of: ${allowed.join(', ')}` });
    return undefined;
  }
  return match;
}

function asOptionalString(value, field, errors, { max = 500 } = {}) {
  if (value === undefined || value === null || value === '') return undefined;
  const text = String(value).trim();
  if (text.length > max) {
    errors.push({ field, message: `${field} must be at most ${max} characters` });
    return undefined;
  }
  return text;
}

function asRequiredString(value, field, errors, { min = 1, max = 500 } = {}) {
  const text = value == null ? '' : String(value).trim();
  if (!text || text.length < min) {
    errors.push({ field, message: `${field} is required` });
    return undefined;
  }
  if (text.length > max) {
    errors.push({ field, message: `${field} must be at most ${max} characters` });
    return undefined;
  }
  return text;
}

function asOptionalObject(value, field, errors) {
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value !== 'object' || Array.isArray(value)) {
    errors.push({ field, message: `${field} must be an object` });
    return undefined;
  }
  return value;
}

function asOptionalArray(value, field, errors) {
  if (value === undefined || value === null || value === '') return undefined;
  if (!Array.isArray(value)) {
    errors.push({ field, message: `${field} must be an array` });
    return undefined;
  }
  return value;
}

function validateCustomerId(params = {}) {
  const errors = [];
  const id = params.id ?? params.customerId;
  if (id == null || String(id).trim() === '') {
    errors.push({ field: 'id', message: 'customer id is required' });
  }
  if (errors.length) throw validationError(errors);
  return { id: String(id).trim() };
}

function validateNoteId(params = {}) {
  const errors = [];
  const noteId = params.noteId ?? params.id;
  if (noteId == null || String(noteId).trim() === '') {
    errors.push({ field: 'noteId', message: 'noteId is required' });
  }
  if (errors.length) throw validationError(errors);
  return { noteId: String(noteId).trim() };
}

function validateTagId(params = {}) {
  const errors = [];
  const tagId = params.tagId ?? params.id;
  if (tagId == null || String(tagId).trim() === '') {
    errors.push({ field: 'tagId', message: 'tagId is required' });
  }
  if (errors.length) throw validationError(errors);
  return { tagId: String(tagId).trim() };
}

function validateRelationshipId(params = {}) {
  const errors = [];
  const relationshipId = params.relationshipId ?? params.id;
  if (relationshipId == null || String(relationshipId).trim() === '') {
    errors.push({ field: 'relationshipId', message: 'relationshipId is required' });
  }
  if (errors.length) throw validationError(errors);
  return { relationshipId: String(relationshipId).trim() };
}

function validateCustomerCreate(body = {}) {
  const errors = [];
  const data = {};

  data.entityType = asOptionalEnum(body.entityType, CUSTOMER_ENTITY_TYPES, 'entityType', errors)
    || 'INDIVIDUAL';
  data.customerType = asOptionalEnum(body.customerType, CUSTOMER_TYPES, 'customerType', errors)
    || 'BUYER';
  data.firstName = asOptionalString(body.firstName, 'firstName', errors, { max: 128 });
  data.middleName = asOptionalString(body.middleName, 'middleName', errors, { max: 128 });
  data.lastName = asOptionalString(body.lastName, 'lastName', errors, { max: 128 });
  data.displayName = asOptionalString(body.displayName, 'displayName', errors, { max: 255 });
  data.organizationName = asOptionalString(body.organizationName, 'organizationName', errors, { max: 255 });
  data.primaryPhone = asOptionalString(body.primaryPhone, 'primaryPhone', errors, { max: 32 });
  data.secondaryPhone = asOptionalString(body.secondaryPhone, 'secondaryPhone', errors, { max: 32 });
  data.primaryEmail = asOptionalString(body.primaryEmail, 'primaryEmail', errors, { max: 255 });
  data.secondaryEmail = asOptionalString(body.secondaryEmail, 'secondaryEmail', errors, { max: 255 });
  data.dateOfBirth = body.dateOfBirth || undefined;
  data.gender = asOptionalString(body.gender, 'gender', errors, { max: 32 });
  data.nationality = asOptionalString(body.nationality, 'nationality', errors, { max: 64 });
  data.profilePhoto = asOptionalString(body.profilePhoto, 'profilePhoto', errors, { max: 512 });
  data.leadSource = asOptionalString(body.leadSource, 'leadSource', errors, { max: 128 });
  data.priority = asOptionalEnum(body.priority, CUSTOMER_PRIORITY_LEVELS, 'priority', errors);
  data.userId = asOptionalNumber(body.userId, 'userId', errors);
  data.customerNumber = asOptionalString(body.customerNumber, 'customerNumber', errors, { max: 64 });
  data.customerRef = asOptionalString(body.customerRef, 'customerRef', errors, { max: 64 });
  data.metadata = asOptionalObject(body.metadata, 'metadata', errors);
  data.attributes = asOptionalObject(body.attributes, 'attributes', errors);

  if (!data.displayName && !data.firstName && !data.lastName && !data.organizationName) {
    errors.push({
      field: 'displayName',
      message: 'displayName or name/organization fields are required',
    });
  }
  if (!data.primaryPhone && !data.primaryEmail) {
    errors.push({
      field: 'primaryPhone',
      message: 'primaryPhone or primaryEmail is required',
    });
  }

  if (errors.length) throw validationError(errors);
  return data;
}

/** Immutable / identity fields — rejected on PUT to prevent mass-assignment & lifecycle bypass. */
const CUSTOMER_UPDATE_IMMUTABLE_FIELDS = Object.freeze([
  'id',
  'uuid',
  'customerRef',
  'customerNumber',
  'version',
  'lifecycleStatus',
  'status',
  'deletedAt',
  'createdAt',
  'createdBy',
  'approvedBy',
  'approvedAt',
  'userId',
  'forceOverride',
]);

const CUSTOMER_UPDATE_ALLOWLIST = Object.freeze([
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
  'customerType',
  'entityType',
  'priority',
  'metadata',
  'reason',
]);

function validateCustomerUpdate(body = {}) {
  const errors = [];
  const data = {};

  for (const key of CUSTOMER_UPDATE_IMMUTABLE_FIELDS) {
    if (Object.prototype.hasOwnProperty.call(body || {}, key)) {
      errors.push({
        field: key,
        message: `${key} is immutable and cannot be updated via this endpoint`,
      });
    }
  }

  const keys = [
    'firstName', 'middleName', 'lastName', 'displayName', 'organizationName',
    'primaryPhone', 'secondaryPhone', 'primaryEmail', 'secondaryEmail',
    'dateOfBirth', 'gender', 'nationality', 'profilePhoto', 'leadSource',
  ];
  for (const key of keys) {
    if (body[key] !== undefined) {
      data[key] = body[key] == null ? null : String(body[key]).trim();
    }
  }
  if (body.customerType !== undefined) {
    data.customerType = asOptionalEnum(body.customerType, CUSTOMER_TYPES, 'customerType', errors);
  }
  if (body.entityType !== undefined) {
    data.entityType = asOptionalEnum(body.entityType, CUSTOMER_ENTITY_TYPES, 'entityType', errors);
  }
  if (body.priority !== undefined) {
    data.priority = asOptionalEnum(body.priority, CUSTOMER_PRIORITY_LEVELS, 'priority', errors);
  }
  if (body.metadata !== undefined) {
    data.metadata = asOptionalObject(body.metadata, 'metadata', errors);
  }
  if (body.reason !== undefined) {
    data.reason = asOptionalString(body.reason, 'reason', errors, { max: 2000 });
  }
  if (!Object.keys(data).length && !errors.length) {
    errors.push({ field: 'body', message: 'at least one field is required' });
  }
  if (errors.length) throw validationError(errors);
  return data;
}

function validateStatusPatch(body = {}) {
  const errors = [];
  const data = {
    lifecycleStatus: asOptionalEnum(
      body.lifecycleStatus || body.status,
      CUSTOMER_LIFECYCLE_STATUSES,
      'lifecycleStatus',
      errors
    ),
    reason: asOptionalString(body.reason, 'reason', errors, { max: 2000 }),
    forceOverride: asOptionalBoolean(body.forceOverride, 'forceOverride', errors) || false,
  };
  if (!data.lifecycleStatus) {
    errors.push({ field: 'lifecycleStatus', message: 'lifecycleStatus is required' });
  }
  if (errors.length) throw validationError(errors);
  return data;
}

function validateReasonBody(body = {}, { requireReason = false, action = 'action' } = {}) {
  const errors = [];
  const data = {
    reason: asOptionalString(body.reason, 'reason', errors, { max: 2000 }),
    forceOverride: asOptionalBoolean(body.forceOverride, 'forceOverride', errors) || false,
    skipKycCheck: asOptionalBoolean(body.skipKycCheck, 'skipKycCheck', errors),
    skipProfileCheck: asOptionalBoolean(body.skipProfileCheck, 'skipProfileCheck', errors),
  };
  if (requireReason && !data.reason) {
    errors.push({ field: 'reason', message: `reason is required for ${action}` });
  }
  if (errors.length) throw validationError(errors);
  return data;
}

function validateMergeBody(body = {}) {
  const errors = [];
  const data = {
    mergedCustomerId: body.mergedCustomerId != null
      ? String(body.mergedCustomerId).trim()
      : (body.secondaryCustomerId != null ? String(body.secondaryCustomerId).trim() : ''),
    reason: asRequiredString(body.reason, 'reason', errors, { max: 2000 }),
    forceOverride: asOptionalBoolean(body.forceOverride, 'forceOverride', errors) || false,
  };
  if (!data.mergedCustomerId) {
    errors.push({ field: 'mergedCustomerId', message: 'mergedCustomerId is required' });
  }
  if (errors.length) throw validationError(errors);
  return data;
}

function validateNoteCreate(body = {}) {
  const errors = [];
  const data = {
    title: asOptionalString(body.title, 'title', errors, { max: 255 }),
    body: asRequiredString(body.body, 'body', errors, { max: 20000 }),
    noteType: asOptionalEnum(body.noteType, CUSTOMER_NOTE_TYPES, 'noteType', errors),
    visibility: asOptionalEnum(body.visibility, CUSTOMER_NOTE_VISIBILITY, 'visibility', errors),
    isPinned: asOptionalBoolean(body.isPinned, 'isPinned', errors),
    metadata: asOptionalObject(body.metadata, 'metadata', errors),
  };
  if (errors.length) throw validationError(errors);
  return data;
}

function validateNoteUpdate(body = {}) {
  const errors = [];
  const data = {};
  if (body.title !== undefined) data.title = body.title == null ? null : String(body.title).trim();
  if (body.body !== undefined) data.body = asRequiredString(body.body, 'body', errors, { max: 20000 });
  if (body.noteType !== undefined) {
    data.noteType = asOptionalEnum(body.noteType, CUSTOMER_NOTE_TYPES, 'noteType', errors);
  }
  if (body.visibility !== undefined) {
    data.visibility = asOptionalEnum(body.visibility, CUSTOMER_NOTE_VISIBILITY, 'visibility', errors);
  }
  if (body.isPinned !== undefined) {
    data.isPinned = asOptionalBoolean(body.isPinned, 'isPinned', errors);
  }
  if (!Object.keys(data).length) {
    errors.push({ field: 'body', message: 'at least one field is required' });
  }
  if (errors.length) throw validationError(errors);
  return data;
}

function validateTagCreate(body = {}) {
  const errors = [];
  const data = {
    tagName: asRequiredString(body.tagName || body.name || body.tag, 'tagName', errors, { max: 128 }),
    color: asOptionalString(body.color, 'color', errors, { max: 32 }),
    description: asOptionalString(body.description, 'description', errors, { max: 2000 }),
  };
  if (errors.length) throw validationError(errors);
  return data;
}

function validatePreferencesUpdate(body = {}) {
  const errors = [];
  const data = {};
  if (body.preferredLanguage !== undefined) {
    data.preferredLanguage = body.preferredLanguage == null
      ? null
      : String(body.preferredLanguage).trim();
  }
  if (body.preferredLocations !== undefined) {
    data.preferredLocations = asOptionalArray(body.preferredLocations, 'preferredLocations', errors);
  }
  if (body.budgetMin !== undefined) data.budgetMin = asOptionalNumber(body.budgetMin, 'budgetMin', errors);
  if (body.budgetMax !== undefined) data.budgetMax = asOptionalNumber(body.budgetMax, 'budgetMax', errors);
  if (body.preferredPropertyType !== undefined) {
    data.preferredPropertyType = body.preferredPropertyType == null
      ? null
      : String(body.preferredPropertyType).trim();
  }
  if (body.preferredPropertyTypes !== undefined) {
    data.preferredPropertyTypes = asOptionalArray(
      body.preferredPropertyTypes,
      'preferredPropertyTypes',
      errors
    );
  }
  if (body.preferredPlotSizeMin !== undefined) {
    data.preferredPlotSizeMin = asOptionalNumber(body.preferredPlotSizeMin, 'preferredPlotSizeMin', errors);
  }
  if (body.preferredPlotSizeMax !== undefined) {
    data.preferredPlotSizeMax = asOptionalNumber(body.preferredPlotSizeMax, 'preferredPlotSizeMax', errors);
  }
  if (body.interestedVentureRefs !== undefined) {
    data.interestedVentureRefs = asOptionalArray(body.interestedVentureRefs, 'interestedVentureRefs', errors);
  }
  if (body.interestedLayoutRefs !== undefined) {
    data.interestedLayoutRefs = asOptionalArray(body.interestedLayoutRefs, 'interestedLayoutRefs', errors);
  }
  if (body.notificationPreferences !== undefined) {
    data.notificationPreferences = asOptionalObject(
      body.notificationPreferences,
      'notificationPreferences',
      errors
    );
  }
  if (!Object.keys(data).length) {
    errors.push({ field: 'body', message: 'at least one preference field is required' });
  }
  if (errors.length) throw validationError(errors);
  return data;
}

function validateCommunicationPreferencesUpdate(body = {}) {
  const errors = [];
  const data = {};
  if (body.preferredCommunicationMethod !== undefined) {
    data.preferredCommunicationMethod = asOptionalEnum(
      body.preferredCommunicationMethod,
      CUSTOMER_COMMUNICATION_METHODS,
      'preferredCommunicationMethod',
      errors
    );
  }
  if (body.preferredLanguage !== undefined) {
    data.preferredLanguage = body.preferredLanguage == null
      ? null
      : String(body.preferredLanguage).trim();
  }
  if (body.doNotContact !== undefined) {
    data.doNotContact = asOptionalBoolean(body.doNotContact, 'doNotContact', errors);
  }
  if (body.lastCallAt !== undefined) data.lastCallAt = body.lastCallAt;
  if (body.lastSmsAt !== undefined) data.lastSmsAt = body.lastSmsAt;
  if (body.lastEmailAt !== undefined) data.lastEmailAt = body.lastEmailAt;
  if (body.lastWhatsAppAt !== undefined) data.lastWhatsAppAt = body.lastWhatsAppAt;
  if (!Object.keys(data).length) {
    errors.push({ field: 'body', message: 'at least one communication field is required' });
  }
  if (errors.length) throw validationError(errors);
  return data;
}

function validateRelationshipCreate(body = {}) {
  const errors = [];
  const data = {
    relationshipType: asOptionalEnum(
      body.relationshipType,
      CUSTOMER_RELATIONSHIP_TYPES,
      'relationshipType',
      errors
    ),
    relatedCustomerId: asOptionalNumber(body.relatedCustomerId, 'relatedCustomerId', errors),
    relatedDisplayName: asOptionalString(body.relatedDisplayName, 'relatedDisplayName', errors, { max: 255 }),
    relatedPhone: asOptionalString(body.relatedPhone, 'relatedPhone', errors, { max: 32 }),
    relatedEmail: asOptionalString(body.relatedEmail, 'relatedEmail', errors, { max: 255 }),
    sharePercent: asOptionalNumber(body.sharePercent, 'sharePercent', errors),
    isPrimary: asOptionalBoolean(body.isPrimary, 'isPrimary', errors),
    effectiveFrom: body.effectiveFrom || undefined,
    effectiveTo: body.effectiveTo || undefined,
    remarks: asOptionalString(body.remarks, 'remarks', errors, { max: 2000 }),
    allowMultiple: asOptionalBoolean(body.allowMultiple, 'allowMultiple', errors) || false,
    metadata: asOptionalObject(body.metadata, 'metadata', errors),
  };
  if (!data.relationshipType) {
    errors.push({ field: 'relationshipType', message: 'relationshipType is required' });
  }
  if (!data.relatedCustomerId && !data.relatedDisplayName && !data.relatedPhone && !data.relatedEmail) {
    errors.push({
      field: 'relatedCustomerId',
      message: 'relatedCustomerId or related person snapshot is required',
    });
  }
  if (errors.length) throw validationError(errors);
  return data;
}

function validateRelationshipUpdate(body = {}) {
  const errors = [];
  const data = {};
  if (body.relationshipType !== undefined) {
    data.relationshipType = asOptionalEnum(
      body.relationshipType,
      CUSTOMER_RELATIONSHIP_TYPES,
      'relationshipType',
      errors
    );
  }
  if (body.relatedCustomerId !== undefined) {
    data.relatedCustomerId = body.relatedCustomerId == null
      ? null
      : asOptionalNumber(body.relatedCustomerId, 'relatedCustomerId', errors);
  }
  for (const key of ['relatedDisplayName', 'relatedPhone', 'relatedEmail', 'remarks']) {
    if (body[key] !== undefined) {
      data[key] = body[key] == null ? null : String(body[key]).trim();
    }
  }
  if (body.sharePercent !== undefined) {
    data.sharePercent = body.sharePercent == null
      ? null
      : asOptionalNumber(body.sharePercent, 'sharePercent', errors);
  }
  if (body.isPrimary !== undefined) {
    data.isPrimary = asOptionalBoolean(body.isPrimary, 'isPrimary', errors);
  }
  if (body.effectiveFrom !== undefined) data.effectiveFrom = body.effectiveFrom;
  if (body.effectiveTo !== undefined) data.effectiveTo = body.effectiveTo;
  if (body.allowMultiple !== undefined) {
    data.allowMultiple = asOptionalBoolean(body.allowMultiple, 'allowMultiple', errors);
  }
  if (!Object.keys(data).filter((k) => k !== 'allowMultiple').length) {
    errors.push({ field: 'body', message: 'at least one field is required' });
  }
  if (errors.length) throw validationError(errors);
  return data;
}

const CUSTOMER_SORT_FIELDS = Object.freeze([
  'createdAt',
  'updatedAt',
  'displayName',
  'customerNumber',
  'customerRef',
  'lifecycleStatus',
  'priority',
]);

function validateCustomerListQuery(query = {}) {
  const errors = [];
  const data = {
    customerRef: asOptionalString(query.customerRef, 'customerRef', errors, { max: 64 }),
    customerNumber: asOptionalString(query.customerNumber, 'customerNumber', errors, { max: 64 }),
    displayName: asOptionalString(query.displayName || query.name, 'displayName', errors, { max: 255 }),
    organizationName: asOptionalString(query.organizationName, 'organizationName', errors, { max: 255 }),
    primaryPhone: asOptionalString(query.primaryPhone || query.phone, 'primaryPhone', errors, { max: 32 }),
    primaryEmail: asOptionalString(query.primaryEmail || query.email, 'primaryEmail', errors, { max: 255 }),
    customerType: asOptionalEnum(query.customerType, CUSTOMER_TYPES, 'customerType', errors),
    entityType: asOptionalEnum(query.entityType, CUSTOMER_ENTITY_TYPES, 'entityType', errors),
    lifecycleStatus: asOptionalEnum(query.lifecycleStatus || query.status, CUSTOMER_LIFECYCLE_STATUSES, 'lifecycleStatus', errors),
    pan: asOptionalString(query.pan || query.PAN, 'pan', errors, { max: 128 }),
    aadhaar: asOptionalString(query.aadhaar || query.AADHAAR, 'aadhaar', errors, { max: 128 }),
    gst: asOptionalString(query.gst || query.GST, 'gst', errors, { max: 128 }),
    city: asOptionalString(query.city, 'city', errors, { max: 128 }),
    state: asOptionalString(query.state, 'state', errors, { max: 128 }),
    tags: asOptionalString(query.tags || query.tag, 'tags', errors, { max: 255 }),
    search: asOptionalString(query.search || query.q, 'search', errors, { max: 255 }),
    page: Math.max(1, Number(query.page) || 1),
    limit: Math.min(100, Math.max(1, Number(query.limit) || 20)),
    sort: CUSTOMER_SORT_FIELDS.includes(String(query.sort || ''))
      ? String(query.sort)
      : 'createdAt',
    order: String(query.order || 'DESC').toUpperCase() === 'ASC' ? 'ASC' : 'DESC',
  };

  // Normalize id type filters for KYC search
  if (data.pan) data.kycFilters = [...(data.kycFilters || []), { idType: 'PAN', idNumber: data.pan }];
  if (data.aadhaar) {
    data.kycFilters = [...(data.kycFilters || []), { idType: 'AADHAAR', idNumber: data.aadhaar }];
  }
  if (data.gst) data.kycFilters = [...(data.kycFilters || []), { idType: 'GST', idNumber: data.gst }];

  if (errors.length) throw validationError(errors);
  return data;
}

module.exports = {
  validationError,
  validateCustomerId,
  validateNoteId,
  validateTagId,
  validateRelationshipId,
  validateCustomerCreate,
  validateCustomerUpdate,
  validateStatusPatch,
  validateReasonBody,
  validateMergeBody,
  validateNoteCreate,
  validateNoteUpdate,
  validateTagCreate,
  validatePreferencesUpdate,
  validateCommunicationPreferencesUpdate,
  validateRelationshipCreate,
  validateRelationshipUpdate,
  validateCustomerListQuery,
  CUSTOMER_SORT_FIELDS,
  CUSTOMER_KYC_ID_TYPES,
  CUSTOMER_UPDATE_ALLOWLIST,
  CUSTOMER_UPDATE_IMMUTABLE_FIELDS,
};
