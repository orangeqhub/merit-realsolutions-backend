'use strict';
const installmentPaymentService = require('./installmentPaymentService');
const bookingRepository = require('../repositories/bookingRepository');

class PaymentService {
  get engine() {
    return require('./payment/paymentEngine');
  }

  get receiptEngine() {
    return require('./payment/receiptInstallmentEngine');
  }

  get runtime() {
    return require('./payment/paymentRuntime');
  }

  toResponse(payment) {
    return installmentPaymentService.formatPayment(payment);
  }

  async initiate(payload) {
    const booking = await bookingRepository.findByBookingNumber(payload.bookingNumber)
      || (payload.bookingId ? await bookingRepository.findById(Number(payload.bookingId)) : null);
    if (!booking) throw new Error('BOOKING_NOT_FOUND');

    const amount = payload.amount != null
      ? Number(payload.amount)
      : Number(booking.remainingBalance || booking.totalAmount);

    if (String(payload.paymentMethod || '').toUpperCase() === 'RAZORPAY') {
      return installmentPaymentService.initiateRazorpay({
        ...payload,
        amount,
        bookingNumber: booking.bookingNumber,
      }, payload.user || null);
    }

    return installmentPaymentService.createInstallmentPayment({
      ...payload,
      amount,
      bookingNumber: booking.bookingNumber,
      paymentMethod: payload.paymentMethod || 'SIMULATED',
      autoApprove: payload.simulate !== 'FAILED',
    }, payload.user || null);
  }

  async confirm(payload) {
    if (payload.paymentId && (payload.razorpayPaymentId || payload.transactionId)) {
      return installmentPaymentService.verifyRazorpay(payload, payload.user || null);
    }

    const booking = await bookingRepository.findByBookingNumber(payload.bookingNumber);
    if (!booking) throw new Error('BOOKING_NOT_FOUND');

    if (payload.status === 'FAILED') {
      return {
        success: false,
        booking: await require('./bookingService').getWebsiteBooking(booking.bookingNumber),
      };
    }

    return installmentPaymentService.createInstallmentPayment({
      bookingNumber: booking.bookingNumber,
      amount: payload.amount || booking.remainingBalance || booking.totalAmount,
      paymentMethod: payload.paymentMethod || 'SIMULATED',
      transactionReference: payload.transactionId || payload.paymentReference,
      autoApprove: true,
    }, payload.user || null);
  }
}

module.exports = new PaymentService();
