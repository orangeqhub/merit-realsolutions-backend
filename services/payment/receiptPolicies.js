'use strict';

/**
 * Receipt policies — snapshots, numbering, immutability helpers.
 * No persistence workflows.
 */

const { DEFAULT_CURRENCY } = require('../../constants/paymentModule');
const { roundMoney, normalizePaymentMethod } = require('../../utils/paymentDomainHelpers');
const { resolveCurrentEngineStatus } = require('./paymentTransitions');

function resolvePaymentMoney(payment) {
  const plain = typeof payment?.get === 'function' ? payment.get({ plain: true }) : (payment || {});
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

function buildBookingSnapshot(booking) {
  const plain = typeof booking?.get === 'function' ? booking.get({ plain: true }) : (booking || {});
  return {
    bookingId: plain.id || null,
    bookingNumber: plain.bookingNumber || null,
    bookingReference: plain.bookingReference || null,
    bookingStatus: plain.bookingStatus || plain.status || null,
    plotRef: plain.plotRef || null,
    plotNumber: plain.plotNumber || null,
    layoutRef: plain.layoutRef || null,
    ventureRef: plain.ventureRef || null,
    propertyPrice: plain.propertyPrice != null ? Number(plain.propertyPrice) : null,
    totalAmount: plain.totalAmount != null ? Number(plain.totalAmount) : null,
    totalPaid: plain.totalPaid != null ? Number(plain.totalPaid) : null,
    remainingBalance: plain.remainingBalance != null ? Number(plain.remainingBalance) : null,
    currency: plain.currency || DEFAULT_CURRENCY,
  };
}

function buildCustomerSnapshot(booking, payment) {
  const bookingPlain = typeof booking?.get === 'function'
    ? booking.get({ plain: true })
    : (booking || {});
  const paymentPlain = typeof payment?.get === 'function'
    ? payment.get({ plain: true })
    : (payment || {});
  return {
    customerId: paymentPlain.customerId || bookingPlain.customerUserId || null,
    customerName: bookingPlain.customerName || null,
    customerMobile: bookingPlain.mobile || bookingPlain.customerMobile || null,
    customerEmail: bookingPlain.email || bookingPlain.customerEmail || null,
  };
}

function buildPaymentSnapshot(payment) {
  const plain = typeof payment?.get === 'function' ? payment.get({ plain: true }) : (payment || {});
  const amount = resolvePaymentMoney(plain);
  return {
    paymentId: plain.id || null,
    paymentNumber: plain.paymentNumber || null,
    paymentStatus: resolveCurrentEngineStatus(plain),
    legacyStatus: plain.status || null,
    amount,
    currency: plain.currency || DEFAULT_CURRENCY,
    paymentMethod: normalizePaymentMethod(plain.paymentMethod),
    referenceNumber: plain.referenceNumber || plain.paymentReference || null,
    receiptType: plain.receiptType || null,
    postedAt: plain.postedAt || null,
    paidAt: plain.paidAt || null,
  };
}

/**
 * Receipt content fields that must never change after issue.
 */
const IMMUTABLE_RECEIPT_FIELDS = Object.freeze([
  'receiptNumber',
  'receiptDate',
  'bookingSnapshot',
  'customerSnapshot',
  'paymentSnapshot',
  'paymentId',
]);

function assertReceiptImmutableUpdate(existing, updates = {}) {
  const { receiptImmutable } = require('./receiptErrors');
  for (const field of IMMUTABLE_RECEIPT_FIELDS) {
    if (Object.prototype.hasOwnProperty.call(updates, field) && updates[field] !== undefined) {
      throw receiptImmutable(existing.receiptNumber, field);
    }
  }
}

module.exports = {
  resolvePaymentMoney,
  buildBookingSnapshot,
  buildCustomerSnapshot,
  buildPaymentSnapshot,
  IMMUTABLE_RECEIPT_FIELDS,
  assertReceiptImmutableUpdate,
};
