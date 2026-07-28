'use strict';

/**
 * Booking Module API validation (M6).
 * Input shaping only — lifecycle rules stay in the engines.
 */

const {
  BOOKING_ENGINE_STATUSES,
  BOOKING_PARTY_ROLES,
  BOOKING_DOCUMENT_TYPES,
  BOOKING_NOTE_TYPES,
  DEFAULT_PARTY_ROLE,
  DEFAULT_DOCUMENT_TYPE,
  DEFAULT_NOTE_TYPE,
} = require('../../constants/bookingModule');

function validationError(errors, message = 'Validation failed.') {
  const error = new Error(message);
  error.name = 'BookingApiValidationError';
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
  const upper = String(value).trim().toUpperCase();
  const match = allowed.find((item) => String(item).toUpperCase() === upper);
  if (!match) {
    errors.push({ field, message: `${field} must be one of: ${allowed.join(', ')}` });
    return undefined;
  }
  return match;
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

function validateReservationCreate(body = {}) {
  const errors = [];
  const data = {};

  data.plotId = asOptionalNumber(body.plotId, 'plotId', errors);
  data.plotRef = body.plotRef != null ? String(body.plotRef).trim() : undefined;
  if (!data.plotId && !data.plotRef) {
    errors.push({ field: 'plotRef', message: 'plotId or plotRef is required' });
  }

  data.customerName = asRequiredString(body.customerName, 'customerName', errors, { max: 255 });
  data.mobile = asRequiredString(body.mobile, 'mobile', errors, { max: 32 });
  data.email = body.email != null ? String(body.email).trim() || null : null;
  data.tokenAmount = asOptionalNumber(body.tokenAmount, 'tokenAmount', errors);
  if (data.tokenAmount != null && data.tokenAmount < 0) {
    errors.push({ field: 'tokenAmount', message: 'tokenAmount must be >= 0' });
  }
  data.reservationDate = body.reservationDate || undefined;
  data.expiryDate = body.expiryDate || undefined;
  data.holdDays = asOptionalNumber(body.holdDays, 'holdDays', errors);
  data.graceDays = asOptionalNumber(body.graceDays, 'graceDays', errors);
  data.assigneeUserId = asOptionalNumber(body.assigneeUserId, 'assigneeUserId', errors);
  data.customerUserId = asOptionalNumber(body.customerUserId, 'customerUserId', errors);
  data.source = body.source != null ? String(body.source).trim() : 'ADMIN';
  data.autoApprove = asOptionalBoolean(body.autoApprove ?? body.autoActivate, 'autoApprove', errors) || false;
  data.autoActivate = data.autoApprove;
  data.metadata = body.metadata && typeof body.metadata === 'object' ? body.metadata : {};

  if (errors.length) throw validationError(errors);
  return data;
}

function validateReservationId(params = {}) {
  const errors = [];
  const id = params.id ?? params.reservationId;
  if (id == null || String(id).trim() === '') {
    errors.push({ field: 'id', message: 'reservation id is required' });
  }
  if (errors.length) throw validationError(errors);
  return { id: String(id).trim() };
}

function validateReservationApprove(body = {}) {
  const errors = [];
  const data = {
    reason: body.reason != null ? String(body.reason).trim() || null : 'Reservation approved',
    forceOverride: Boolean(body.forceOverride),
  };
  if (data.forceOverride && !String(body.reason || '').trim()) {
    errors.push({ field: 'reason', message: 'reason is required when forceOverride is true' });
  }
  if (errors.length) throw validationError(errors);
  return data;
}

function validateReservationExtend(body = {}) {
  const errors = [];
  const data = {
    days: asOptionalNumber(body.days, 'days', errors),
    expiryDate: body.expiryDate || undefined,
    reason: body.reason != null ? String(body.reason).trim() || null : 'Reservation extended',
  };
  if (data.days == null && !data.expiryDate) {
    data.days = 7;
  }
  if (data.days != null && data.days <= 0) {
    errors.push({ field: 'days', message: 'days must be a positive number' });
  }
  if (errors.length) throw validationError(errors);
  return data;
}

function validateReservationCancel(body = {}) {
  return {
    reason: body.reason != null ? String(body.reason).trim() || 'Cancelled' : 'Cancelled',
    forceOverride: Boolean(body.forceOverride),
  };
}

function validateReservationRelease(body = {}) {
  return {
    reason: body.reason != null ? String(body.reason).trim() || 'Released' : 'Released',
    forceOverride: Boolean(body.forceOverride),
  };
}

function validateReservationExpire(body = {}) {
  return {
    reason: body.reason != null ? String(body.reason).trim() || 'Expired' : 'Expired',
    forceOverride: Boolean(body.forceOverride),
  };
}

function validateConversion(body = {}) {
  const errors = [];
  const reservationId = body.reservationId ?? body.reservationNumber ?? body.id;
  if (reservationId == null || String(reservationId).trim() === '') {
    errors.push({ field: 'reservationId', message: 'reservationId is required' });
  }
  const data = {
    reservationId: reservationId != null ? String(reservationId).trim() : undefined,
    agreementValue: asOptionalNumber(body.agreementValue, 'agreementValue', errors),
    advancePaid: asOptionalNumber(body.advancePaid, 'advancePaid', errors) ?? 0,
    comments: body.comments != null ? String(body.comments) : null,
    draft: Boolean(body.draft),
    source: body.source,
    metadata: body.metadata && typeof body.metadata === 'object' ? body.metadata : {},
  };
  if (data.agreementValue != null && data.agreementValue < 0) {
    errors.push({ field: 'agreementValue', message: 'agreementValue must be >= 0' });
  }
  if (data.advancePaid < 0) {
    errors.push({ field: 'advancePaid', message: 'advancePaid must be >= 0' });
  }
  if (errors.length) throw validationError(errors);
  return data;
}

function validateBookingId(params = {}) {
  const errors = [];
  const id = params.bookingId ?? params.id;
  if (id == null || String(id).trim() === '') {
    errors.push({ field: 'bookingId', message: 'bookingId is required' });
  }
  if (errors.length) throw validationError(errors);
  return { bookingId: String(id).trim() };
}

function validateBookingUpdate(body = {}) {
  const errors = [];
  const data = {};
  if (body.customerName !== undefined) {
    data.customerName = asRequiredString(body.customerName, 'customerName', errors, { max: 255 });
  }
  if (body.mobile !== undefined) {
    data.mobile = asRequiredString(body.mobile, 'mobile', errors, { max: 32 });
  }
  if (body.email !== undefined) {
    data.email = body.email == null ? null : String(body.email).trim() || null;
  }
  if (body.comments !== undefined) {
    data.comments = body.comments == null ? null : String(body.comments);
  }
  if (body.assigneeUserId !== undefined) {
    data.assigneeUserId = asOptionalNumber(body.assigneeUserId, 'assigneeUserId', errors);
  }
  if (body.metadata !== undefined) {
    if (body.metadata != null && typeof body.metadata !== 'object') {
      errors.push({ field: 'metadata', message: 'metadata must be an object' });
    } else {
      data.metadata = body.metadata || {};
    }
  }
  // Reject lifecycle fields — must use status endpoints
  if (body.status !== undefined || body.bookingStatus !== undefined || body.toStatus !== undefined) {
    errors.push({
      field: 'status',
      message: 'Use POST /:bookingId/status for lifecycle changes',
    });
  }
  if (Object.keys(data).length === 0 && errors.length === 0) {
    errors.push({ field: 'body', message: 'At least one updatable field is required' });
  }
  if (errors.length) throw validationError(errors);
  return data;
}

function validateBookingStatusChange(body = {}) {
  const errors = [];
  const toStatus = asOptionalEnum(
    body.toStatus ?? body.status ?? body.bookingStatus,
    BOOKING_ENGINE_STATUSES,
    'toStatus',
    errors
  );
  if (!toStatus) {
    errors.push({ field: 'toStatus', message: 'toStatus is required' });
  }
  const data = {
    toStatus,
    reason: body.reason != null ? String(body.reason).trim() || null : null,
    forceOverride: Boolean(body.forceOverride),
  };
  if (data.forceOverride && !data.reason) {
    errors.push({ field: 'reason', message: 'reason is required when forceOverride is true' });
  }
  if (errors.length) throw validationError(errors);
  return data;
}

function validateBookingCancel(body = {}) {
  return {
    reason: body.reason != null ? String(body.reason).trim() || 'Booking cancelled' : 'Booking cancelled',
    forceOverride: Boolean(body.forceOverride),
  };
}

function validateBookingTransfer(body = {}) {
  const errors = [];
  const data = {
    customerName: asRequiredString(body.customerName, 'customerName', errors, { max: 255 }),
    mobile: asRequiredString(body.mobile, 'mobile', errors, { max: 32 }),
    email: body.email != null ? String(body.email).trim() || null : null,
    customerUserId: asOptionalNumber(body.customerUserId, 'customerUserId', errors),
    reason: asRequiredString(body.reason, 'reason', errors, { max: 1000 }),
    forceOverride: Boolean(body.forceOverride),
  };
  if (errors.length) throw validationError(errors);
  return data;
}

function validateBookingReopen(body = {}) {
  const errors = [];
  const data = {
    reason: asRequiredString(body.reason, 'reason', errors, { max: 1000 }) || 'Booking reopened',
    forceOverride: Boolean(body.forceOverride),
  };
  if (errors.length) throw validationError(errors);
  return data;
}

function validatePartyCreate(body = {}) {
  const errors = [];
  const data = {
    role: asOptionalEnum(body.role, BOOKING_PARTY_ROLES, 'role', errors) || DEFAULT_PARTY_ROLE,
    displayName: asRequiredString(body.displayName || body.customerName, 'displayName', errors, { max: 255 }),
    mobile: body.mobile != null ? String(body.mobile).trim() || null : null,
    email: body.email != null ? String(body.email).trim() || null : null,
    userId: asOptionalNumber(body.userId ?? body.customerUserId, 'userId', errors),
    sharePercent: asOptionalNumber(body.sharePercent, 'sharePercent', errors),
    isPrimary: asOptionalBoolean(body.isPrimary, 'isPrimary', errors) || false,
    notes: body.notes != null ? String(body.notes) : null,
    metadata: body.metadata && typeof body.metadata === 'object' ? body.metadata : {},
  };
  if (errors.length) throw validationError(errors);
  return data;
}

function validateDocumentCreate(body = {}) {
  const errors = [];
  const data = {
    documentType: asOptionalEnum(body.documentType, BOOKING_DOCUMENT_TYPES, 'documentType', errors)
      || DEFAULT_DOCUMENT_TYPE,
    title: asRequiredString(body.title, 'title', errors, { max: 255 }),
    fileUrl: asRequiredString(body.fileUrl || body.url, 'fileUrl', errors, { max: 2000 }),
    mimeType: body.mimeType != null ? String(body.mimeType).trim() || null : null,
    fileSizeBytes: asOptionalNumber(body.fileSizeBytes, 'fileSizeBytes', errors),
    version: asOptionalNumber(body.version, 'version', errors) || 1,
    isPrimary: asOptionalBoolean(body.isPrimary, 'isPrimary', errors) || false,
    visibleToCustomer: asOptionalBoolean(body.visibleToCustomer, 'visibleToCustomer', errors) || false,
    metadata: body.metadata && typeof body.metadata === 'object' ? body.metadata : {},
  };
  if (errors.length) throw validationError(errors);
  return data;
}

function validateNoteCreate(body = {}) {
  const errors = [];
  const data = {
    noteType: asOptionalEnum(body.noteType, BOOKING_NOTE_TYPES, 'noteType', errors) || DEFAULT_NOTE_TYPE,
    title: body.title != null ? String(body.title).trim() || null : null,
    body: asRequiredString(body.body || body.note || body.text, 'body', errors, { max: 10000 }),
    isPinned: asOptionalBoolean(body.isPinned, 'isPinned', errors) || false,
    visibleToCustomer: asOptionalBoolean(body.visibleToCustomer, 'visibleToCustomer', errors) || false,
    metadata: body.metadata && typeof body.metadata === 'object' ? body.metadata : {},
  };
  if (errors.length) throw validationError(errors);
  return data;
}

function validateBookingListQuery(query = {}) {
  const errors = [];
  const page = Math.max(1, Number(query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(query.limit) || 20));
  const sortRaw = String(query.sort || 'createdAt').trim();
  const allowedSort = new Set([
    'createdAt', 'updatedAt', 'bookingNumber', 'status', 'bookingStatus', 'propertyPrice', 'totalPaid',
  ]);
  const sort = allowedSort.has(sortRaw) ? sortRaw : 'createdAt';
  const order = String(query.order || 'DESC').trim().toUpperCase() === 'ASC' ? 'ASC' : 'DESC';

  const data = {
    page,
    limit,
    sort,
    order,
    status: query.status ? String(query.status).trim().toUpperCase() : undefined,
    bookingStatus: query.bookingStatus
      ? String(query.bookingStatus).trim().toUpperCase()
      : undefined,
    reservationStatus: query.reservationStatus
      ? String(query.reservationStatus).trim().toUpperCase()
      : undefined,
    customerId: asOptionalNumber(query.customerId ?? query.customerUserId, 'customerId', errors),
    plotId: asOptionalNumber(query.plotId, 'plotId', errors),
    search: query.search != null ? String(query.search).trim() || undefined : undefined,
  };
  if (errors.length) throw validationError(errors);
  return data;
}

module.exports = {
  validationError,
  validateReservationCreate,
  validateReservationId,
  validateReservationApprove,
  validateReservationExtend,
  validateReservationCancel,
  validateReservationRelease,
  validateReservationExpire,
  validateConversion,
  validateBookingId,
  validateBookingUpdate,
  validateBookingStatusChange,
  validateBookingCancel,
  validateBookingTransfer,
  validateBookingReopen,
  validatePartyCreate,
  validateDocumentCreate,
  validateNoteCreate,
  validateBookingListQuery,
};
