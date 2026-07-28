'use strict';

/**
 * Booking Engine validators (no workflows).
 */

const { Op } = require('sequelize');
const {
  Booking,
  PlotReservation,
  User,
} = require('../../models');
const plotLifecycleService = require('../plotSalesEngine/plotLifecycleService');
const { PLOT_STATUS } = require('../plotSalesEngine/constants');
const {
  resolveCurrentEngineStatus: resolveReservationStatus,
} = require('./reservationTransitions');
const { isReservationExpired } = require('../../utils/bookingDomainHelpers');
const {
  bookingNotFound,
  bookingDeleted,
  validationFailed,
  reservationNotConvertible,
  reservationAlreadyConverted,
  plotNotReserved,
} = require('./bookingErrors');

function assertConvertPayload(payload = {}) {
  const errors = [];
  if (payload.agreementValue != null && payload.agreementValue !== '') {
    const n = Number(payload.agreementValue);
    if (!Number.isFinite(n) || n < 0) {
      errors.push({ field: 'agreementValue', message: 'agreementValue must be a non-negative number' });
    }
  }
  if (payload.advancePaid != null && payload.advancePaid !== '') {
    const n = Number(payload.advancePaid);
    if (!Number.isFinite(n) || n < 0) {
      errors.push({ field: 'advancePaid', message: 'advancePaid must be a non-negative number' });
    }
  }
  if (errors.length) throw validationFailed(errors);
  return {
    agreementValue: payload.agreementValue,
    advancePaid: payload.advancePaid != null ? Number(payload.advancePaid) : 0,
    comments: payload.comments != null ? String(payload.comments) : null,
    draft: Boolean(payload.draft),
    source: payload.source,
    metadata: payload.metadata && typeof payload.metadata === 'object' ? payload.metadata : {},
  };
}

async function loadBookingOrThrow(idOrNumber, transaction, { includeDeleted = false } = {}) {
  const raw = String(idOrNumber || '').trim();
  if (!raw) throw bookingNotFound(idOrNumber);

  let booking = null;
  if (/^\d+$/.test(raw)) {
    booking = await Booking.findByPk(Number(raw), { transaction });
  } else {
    booking = await Booking.findOne({
      where: {
        [Op.or]: [
          { bookingNumber: raw },
          { bookingReference: raw },
          { uuid: raw },
        ],
      },
      transaction,
    });
  }

  if (!booking) throw bookingNotFound(idOrNumber);
  if (!includeDeleted && booking.isDeleted) {
    throw bookingDeleted(booking.bookingNumber);
  }
  return booking;
}

function assertReservationConvertible(reservation) {
  if (!reservation) {
    throw reservationNotConvertible('reservation missing');
  }
  if (reservation.isDeleted) {
    throw reservationNotConvertible('reservation soft-deleted', {
      reservationNumber: reservation.reservationNumber,
    });
  }

  const status = resolveReservationStatus(reservation);
  if (status === 'CONVERTED' || reservation.bookingId) {
    throw reservationAlreadyConverted(
      reservation.reservationNumber,
      reservation.bookingId
    );
  }
  if (['CANCELLED', 'RELEASED', 'EXPIRED'].includes(status)) {
    throw reservationNotConvertible(`status is ${status}`, {
      reservationNumber: reservation.reservationNumber,
      status,
    });
  }
  if (!['ACTIVE', 'GRACE_PERIOD'].includes(status)) {
    // CREATED (pending) is not convertible per M4
    throw reservationNotConvertible(`status must be ACTIVE (got ${status})`, {
      reservationNumber: reservation.reservationNumber,
      status,
    });
  }
  if (isReservationExpired(reservation)) {
    throw reservationNotConvertible('reservation expired', {
      reservationNumber: reservation.reservationNumber,
    });
  }
}

async function assertPlotReservedForReservation(reservation, transaction) {
  const plot = await plotLifecycleService.findPlotById(reservation.plotId, transaction);
  if (plot.isDeleted) {
    throw reservationNotConvertible('plot soft-deleted', { plotRef: plot.plotRef });
  }

  const isReserved = (plot.status || '') === PLOT_STATUS.RESERVED
    || String(plot.lifecycleStatus || '').toUpperCase() === 'RESERVED';
  if (!isReserved) {
    throw plotNotReserved(plot.plotRef, plot.status || plot.lifecycleStatus);
  }

  if (
    plot.activeReservationId != null
    && Number(plot.activeReservationId) !== Number(reservation.id)
  ) {
    throw reservationNotConvertible('plot reserved by another reservation', {
      plotRef: plot.plotRef,
      activeReservationId: plot.activeReservationId,
      reservationId: reservation.id,
    });
  }

  return plot;
}

async function assertCustomerOptional(customerUserId) {
  if (customerUserId == null || customerUserId === '') return null;
  const user = await User.findByPk(customerUserId);
  if (!user) {
    throw validationFailed([
      { field: 'customerUserId', message: `Customer not found: ${customerUserId}` },
    ]);
  }
  return user;
}

function assertTransferPayload(payload = {}) {
  const errors = [];
  const customerName = String(payload.customerName || '').trim();
  const mobile = String(payload.mobile || '').trim();
  if (!customerName) errors.push({ field: 'customerName', message: 'customerName is required' });
  if (!mobile) errors.push({ field: 'mobile', message: 'mobile is required' });
  if (errors.length) throw validationFailed(errors);
  return {
    customerName,
    mobile,
    email: payload.email != null ? String(payload.email).trim() || null : null,
    customerUserId: payload.customerUserId ?? null,
    reason: payload.reason != null ? String(payload.reason).trim() : 'Booking transferred',
  };
}

module.exports = {
  assertConvertPayload,
  loadBookingOrThrow,
  assertReservationConvertible,
  assertPlotReservedForReservation,
  assertCustomerOptional,
  assertTransferPayload,
};
