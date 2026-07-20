'use strict';

const bookingRepository = require('../repositories/bookingRepository');
const paymentRepository = require('../repositories/paymentRepository');
const propertyRepository = require('../repositories/propertyRepository');

const PAYABLE_BOOKING_STATUSES = ['RESERVED', 'PARTIALLY_PAID', 'PAYMENT_PENDING'];

const BLOCKED_BOOKING_STATUSES = [
  'CANCELLED',
  'EXPIRED',
  'COMPLETED',
  'FULLY_PAID',
  'REGISTRATION_PENDING',
  'SOLD',
  'REGISTERED',
];

function roundMoney(value) {
  return Number(Number(value || 0).toFixed(2));
}

function isApprovedPayment(status) {
  return status === 'SUCCESS' || status === 'APPROVED';
}

function sumApprovedPayments(payments = []) {
  return roundMoney(
    payments
      .filter((p) => isApprovedPayment(p.status))
      .reduce((sum, p) => sum + Number(p.amount || 0), 0)
  );
}

function derivePaymentStatus(payments = [], booking = null) {
  const approvedTotal = sumApprovedPayments(payments);
  const propertyPrice = roundMoney(booking?.propertyPrice || booking?.totalAmount || 0);
  const hasPending = payments.some((p) => ['PENDING_APPROVAL', 'INITIATED'].includes(p.status));

  if (propertyPrice > 0 && approvedTotal >= propertyPrice) return 'FULLY_PAID';
  if (approvedTotal > 0) return 'PARTIALLY_PAID';
  if (hasPending) return 'PAYMENT_PENDING';

  const latest = payments
    .slice()
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))[0];
  if (!latest) return 'NONE';
  if (latest.status === 'SUCCESS') return 'APPROVED';
  if (latest.status === 'REJECTED') return 'REJECTED';
  return latest.status;
}

function deriveReservationStatus(booking, property = null) {
  if (booking.status === 'CANCELLED') return 'CANCELLED';
  if (booking.status === 'EXPIRED') return 'EXPIRED';
  if (property?.status === 'SOLD' || ['SOLD', 'COMPLETED', 'REGISTERED'].includes(booking.status)) {
    return 'COMPLETED';
  }

  const expiry = booking.reservationExpiresAt || booking.expiresAt;
  if (expiry && new Date(expiry) < new Date()) {
    const remaining = roundMoney(booking.remainingBalance);
    if (remaining > 0 || ['RESERVED', 'PARTIALLY_PAID', 'PAYMENT_PENDING', 'BOOKED'].includes(booking.status)) {
      return 'EXPIRED';
    }
  }

  if (['RESERVED', 'PARTIALLY_PAID', 'PAYMENT_PENDING', 'BOOKED'].includes(booking.status)) {
    return 'ACTIVE';
  }

  return 'NONE';
}

function computeBalances(booking, property = null, payments = []) {
  const propertyPrice = roundMoney(
    booking.propertyPrice || property?.price || booking.totalAmount
  );
  const approvedPaid = sumApprovedPayments(payments);
  const totalPaid = approvedPaid > 0 ? approvedPaid : roundMoney(booking.totalPaid);
  let remainingBalance = roundMoney(propertyPrice - totalPaid);
  if (remainingBalance < 0) remainingBalance = 0;

  return { propertyPrice, totalPaid, remainingBalance };
}

function buildEligibility(booking, property = null, payments = []) {
  const { propertyPrice, totalPaid, remainingBalance } = computeBalances(booking, property, payments);
  const reservationStatus = deriveReservationStatus(booking, property);
  const paymentStatus = derivePaymentStatus(payments, booking);
  const bookingStatus = booking.status;

  let canPay = false;
  let reason = null;

  if (BLOCKED_BOOKING_STATUSES.includes(bookingStatus)) {
    reason = `Booking is ${bookingStatus.toLowerCase().replace(/_/g, ' ')} and cannot accept payments.`;
  } else if (property?.status === 'SOLD') {
    reason = 'Property has been sold.';
  } else if (reservationStatus === 'EXPIRED') {
    reason = 'Reservation has expired. Contact admin to extend or cancel.';
  } else if (reservationStatus === 'CANCELLED') {
    reason = 'Booking has been cancelled.';
  } else if (reservationStatus === 'COMPLETED') {
    reason = 'Booking is completed.';
  } else if (!PAYABLE_BOOKING_STATUSES.includes(bookingStatus)) {
    reason = `Booking status ${bookingStatus} is not eligible for payment.`;
  } else if (reservationStatus !== 'ACTIVE') {
    reason = 'Reservation is not active.';
  } else if (remainingBalance <= 0) {
    reason = 'No remaining balance to pay.';
  } else {
    canPay = true;
  }

  return {
    canPay,
    reason,
    remainingAmount: remainingBalance,
    propertyPrice,
    totalPaid,
    remainingBalance,
    bookingStatus,
    reservationStatus,
    paymentStatus,
    reservationExpiresAt: booking.reservationExpiresAt || booking.expiresAt || null,
    progressPercent: propertyPrice > 0
      ? Math.min(100, Math.round((totalPaid / propertyPrice) * 100))
      : 0,
  };
}

class PaymentEligibilityService {
  async resolveBooking(bookingKey) {
    if (!bookingKey) return null;
    if (/^\d+$/.test(String(bookingKey))) {
      return bookingRepository.findById(Number(bookingKey));
    }
    let booking = await bookingRepository.findByBookingNumber(bookingKey);
    if (!booking) booking = await bookingRepository.findByUuid(bookingKey);
    return booking;
  }

  async loadPropertyForBooking(booking) {
    if (!booking || booking.entityType !== 'PROPERTY') return null;
    const property = await propertyRepository.findById(booking.entityId);
    if (!property) return null;
    return property.get ? property.get({ plain: true }) : property;
  }

  async evaluateBooking(booking, user = null) {
    if (!booking) throw new Error('BOOKING_NOT_FOUND');
    if (user && booking.customerUserId && booking.customerUserId !== user.id) {
      throw new Error('FORBIDDEN');
    }

    const property = await this.loadPropertyForBooking(booking);
    const payments = await paymentRepository.findByBookingId(booking.id);
    return buildEligibility(booking, property, payments);
  }

  async evaluateByBookingKey(bookingKey, user = null) {
    const booking = await this.resolveBooking(bookingKey);
    if (!booking) throw new Error('BOOKING_NOT_FOUND');
    return this.evaluateBooking(booking, user);
  }

  assertCanPay(booking, user = null) {
    return this.evaluateBooking(booking, user).then((result) => {
      if (!result.canPay) {
        const error = new Error('BOOKING_NOT_PAYABLE');
        error.details = result;
        throw error;
      }
      return result;
    });
  }
}

module.exports = new PaymentEligibilityService();
module.exports.PAYABLE_BOOKING_STATUSES = PAYABLE_BOOKING_STATUSES;
module.exports.buildEligibility = buildEligibility;
module.exports.computeBalances = computeBalances;
module.exports.sumApprovedPayments = sumApprovedPayments;
module.exports.derivePaymentStatus = derivePaymentStatus;
