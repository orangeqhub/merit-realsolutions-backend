'use strict';

/**
 * Domain errors for the Payment Engine.
 */

class PaymentError extends Error {
  constructor(message, { code = 'PAYMENT_ERROR', status = 409, details = null, errors = null } = {}) {
    super(message);
    this.name = 'PaymentError';
    this.code = code;
    this.status = status;
    this.details = details;
    this.errors = errors;
  }
}

function paymentNotFound(identifier) {
  return new PaymentError(`Payment not found: ${identifier}`, {
    code: 'PAYMENT_NOT_FOUND',
    status: 404,
    details: { identifier },
  });
}

function paymentDeleted(paymentNumber) {
  return new PaymentError(`Payment is soft-deleted: ${paymentNumber}`, {
    code: 'PAYMENT_DELETED',
    status: 409,
    details: { paymentNumber },
  });
}

function invalidPaymentStatus(value) {
  return new PaymentError(`Invalid payment status: ${value}`, {
    code: 'INVALID_PAYMENT_STATUS',
    status: 400,
    details: { value },
  });
}

function invalidPaymentTransition(fromStatus, toStatus, allowed = []) {
  return new PaymentError(
    `Invalid payment transition: ${fromStatus || 'null'} → ${toStatus}`,
    {
      code: 'INVALID_PAYMENT_TRANSITION',
      status: 409,
      details: { fromStatus, toStatus, allowed },
    }
  );
}

function bookingNotFound(identifier) {
  return new PaymentError(`Booking not found for payment: ${identifier}`, {
    code: 'BOOKING_NOT_FOUND',
    status: 404,
    details: { identifier },
  });
}

function bookingNotActive(bookingNumber, status) {
  return new PaymentError(`Booking is not active for payment: ${bookingNumber}`, {
    code: 'BOOKING_NOT_ACTIVE',
    status: 409,
    details: { bookingNumber, status },
  });
}

function duplicatePaymentNumber(paymentNumber) {
  return new PaymentError(`Payment number already exists: ${paymentNumber}`, {
    code: 'DUPLICATE_PAYMENT_NUMBER',
    status: 409,
    details: { paymentNumber },
  });
}

function overrideReasonRequired() {
  return new PaymentError('Override reason is required for forced payment transitions.', {
    code: 'OVERRIDE_REASON_REQUIRED',
    status: 400,
  });
}

function reasonRequired(action = 'this action') {
  return new PaymentError(`Reason is required for ${action}.`, {
    code: 'REASON_REQUIRED',
    status: 400,
  });
}

function validationFailed(errors, message = 'Payment validation failed.') {
  return new PaymentError(message, {
    code: 'VALIDATION_ERROR',
    status: 400,
    errors,
  });
}

function alreadyPosted(paymentNumber) {
  return new PaymentError(`Payment already posted: ${paymentNumber}`, {
    code: 'PAYMENT_ALREADY_POSTED',
    status: 409,
    details: { paymentNumber },
  });
}

function reversalInvalid(reason, details = {}) {
  return new PaymentError(`Payment cannot be reversed: ${reason}`, {
    code: 'PAYMENT_REVERSAL_INVALID',
    status: 409,
    details,
  });
}

module.exports = {
  PaymentError,
  paymentNotFound,
  paymentDeleted,
  invalidPaymentStatus,
  invalidPaymentTransition,
  bookingNotFound,
  bookingNotActive,
  duplicatePaymentNumber,
  overrideReasonRequired,
  reasonRequired,
  validationFailed,
  alreadyPosted,
  reversalInvalid,
};
