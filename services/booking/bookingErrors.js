'use strict';

/**
 * Domain errors for the Booking Engine.
 */

class BookingError extends Error {
  constructor(message, { code = 'BOOKING_ERROR', status = 409, details = null } = {}) {
    super(message);
    this.name = 'BookingError';
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

function bookingNotFound(identifier) {
  return new BookingError(`Booking not found: ${identifier}`, {
    code: 'BOOKING_NOT_FOUND',
    status: 404,
    details: { identifier },
  });
}

function bookingDeleted(bookingNumber) {
  return new BookingError(`Booking is soft-deleted: ${bookingNumber}`, {
    code: 'BOOKING_DELETED',
    status: 409,
    details: { bookingNumber },
  });
}

function invalidBookingStatus(value) {
  return new BookingError(`Invalid booking status: ${value}`, {
    code: 'INVALID_BOOKING_STATUS',
    status: 400,
    details: { value },
  });
}

function invalidBookingTransition(fromStatus, toStatus, allowed = []) {
  return new BookingError(
    `Invalid booking transition: ${fromStatus || 'null'} → ${toStatus}`,
    {
      code: 'INVALID_BOOKING_TRANSITION',
      status: 409,
      details: { fromStatus, toStatus, allowed },
    }
  );
}

function reservationNotConvertible(reason, details = {}) {
  return new BookingError(`Reservation cannot be converted: ${reason}`, {
    code: 'RESERVATION_NOT_CONVERTIBLE',
    status: 409,
    details,
  });
}

function reservationAlreadyConverted(reservationNumber, bookingId) {
  return new BookingError(
    `Reservation already converted: ${reservationNumber}`,
    {
      code: 'RESERVATION_ALREADY_CONVERTED',
      status: 409,
      details: { reservationNumber, bookingId },
    }
  );
}

function plotNotReserved(plotRef, status) {
  return new BookingError(`Plot is not reserved for conversion: ${plotRef}`, {
    code: 'PLOT_NOT_RESERVED',
    status: 409,
    details: { plotRef, status },
  });
}

function validationFailed(errors, message = 'Booking validation failed.') {
  return new BookingError(message, {
    code: 'BOOKING_VALIDATION_ERROR',
    status: 400,
    details: { errors },
  });
}

function overrideReasonRequired() {
  return new BookingError('Admin booking override requires a non-empty reason', {
    code: 'BOOKING_OVERRIDE_REASON_REQUIRED',
    status: 400,
  });
}

function transferInvalid(message, details = {}) {
  return new BookingError(message, {
    code: 'BOOKING_TRANSFER_INVALID',
    status: 409,
    details,
  });
}

module.exports = {
  BookingError,
  bookingNotFound,
  bookingDeleted,
  invalidBookingStatus,
  invalidBookingTransition,
  reservationNotConvertible,
  reservationAlreadyConverted,
  plotNotReserved,
  validationFailed,
  overrideReasonRequired,
  transferInvalid,
};
