'use strict';

/**
 * Payment Engine input / domain validators (no workflows).
 */

const { Op } = require('sequelize');
const { Payment, Booking } = require('../../models');
const {
  validationFailed,
  paymentNotFound,
  paymentDeleted,
  bookingNotFound,
  bookingNotActive,
  duplicatePaymentNumber,
} = require('./paymentErrors');
const {
  normalizeMethod,
  validateReferenceForMethod,
  resolveCreateAmounts,
  roundMoney,
} = require('./paymentPolicies');
const { resolveCurrentEngineStatus } = require('./paymentTransitions');
const {
  normalizePaymentStatus,
} = require('../../utils/paymentDomainHelpers');
const {
  resolveCurrentEngineStatus: resolveBookingStatus,
} = require('../booking/bookingTransitions');

const ACTIVE_BOOKING_STATUSES = Object.freeze([
  'DRAFT',
  'CONFIRMED',
  'PARTIALLY_PAID',
  'FULLY_PAID',
  'READY_FOR_REGISTRATION',
  'REOPENED',
]);

function assertCreatePayload(payload = {}) {
  const errors = [];
  if (!payload.bookingId && !payload.bookingNumber) {
    errors.push({ field: 'bookingId', message: 'bookingId or bookingNumber is required' });
  }

  const method = normalizeMethod(payload.paymentMethod);
  if (!method) {
    errors.push({
      field: 'paymentMethod',
      message: 'paymentMethod must be a supported offline method',
    });
  }

  const amounts = resolveCreateAmounts(payload);
  if (!(amounts.amount > 0)) {
    errors.push({ field: 'amount', message: 'amount must be greater than 0' });
  }

  const referenceNumber = payload.referenceNumber != null
    ? String(payload.referenceNumber).trim()
    : (payload.paymentReference != null ? String(payload.paymentReference).trim() : '');

  if (method) {
    const refCheck = validateReferenceForMethod(method, referenceNumber);
    if (!refCheck.ok) {
      errors.push({ field: 'referenceNumber', message: refCheck.message });
    }
  }

  if (errors.length) throw validationFailed(errors);

  return {
    bookingId: payload.bookingId || null,
    bookingNumber: payload.bookingNumber ? String(payload.bookingNumber).trim() : null,
    paymentMethod: method,
    amount: amounts.amount,
    expectedAmount: amounts.expectedAmount,
    receivedAmount: amounts.receivedAmount,
    currency: payload.currency || 'INR',
    referenceNumber: referenceNumber || null,
    remarks: payload.remarks != null ? String(payload.remarks) : null,
    receiptType: payload.receiptType || null,
    customerId: payload.customerId ?? null,
    paymentNumber: payload.paymentNumber ? String(payload.paymentNumber).trim() : null,
    metadata: payload.metadata && typeof payload.metadata === 'object' ? payload.metadata : {},
  };
}

async function loadBookingForPayment(payload, transaction) {
  let booking = null;
  if (payload.bookingId) {
    booking = await Booking.findByPk(Number(payload.bookingId), { transaction });
  } else if (payload.bookingNumber) {
    booking = await Booking.findOne({
      where: {
        [Op.or]: [
          { bookingNumber: payload.bookingNumber },
          { bookingReference: payload.bookingNumber },
        ],
      },
      transaction,
    });
  }
  if (!booking || booking.isDeleted) {
    throw bookingNotFound(payload.bookingId || payload.bookingNumber);
  }
  return booking;
}

function assertBookingActiveForPayment(booking) {
  const status = resolveBookingStatus(booking);
  if (!ACTIVE_BOOKING_STATUSES.includes(status)) {
    throw bookingNotActive(booking.bookingNumber, status);
  }
}

async function assertPaymentNumberAvailable(paymentNumber, transaction, { excludeId = null } = {}) {
  if (!paymentNumber) return;
  const where = { paymentNumber };
  if (excludeId) where.id = { [Op.ne]: excludeId };
  const existing = await Payment.findOne({ where, transaction });
  if (existing) throw duplicatePaymentNumber(paymentNumber);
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

function assertReason(reason, action) {
  const text = reason == null ? '' : String(reason).trim();
  if (!text) {
    const { reasonRequired } = require('./paymentErrors');
    throw reasonRequired(action);
  }
  return text;
}

function resolvePaymentAmount(payment) {
  const plain = typeof payment.get === 'function' ? payment.get({ plain: true }) : payment;
  const candidates = [
    plain.verifiedAmount,
    plain.receivedAmount,
    plain.amount,
    plain.expectedAmount,
  ];
  for (const value of candidates) {
    if (value != null && Number(value) > 0) return roundMoney(value);
  }
  return 0;
}

module.exports = {
  ACTIVE_BOOKING_STATUSES,
  assertCreatePayload,
  loadBookingForPayment,
  assertBookingActiveForPayment,
  assertPaymentNumberAvailable,
  loadPaymentOrThrow,
  assertReason,
  resolvePaymentAmount,
  resolveCurrentEngineStatus,
  normalizePaymentStatus,
};
