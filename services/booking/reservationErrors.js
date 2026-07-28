'use strict';

/**
 * Domain errors for the Reservation Engine.
 */

class ReservationError extends Error {
  /**
   * @param {string} message
   * @param {{ code?: string, status?: number, details?: object }} [options]
   */
  constructor(message, { code = 'RESERVATION_ERROR', status = 409, details = null } = {}) {
    super(message);
    this.name = 'ReservationError';
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

function reservationNotFound(identifier) {
  return new ReservationError(`Reservation not found: ${identifier}`, {
    code: 'RESERVATION_NOT_FOUND',
    status: 404,
    details: { identifier },
  });
}

function plotNotFound(identifier) {
  return new ReservationError(`Plot not found: ${identifier}`, {
    code: 'PLOT_NOT_FOUND',
    status: 404,
    details: { identifier },
  });
}

function plotNotAvailable(plotRef, status) {
  return new ReservationError(`Plot is not available for reservation: ${plotRef}`, {
    code: 'PLOT_NOT_AVAILABLE',
    status: 409,
    details: { plotRef, status },
  });
}

function plotDeleted(plotRef) {
  return new ReservationError(`Plot is soft-deleted and cannot be reserved: ${plotRef}`, {
    code: 'PLOT_DELETED',
    status: 409,
    details: { plotRef },
  });
}

function activeReservationExists(plotRef, reservationId) {
  return new ReservationError(`Plot already has an active reservation: ${plotRef}`, {
    code: 'ACTIVE_RESERVATION_EXISTS',
    status: 409,
    details: { plotRef, reservationId },
  });
}

function invalidReservationStatus(value) {
  return new ReservationError(`Invalid reservation status: ${value}`, {
    code: 'INVALID_RESERVATION_STATUS',
    status: 400,
    details: { value },
  });
}

function invalidReservationTransition(fromStatus, toStatus, allowed = []) {
  return new ReservationError(
    `Invalid reservation transition: ${fromStatus || 'null'} → ${toStatus}`,
    {
      code: 'INVALID_RESERVATION_TRANSITION',
      status: 409,
      details: { fromStatus, toStatus, allowed },
    }
  );
}

function reservationDeleted(reservationNumber) {
  return new ReservationError(
    `Reservation is soft-deleted: ${reservationNumber}`,
    {
      code: 'RESERVATION_DELETED',
      status: 409,
      details: { reservationNumber },
    }
  );
}

function customerNotFound(customerUserId) {
  return new ReservationError(`Customer user not found: ${customerUserId}`, {
    code: 'CUSTOMER_NOT_FOUND',
    status: 404,
    details: { customerUserId },
  });
}

function validationFailed(errors, message = 'Reservation validation failed.') {
  return new ReservationError(message, {
    code: 'RESERVATION_VALIDATION_ERROR',
    status: 400,
    details: { errors },
  });
}

function overrideReasonRequired() {
  return new ReservationError('Admin reservation override requires a non-empty reason', {
    code: 'RESERVATION_OVERRIDE_REASON_REQUIRED',
    status: 400,
  });
}

module.exports = {
  ReservationError,
  reservationNotFound,
  plotNotFound,
  plotNotAvailable,
  plotDeleted,
  activeReservationExists,
  invalidReservationStatus,
  invalidReservationTransition,
  reservationDeleted,
  customerNotFound,
  validationFailed,
  overrideReasonRequired,
};
