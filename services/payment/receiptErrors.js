'use strict';

/**
 * Domain errors for Receipt & Installment Engine.
 */

class ReceiptError extends Error {
  constructor(message, { code = 'RECEIPT_ERROR', status = 409, details = null, errors = null } = {}) {
    super(message);
    this.name = 'ReceiptError';
    this.code = code;
    this.status = status;
    this.details = details;
    this.errors = errors;
  }
}

function receiptNotFound(identifier) {
  return new ReceiptError(`Receipt not found: ${identifier}`, {
    code: 'RECEIPT_NOT_FOUND',
    status: 404,
    details: { identifier },
  });
}

function receiptNotIssued(receiptNumber, status) {
  return new ReceiptError(`Receipt is not ISSUED: ${receiptNumber}`, {
    code: 'RECEIPT_NOT_ISSUED',
    status: 409,
    details: { receiptNumber, status },
  });
}

function receiptImmutable(receiptNumber, field) {
  return new ReceiptError(`Receipt contents are immutable: ${receiptNumber}`, {
    code: 'RECEIPT_IMMUTABLE',
    status: 409,
    details: { receiptNumber, field },
  });
}

function paymentNotPosted(paymentNumber, status) {
  return new ReceiptError(`Payment must be POSTED to issue a receipt: ${paymentNumber}`, {
    code: 'PAYMENT_NOT_POSTED',
    status: 409,
    details: { paymentNumber, status },
  });
}

function receiptAlreadyIssued(paymentNumber, receiptNumber) {
  return new ReceiptError(`Active receipt already exists for payment: ${paymentNumber}`, {
    code: 'RECEIPT_ALREADY_ISSUED',
    status: 409,
    details: { paymentNumber, receiptNumber },
  });
}

function scheduleNotFound(identifier) {
  return new ReceiptError(`Installment schedule not found: ${identifier}`, {
    code: 'SCHEDULE_NOT_FOUND',
    status: 404,
    details: { identifier },
  });
}

function scheduleExists(bookingId, scheduleNumber) {
  return new ReceiptError(`Installment schedule already exists for booking: ${bookingId}`, {
    code: 'SCHEDULE_EXISTS',
    status: 409,
    details: { bookingId, scheduleNumber },
  });
}

function installmentNotFound(identifier) {
  return new ReceiptError(`Installment not found: ${identifier}`, {
    code: 'INSTALLMENT_NOT_FOUND',
    status: 404,
    details: { identifier },
  });
}

function allocationInvalid(reason, details = {}) {
  return new ReceiptError(`Allocation invalid: ${reason}`, {
    code: 'ALLOCATION_INVALID',
    status: 409,
    details,
  });
}

function reasonRequired(action = 'this action') {
  return new ReceiptError(`Reason is required for ${action}.`, {
    code: 'REASON_REQUIRED',
    status: 400,
  });
}

function validationFailed(errors, message = 'Receipt/installment validation failed.') {
  return new ReceiptError(message, {
    code: 'VALIDATION_ERROR',
    status: 400,
    errors,
  });
}

function bookingNotFound(identifier) {
  return new ReceiptError(`Booking not found: ${identifier}`, {
    code: 'BOOKING_NOT_FOUND',
    status: 404,
    details: { identifier },
  });
}

module.exports = {
  ReceiptError,
  receiptNotFound,
  receiptNotIssued,
  receiptImmutable,
  paymentNotPosted,
  receiptAlreadyIssued,
  scheduleNotFound,
  scheduleExists,
  installmentNotFound,
  allocationInvalid,
  reasonRequired,
  validationFailed,
  bookingNotFound,
};
