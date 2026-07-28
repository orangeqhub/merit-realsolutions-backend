'use strict';

/**
 * Payment Module API validation (M6).
 * Input shaping only — lifecycle rules stay in the engines.
 */

const {
  PAYMENT_ENGINE_STATUSES,
  PAYMENT_MODULE_METHODS,
  RECEIPT_STATUSES,
  ALLOCATION_TYPES,
} = require('../../constants/paymentModule');

function validationError(errors, message = 'Validation failed.') {
  const error = new Error(message);
  error.name = 'PaymentApiValidationError';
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

function asOptionalDate(value, field, errors) {
  if (value === undefined || value === null || value === '') return undefined;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) {
    errors.push({ field, message: `${field} must be a valid date` });
    return undefined;
  }
  return d;
}

function validatePaymentId(params = {}) {
  const errors = [];
  const id = params.id ?? params.paymentId;
  if (id == null || String(id).trim() === '') {
    errors.push({ field: 'id', message: 'payment id is required' });
  }
  if (errors.length) throw validationError(errors);
  return { id: String(id).trim() };
}

function validateReceiptId(params = {}) {
  const errors = [];
  const id = params.id ?? params.receiptId;
  if (id == null || String(id).trim() === '') {
    errors.push({ field: 'id', message: 'receipt id is required' });
  }
  if (errors.length) throw validationError(errors);
  return { id: String(id).trim() };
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

function validatePaymentCreate(body = {}) {
  const errors = [];
  const data = {};

  data.bookingId = asOptionalNumber(body.bookingId, 'bookingId', errors);
  data.bookingNumber = body.bookingNumber != null ? String(body.bookingNumber).trim() : undefined;
  if (!data.bookingId && !data.bookingNumber) {
    errors.push({ field: 'bookingId', message: 'bookingId or bookingNumber is required' });
  }

  data.amount = asOptionalNumber(body.amount ?? body.receivedAmount, 'amount', errors);
  if (data.amount == null) {
    errors.push({ field: 'amount', message: 'amount is required' });
  } else if (!(data.amount > 0)) {
    errors.push({ field: 'amount', message: 'amount must be greater than 0' });
  }

  data.paymentMethod = asOptionalEnum(
    body.paymentMethod,
    PAYMENT_MODULE_METHODS,
    'paymentMethod',
    errors
  ) || 'CASH';

  data.expectedAmount = asOptionalNumber(body.expectedAmount, 'expectedAmount', errors);
  data.receivedAmount = asOptionalNumber(body.receivedAmount, 'receivedAmount', errors);
  data.currency = body.currency != null ? String(body.currency).trim() || 'INR' : 'INR';
  data.referenceNumber = body.referenceNumber != null
    ? String(body.referenceNumber).trim() || null
    : (body.paymentReference != null ? String(body.paymentReference).trim() || null : null);
  data.paymentReference = data.referenceNumber;
  data.remarks = body.remarks != null ? String(body.remarks) : null;
  data.receiptType = body.receiptType != null ? String(body.receiptType).trim() || null : null;
  data.customerId = asOptionalNumber(body.customerId, 'customerId', errors);
  data.paymentNumber = body.paymentNumber != null ? String(body.paymentNumber).trim() || null : null;
  data.metadata = body.metadata && typeof body.metadata === 'object' ? body.metadata : {};

  if (['CHEQUE', 'DEMAND_DRAFT', 'BANK_TRANSFER', 'UPI'].includes(data.paymentMethod)
    && !data.referenceNumber) {
    errors.push({
      field: 'referenceNumber',
      message: `referenceNumber is required for ${data.paymentMethod}`,
    });
  }

  if (errors.length) throw validationError(errors);
  return data;
}

function validatePaymentUpdate(body = {}) {
  const errors = [];
  const data = {};

  if (body.remarks !== undefined) {
    data.remarks = body.remarks == null ? null : String(body.remarks);
  }
  if (body.referenceNumber !== undefined || body.paymentReference !== undefined) {
    const ref = body.referenceNumber !== undefined ? body.referenceNumber : body.paymentReference;
    data.referenceNumber = ref == null ? null : String(ref).trim() || null;
    data.paymentReference = data.referenceNumber;
  }
  if (body.paymentMethod !== undefined) {
    data.paymentMethod = asOptionalEnum(
      body.paymentMethod,
      PAYMENT_MODULE_METHODS,
      'paymentMethod',
      errors
    );
  }
  if (body.receiptType !== undefined) {
    data.receiptType = body.receiptType == null ? null : String(body.receiptType).trim() || null;
  }
  if (body.expectedAmount !== undefined) {
    data.expectedAmount = asOptionalNumber(body.expectedAmount, 'expectedAmount', errors);
  }
  if (body.receivedAmount !== undefined) {
    data.receivedAmount = asOptionalNumber(body.receivedAmount, 'receivedAmount', errors);
  }
  if (body.metadata !== undefined) {
    if (body.metadata != null && typeof body.metadata !== 'object') {
      errors.push({ field: 'metadata', message: 'metadata must be an object' });
    } else {
      data.metadata = body.metadata || {};
    }
  }

  if (body.status !== undefined || body.paymentStatus !== undefined || body.toStatus !== undefined) {
    errors.push({
      field: 'status',
      message: 'Use lifecycle endpoints for status changes',
    });
  }
  if (body.amount !== undefined) {
    errors.push({
      field: 'amount',
      message: 'amount is immutable after create; void/reverse instead',
    });
  }

  if (Object.keys(data).length === 0 && errors.length === 0) {
    errors.push({ field: 'body', message: 'At least one updatable field is required' });
  }
  if (errors.length) throw validationError(errors);
  return data;
}

function validateReasonBody(body = {}, action = 'this action', { requireReason = true } = {}) {
  const errors = [];
  const data = {
    reason: body.reason != null ? String(body.reason).trim() || null : null,
    forceOverride: Boolean(body.forceOverride),
  };
  if (requireReason && !data.reason) {
    errors.push({ field: 'reason', message: `reason is required for ${action}` });
  }
  if (data.forceOverride && !data.reason) {
    errors.push({ field: 'reason', message: 'reason is required when forceOverride is true' });
  }
  if (errors.length) throw validationError(errors);
  return data;
}

function validateSubmitVerification(body = {}) {
  return {
    reason: body.reason != null ? String(body.reason).trim() || 'Submitted for verification' : 'Submitted for verification',
    forceOverride: Boolean(body.forceOverride),
  };
}

function validateVerify(body = {}) {
  const errors = [];
  const data = {
    reason: body.reason != null ? String(body.reason).trim() || 'Payment verified' : 'Payment verified',
    verificationNotes: body.verificationNotes != null ? String(body.verificationNotes) : null,
    verifiedAmount: asOptionalNumber(body.verifiedAmount, 'verifiedAmount', errors),
    forceOverride: Boolean(body.forceOverride),
  };
  if (data.verifiedAmount != null && !(data.verifiedAmount > 0)) {
    errors.push({ field: 'verifiedAmount', message: 'verifiedAmount must be greater than 0' });
  }
  if (errors.length) throw validationError(errors);
  return data;
}

function validateApprove(body = {}) {
  return {
    reason: body.reason != null ? String(body.reason).trim() || null : null,
    forceOverride: Boolean(body.forceOverride),
  };
}

function validatePost(body = {}) {
  return {
    reason: body.reason != null ? String(body.reason).trim() || 'Payment posted' : 'Payment posted',
    forceOverride: Boolean(body.forceOverride),
    settle: body.settle === false ? false : true,
    allocate: body.allocate === false
      ? false
      : (body.allocate && typeof body.allocate === 'object' ? body.allocate : { mode: 'FIFO' }),
  };
}

function validateReject(body = {}) {
  return validateReasonBody(body, 'rejection', { requireReason: true });
}

function validateVoid(body = {}) {
  return validateReasonBody(body, 'void', { requireReason: true });
}

function validateReverse(body = {}) {
  return validateReasonBody(body, 'reversal', { requireReason: true });
}

function validateReceiptVoid(body = {}) {
  return validateReasonBody(body, 'receipt void', { requireReason: true });
}

function validateScheduleCreate(body = {}) {
  const errors = [];
  const data = {
    totalAmount: asOptionalNumber(body.totalAmount, 'totalAmount', errors),
    advanceAmount: asOptionalNumber(body.advanceAmount, 'advanceAmount', errors) ?? 0,
    installmentCount: asOptionalNumber(body.installmentCount, 'installmentCount', errors) ?? 0,
    includeFinal: Boolean(body.includeFinal),
    startDate: body.startDate || null,
    intervalDays: asOptionalNumber(body.intervalDays, 'intervalDays', errors) ?? 30,
    currency: body.currency != null ? String(body.currency).trim() || 'INR' : 'INR',
    scheduleNumber: body.scheduleNumber != null ? String(body.scheduleNumber).trim() || null : null,
    dualWriteLegacy: body.dualWriteLegacy !== false,
    lines: Array.isArray(body.lines) ? body.lines : null,
    metadata: body.metadata && typeof body.metadata === 'object' ? body.metadata : {},
  };

  if (!data.lines && !(data.totalAmount > 0)) {
    errors.push({ field: 'totalAmount', message: 'totalAmount must be greater than 0' });
  }
  if (data.advanceAmount < 0) {
    errors.push({ field: 'advanceAmount', message: 'advanceAmount cannot be negative' });
  }
  if (data.installmentCount < 0) {
    errors.push({ field: 'installmentCount', message: 'installmentCount cannot be negative' });
  }
  if (errors.length) throw validationError(errors);
  return data;
}

function validateAllocate(body = {}) {
  const errors = [];
  const mode = asOptionalEnum(
    body.mode || body.allocationMode || 'FIFO',
    ['FIFO', 'MANUAL'],
    'mode',
    errors
  ) || 'FIFO';
  const data = {
    mode,
    amount: asOptionalNumber(body.amount, 'amount', errors),
    lines: Array.isArray(body.lines) ? body.lines : [],
    metadata: body.metadata && typeof body.metadata === 'object' ? body.metadata : {},
  };
  if (mode === 'MANUAL' && (!data.lines || !data.lines.length)) {
    errors.push({ field: 'lines', message: 'lines are required for MANUAL allocation' });
  }
  if (data.amount != null && !(data.amount > 0)) {
    errors.push({ field: 'amount', message: 'amount must be greater than 0' });
  }
  if (errors.length) throw validationError(errors);
  return data;
}

function validateReallocate(body = {}) {
  const data = validateAllocate(body);
  const errors = [];
  data.reason = body.reason != null ? String(body.reason).trim() || null : null;
  if (!data.reason) {
    errors.push({ field: 'reason', message: 'reason is required for reallocation' });
  }
  if (errors.length) throw validationError(errors);
  return data;
}

function validatePaymentListQuery(query = {}) {
  const errors = [];
  const page = Math.max(1, Number(query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(query.limit) || 20));
  const sortRaw = String(query.sort || 'createdAt').trim();
  const allowedSort = new Set([
    'createdAt', 'updatedAt', 'paymentNumber', 'amount', 'paymentStatus',
    'status', 'paymentMethod', 'postedAt', 'paidAt',
  ]);
  const sort = allowedSort.has(sortRaw) ? sortRaw : 'createdAt';
  const order = String(query.order || 'DESC').trim().toUpperCase() === 'ASC' ? 'ASC' : 'DESC';

  const data = {
    page,
    limit,
    sort,
    order,
    paymentStatus: asOptionalEnum(query.paymentStatus, PAYMENT_ENGINE_STATUSES, 'paymentStatus', errors),
    paymentMethod: asOptionalEnum(query.paymentMethod, PAYMENT_MODULE_METHODS, 'paymentMethod', errors),
    bookingId: asOptionalNumber(query.bookingId, 'bookingId', errors),
    customerId: asOptionalNumber(query.customerId, 'customerId', errors),
    search: query.search != null ? String(query.search).trim() || undefined : undefined,
    dateFrom: asOptionalDate(query.dateFrom, 'dateFrom', errors),
    dateTo: asOptionalDate(query.dateTo, 'dateTo', errors),
  };
  if (errors.length) throw validationError(errors);
  return data;
}

function validateReceiptListQuery(query = {}) {
  const errors = [];
  const page = Math.max(1, Number(query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(query.limit) || 20));
  const sortRaw = String(query.sort || 'createdAt').trim();
  const allowedSort = new Set(['createdAt', 'updatedAt', 'receiptNumber', 'receiptDate', 'receiptStatus']);
  const sort = allowedSort.has(sortRaw) ? sortRaw : 'createdAt';
  const order = String(query.order || 'DESC').trim().toUpperCase() === 'ASC' ? 'ASC' : 'DESC';

  const data = {
    page,
    limit,
    sort,
    order,
    receiptStatus: asOptionalEnum(query.receiptStatus, RECEIPT_STATUSES, 'receiptStatus', errors),
    paymentId: asOptionalNumber(query.paymentId, 'paymentId', errors),
    bookingId: asOptionalNumber(query.bookingId, 'bookingId', errors),
    search: query.search != null ? String(query.search).trim() || undefined : undefined,
    dateFrom: asOptionalDate(query.dateFrom, 'dateFrom', errors),
    dateTo: asOptionalDate(query.dateTo, 'dateTo', errors),
  };
  if (errors.length) throw validationError(errors);
  return data;
}

module.exports = {
  validationError,
  validatePaymentId,
  validateReceiptId,
  validateBookingId,
  validatePaymentCreate,
  validatePaymentUpdate,
  validateSubmitVerification,
  validateVerify,
  validateApprove,
  validatePost,
  validateReject,
  validateVoid,
  validateReverse,
  validateReceiptVoid,
  validateScheduleCreate,
  validateAllocate,
  validateReallocate,
  validatePaymentListQuery,
  validateReceiptListQuery,
  ALLOCATION_TYPES,
};
