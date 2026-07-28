'use strict';

/**
 * Receipt & Installment Engine validators (no workflows).
 */

const { Op } = require('sequelize');
const {
  Payment,
  PaymentReceipt,
  InstallmentSchedule,
  Installment,
  Booking,
} = require('../../models');
const {
  validationFailed,
  receiptNotFound,
  scheduleNotFound,
  installmentNotFound,
  bookingNotFound,
  paymentNotPosted,
  reasonRequired,
} = require('./receiptErrors');
const { resolveCurrentEngineStatus } = require('./paymentTransitions');
const { paymentNotFound, paymentDeleted } = require('./paymentErrors');
const { roundMoney } = require('./paymentPolicies');

function assertReason(reason, action) {
  const text = reason == null ? '' : String(reason).trim();
  if (!text) throw reasonRequired(action);
  return text;
}

async function loadPaymentOrThrow(idOrNumber, transaction, { includeDeleted = false } = {}) {
  const raw = String(idOrNumber || '').trim();
  if (!raw) throw paymentNotFound(idOrNumber);

  let payment = null;
  if (/^\d+$/.test(raw)) {
    payment = await Payment.findByPk(Number(raw), { transaction, paranoid: !includeDeleted });
  } else {
    payment = await Payment.findOne({
      where: {
        [Op.or]: [
          { paymentNumber: raw },
          { uuid: raw },
          { receiptNumber: raw },
        ],
      },
      transaction,
      paranoid: !includeDeleted,
    });
  }

  if (!payment) throw paymentNotFound(idOrNumber);
  if (!includeDeleted && (payment.isDeleted || payment.deletedAt)) {
    throw paymentDeleted(payment.paymentNumber);
  }
  return payment;
}

function assertPaymentPosted(payment) {
  const status = resolveCurrentEngineStatus(payment);
  if (status !== 'POSTED') {
    throw paymentNotPosted(payment.paymentNumber, status);
  }
}

async function loadBookingOrThrow(idOrNumber, transaction) {
  let booking = null;
  if (idOrNumber == null) throw bookingNotFound(idOrNumber);
  if (/^\d+$/.test(String(idOrNumber))) {
    booking = await Booking.findByPk(Number(idOrNumber), { transaction });
  } else {
    booking = await Booking.findOne({
      where: {
        [Op.or]: [
          { bookingNumber: String(idOrNumber) },
          { bookingReference: String(idOrNumber) },
        ],
      },
      transaction,
    });
  }
  if (!booking || booking.isDeleted) throw bookingNotFound(idOrNumber);
  return booking;
}

async function loadReceiptOrThrow(idOrNumber, transaction) {
  const raw = String(idOrNumber || '').trim();
  if (!raw) throw receiptNotFound(idOrNumber);

  let receipt = null;
  if (/^\d+$/.test(raw)) {
    receipt = await PaymentReceipt.findByPk(Number(raw), { transaction });
  } else {
    receipt = await PaymentReceipt.findOne({
      where: {
        [Op.or]: [
          { receiptNumber: raw },
          { uuid: raw },
        ],
      },
      transaction,
    });
  }
  if (!receipt) throw receiptNotFound(idOrNumber);
  return receipt;
}

async function loadScheduleOrThrow(idOrNumber, transaction) {
  const raw = String(idOrNumber || '').trim();
  if (!raw) throw scheduleNotFound(idOrNumber);

  let schedule = null;
  if (/^\d+$/.test(raw)) {
    schedule = await InstallmentSchedule.findByPk(Number(raw), { transaction });
  } else {
    schedule = await InstallmentSchedule.findOne({
      where: {
        [Op.or]: [
          { scheduleNumber: raw },
          { uuid: raw },
        ],
      },
      transaction,
    });
  }
  if (!schedule || schedule.isDeleted) throw scheduleNotFound(idOrNumber);
  return schedule;
}

async function loadInstallmentOrThrow(id, transaction) {
  const installment = await Installment.findByPk(Number(id), { transaction });
  if (!installment || installment.isDeleted) throw installmentNotFound(id);
  return installment;
}

function assertSchedulePayload(payload = {}) {
  const errors = [];
  if (!payload.bookingId && !payload.bookingNumber) {
    errors.push({ field: 'bookingId', message: 'bookingId or bookingNumber is required' });
  }

  const hasCustom = Array.isArray(payload.lines) && payload.lines.length > 0;
  const totalAmount = roundMoney(payload.totalAmount ?? 0);
  if (!hasCustom && !(totalAmount > 0)) {
    errors.push({ field: 'totalAmount', message: 'totalAmount must be greater than 0' });
  }

  if (payload.advanceAmount != null && Number(payload.advanceAmount) < 0) {
    errors.push({ field: 'advanceAmount', message: 'advanceAmount cannot be negative' });
  }

  if (payload.installmentCount != null && Number(payload.installmentCount) < 0) {
    errors.push({ field: 'installmentCount', message: 'installmentCount cannot be negative' });
  }

  if (errors.length) throw validationFailed(errors);

  return {
    bookingId: payload.bookingId || null,
    bookingNumber: payload.bookingNumber ? String(payload.bookingNumber).trim() : null,
    totalAmount,
    advanceAmount: roundMoney(payload.advanceAmount ?? 0),
    installmentCount: Number(payload.installmentCount ?? 0) || 0,
    includeFinal: Boolean(payload.includeFinal),
    startDate: payload.startDate || null,
    intervalDays: Number(payload.intervalDays) > 0 ? Number(payload.intervalDays) : 30,
    currency: payload.currency || 'INR',
    scheduleNumber: payload.scheduleNumber ? String(payload.scheduleNumber).trim() : null,
    lines: hasCustom ? payload.lines : null,
    dualWriteLegacy: payload.dualWriteLegacy !== false,
    metadata: payload.metadata && typeof payload.metadata === 'object' ? payload.metadata : {},
  };
}

function assertAllocatePayload(payload = {}) {
  const errors = [];
  const mode = String(payload.mode || payload.allocationMode || 'FIFO').trim().toUpperCase();
  if (!['FIFO', 'MANUAL'].includes(mode)) {
    errors.push({ field: 'mode', message: 'mode must be FIFO or MANUAL' });
  }
  if (mode === 'MANUAL') {
    if (!Array.isArray(payload.lines) || !payload.lines.length) {
      errors.push({ field: 'lines', message: 'lines are required for MANUAL allocation' });
    }
  }
  if (errors.length) throw validationFailed(errors);

  return {
    mode,
    lines: Array.isArray(payload.lines) ? payload.lines : [],
    amount: payload.amount != null ? roundMoney(payload.amount) : null,
    metadata: payload.metadata && typeof payload.metadata === 'object' ? payload.metadata : {},
  };
}

module.exports = {
  assertReason,
  loadPaymentOrThrow,
  assertPaymentPosted,
  loadBookingOrThrow,
  loadReceiptOrThrow,
  loadScheduleOrThrow,
  loadInstallmentOrThrow,
  assertSchedulePayload,
  assertAllocatePayload,
};
