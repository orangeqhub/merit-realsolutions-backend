'use strict';

/**
 * Reservation Engine input / domain validators (no workflows).
 */

const { Op } = require('sequelize');
const { User, PlotReservation } = require('../../models');
const plotLifecycleService = require('../plotSalesEngine/plotLifecycleService');
const { PLOT_STATUS } = require('../plotSalesEngine/constants');
const {
  ACTIVE_RESERVATION_ENGINE_STATUSES,
} = require('../../constants/bookingModule');
const {
  validationFailed,
  plotNotFound,
  plotDeleted,
  plotNotAvailable,
  activeReservationExists,
  customerNotFound,
  reservationNotFound,
  reservationDeleted,
} = require('./reservationErrors');
const { normalizeEngineStatus } = require('./reservationTransitions');
const { computeExpiryDate, computeGraceEndsAt, normalizeSource } = require('./reservationPolicies');

function collectCreateErrors(payload = {}) {
  const errors = [];
  const customerName = String(payload.customerName || '').trim();
  const mobile = String(payload.mobile || '').trim();
  if (!payload.plotId && !payload.plotRef) {
    errors.push({ field: 'plotRef', message: 'plotId or plotRef is required' });
  }
  if (!customerName) {
    errors.push({ field: 'customerName', message: 'customerName is required' });
  }
  if (!mobile) {
    errors.push({ field: 'mobile', message: 'mobile is required' });
  }
  if (payload.tokenAmount != null && payload.tokenAmount !== '') {
    const amount = Number(payload.tokenAmount);
    if (!Number.isFinite(amount) || amount < 0) {
      errors.push({ field: 'tokenAmount', message: 'tokenAmount must be a non-negative number' });
    }
  }
  if (payload.expiryDate && Number.isNaN(new Date(payload.expiryDate).getTime())) {
    errors.push({ field: 'expiryDate', message: 'expiryDate must be a valid date' });
  }
  if (payload.reservationDate && Number.isNaN(new Date(payload.reservationDate).getTime())) {
    errors.push({ field: 'reservationDate', message: 'reservationDate must be a valid date' });
  }
  return errors;
}

function assertCreatePayload(payload = {}) {
  const errors = collectCreateErrors(payload);
  if (errors.length) throw validationFailed(errors);
  return {
    plotId: payload.plotId || null,
    plotRef: payload.plotRef ? String(payload.plotRef).trim() : null,
    customerName: String(payload.customerName).trim(),
    mobile: String(payload.mobile).trim(),
    email: payload.email != null ? String(payload.email).trim() || null : null,
    tokenAmount: payload.tokenAmount != null ? Number(payload.tokenAmount) : 0,
    reservationDate: payload.reservationDate || new Date().toISOString().slice(0, 10),
    expiryDate: computeExpiryDate({
      reservationDate: payload.reservationDate,
      expiryDate: payload.expiryDate,
      holdDays: payload.holdDays,
    }),
    graceEndsAt: null, // filled after expiry known
    graceDays: payload.graceDays,
    assigneeUserId: payload.assigneeUserId ?? null,
    customerUserId: payload.customerUserId ?? null,
    source: normalizeSource(payload.source),
    autoActivate: Boolean(payload.autoActivate || payload.autoApprove),
    metadata: payload.metadata && typeof payload.metadata === 'object' ? payload.metadata : {},
    requireCustomer: Boolean(payload.requireCustomer),
  };
}

async function loadPlotOrThrow({ plotId, plotRef }, transaction) {
  let plot = null;
  try {
    plot = plotId
      ? await plotLifecycleService.findPlotById(plotId, transaction)
      : await plotLifecycleService.findPlotByRef(plotRef, transaction);
  } catch (error) {
    if (error.status === 404) throw plotNotFound(plotId || plotRef);
    throw error;
  }
  if (plot.isDeleted) throw plotDeleted(plot.plotRef);
  return plot;
}

function assertPlotReservable(plot) {
  if (plot.isDeleted) throw plotDeleted(plot.plotRef);
  const status = plot.status || plot.lifecycleStatus;
  try {
    plotLifecycleService.assertAvailable(plot);
  } catch (error) {
    throw plotNotAvailable(plot.plotRef, status);
  }
  // Extra guard when lifecycle is AVAILABLE but legacy status drifted
  const legacy = plot.status;
  if (legacy && legacy !== PLOT_STATUS.AVAILABLE) {
    throw plotNotAvailable(plot.plotRef, legacy);
  }
}

async function assertNoActiveReservation(plotId, transaction, { excludeId = null } = {}) {
  const where = {
    plotId,
    isDeleted: { [Op.or]: [false, null] },
    [Op.or]: [
      { reservationStatus: { [Op.in]: [...ACTIVE_RESERVATION_ENGINE_STATUSES] } },
      {
        status: { [Op.in]: ['PENDING_APPROVAL', 'ACTIVE', 'APPROVED'] },
        reservationStatus: { [Op.is]: null },
      },
    ],
  };
  if (excludeId != null) where.id = { [Op.ne]: excludeId };

  const existing = await PlotReservation.findOne({ where, transaction });
  if (existing) {
    throw activeReservationExists(existing.plotRef, existing.id);
  }
}

async function assertCustomerRef(customerUserId, { requireCustomer = false } = {}) {
  if (customerUserId == null || customerUserId === '') {
    if (requireCustomer) {
      throw validationFailed([{ field: 'customerUserId', message: 'customerUserId is required' }]);
    }
    return null;
  }
  const user = await User.findByPk(customerUserId);
  if (!user) throw customerNotFound(customerUserId);
  return user;
}

async function loadReservationOrThrow(idOrNumber, transaction, { includeDeleted = false } = {}) {
  const raw = String(idOrNumber || '').trim();
  if (!raw) throw reservationNotFound(idOrNumber);

  let reservation = null;
  if (/^\d+$/.test(raw)) {
    reservation = await PlotReservation.findByPk(Number(raw), { transaction });
  } else {
    reservation = await PlotReservation.findOne({
      where: { reservationNumber: raw },
      transaction,
    });
  }

  if (!reservation) throw reservationNotFound(idOrNumber);
  if (!includeDeleted && reservation.isDeleted) {
    throw reservationDeleted(reservation.reservationNumber);
  }
  return reservation;
}

function withGrace(payload) {
  const expiryDate = payload.expiryDate;
  const graceEndsAt = computeGraceEndsAt({
    expiryDate,
    graceDays: payload.graceDays,
  });
  return { ...payload, expiryDate, graceEndsAt };
}

function assertExtendPayload(payload = {}) {
  const errors = [];
  if (payload.expiryDate && Number.isNaN(new Date(payload.expiryDate).getTime())) {
    errors.push({ field: 'expiryDate', message: 'expiryDate must be a valid date' });
  }
  if (payload.days != null && (!Number.isFinite(Number(payload.days)) || Number(payload.days) <= 0)) {
    errors.push({ field: 'days', message: 'days must be a positive number' });
  }
  if (errors.length) throw validationFailed(errors);
  return payload;
}

module.exports = {
  collectCreateErrors,
  assertCreatePayload,
  loadPlotOrThrow,
  assertPlotReservable,
  assertNoActiveReservation,
  assertCustomerRef,
  loadReservationOrThrow,
  withGrace,
  assertExtendPayload,
  normalizeEngineStatus,
};
