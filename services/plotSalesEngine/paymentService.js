'use strict';

/**
 * Legacy Plot Payment Service facade (Payment Module M5).
 *
 * Preserves public method signatures for Sales CRM / booking convert.
 * Canonical money lifecycle: paymentRuntime → Payment Engine →
 * Receipt & Installment Engine → Booking Apply API.
 *
 * Side effects kept at the facade boundary:
 * - plot timeline events
 * - payment notifications
 */

const { Payment } = require('../../models');
const timelineService = require('./timelineService');
const notificationService = require('./notificationService');
const { TIMELINE_EVENTS } = require('./constants');
const paymentRuntime = require('../payment/paymentRuntime');
const paymentEngine = require('../payment/paymentEngine');
const receiptInstallmentEngine = require('../payment/receiptInstallmentEngine');

function roundMoney(value) {
  return Number(Number(value || 0).toFixed(2));
}

class PaymentService {
  /** Canonical engines — used by M5 verification. */
  get engine() {
    return paymentEngine;
  }

  get receiptEngine() {
    return receiptInstallmentEngine;
  }

  get runtime() {
    return paymentRuntime;
  }

  async recordAdvance({
    booking,
    plot,
    amount,
    actorUser,
    transaction = null,
    paymentMethod = 'CASH',
  }) {
    const paidAmount = roundMoney(amount);
    const settled = await paymentRuntime.recordPostedPayment({
      bookingId: booking.id,
      amount: paidAmount,
      paymentMethod,
      referenceNumber: `ADV-${booking.bookingNumber}`,
      remarks: 'Advance payment',
      receiptType: 'ADVANCE',
      metadata: {
        type: 'ADVANCE',
        plotRef: plot?.plotRef || booking.plotRef || null,
      },
      allocate: { mode: 'FIFO' },
      actorUserId: actorUser?.id || null,
      verificationNotes: 'Advance counted',
      reason: 'Advance posted',
      transaction,
    });

    if (plot) {
      await timelineService.record({
        plotId: plot.id,
        plotRef: plot.plotRef,
        eventType: TIMELINE_EVENTS.PAYMENT_RECEIVED,
        title: 'Advance Payment Received',
        description: `Advance of ₹${paidAmount} recorded for booking ${booking.bookingNumber}.`,
        bookingId: booking.id,
        actorUserId: actorUser?.id || null,
        metadata: { paymentId: settled.payment.id, amount: paidAmount },
        transaction,
      });
    }

    return settled.payment;
  }

  async getLedger(bookingId) {
    const payments = await Payment.findAll({
      where: { bookingId },
      order: [['createdAt', 'ASC']],
    });

    const totalPaid = payments
      .filter((payment) => ['APPROVED', 'SUCCESS'].includes(payment.status)
        || payment.paymentStatus === 'POSTED')
      .reduce((sum, payment) => sum + Number(payment.amount || 0), 0);

    return {
      installments: payments.map((payment) => {
        const plain = payment.get({ plain: true });
        return {
          id: plain.id,
          amount: roundMoney(plain.amount),
          status: plain.status,
          paymentStatus: plain.paymentStatus || null,
          paymentMethod: plain.paymentMethod,
          paymentReference: plain.paymentReference,
          dueDate: plain.metadata?.dueDate || null,
          paidAt: plain.paidAt,
          receiptUrl: plain.receiptUrl || null,
        };
      }),
      totalPaid: roundMoney(totalPaid),
      receipts: payments
        .filter((payment) => payment.receiptUrl || payment.receiptNumber)
        .map((payment) => ({
          id: payment.id,
          receiptUrl: payment.receiptUrl || null,
          receiptNumber: payment.receiptNumber || null,
          amount: roundMoney(payment.amount),
          paidAt: payment.paidAt,
        })),
    };
  }

  async recordOfflinePayment({
    bookingId,
    amount,
    paymentMethod = 'CASH',
    notes = null,
    actorUser = null,
    transaction: externalTx = null,
  }) {
    const bookingRepository = require('../../repositories/bookingRepository');
    const plotLifecycleService = require('./plotLifecycleService');

    const booking = await bookingRepository.findById(bookingId);
    if (!booking || booking.entityType !== 'PLOT') {
      const error = new Error('Plot booking not found');
      error.status = 404;
      throw error;
    }

    const paidAmount = roundMoney(amount);
    if (paidAmount <= 0) {
      const error = new Error('Payment amount must be greater than zero');
      error.status = 400;
      throw error;
    }

    const result = await paymentRuntime.runInTransaction(externalTx, async (transaction) => {
      const plot = await plotLifecycleService.findPlotById(booking.entityId, transaction);

      const settled = await paymentRuntime.recordPostedPayment({
        bookingId: booking.id,
        amount: paidAmount,
        paymentMethod,
        referenceNumber: `OFF-${booking.bookingNumber}-${Date.now()}`,
        remarks: notes,
        receiptType: 'INSTALLMENT',
        metadata: {
          type: 'OFFLINE',
          notes,
          plotRef: plot?.plotRef || booking.plotRef || null,
        },
        allocate: { mode: 'FIFO' },
        actorUserId: actorUser?.id || null,
        verificationNotes: notes || 'Offline payment verified',
        reason: 'Offline payment posted',
        transaction,
      });

      if (plot) {
        await timelineService.record({
          plotId: plot.id,
          plotRef: plot.plotRef,
          eventType: TIMELINE_EVENTS.PAYMENT_RECEIVED,
          title: 'Offline Payment Recorded',
          description: `₹${paidAmount} recorded for booking ${booking.bookingNumber}.`,
          bookingId: booking.id,
          actorUserId: actorUser?.id || null,
          metadata: {
            paymentId: settled.payment.id,
            amount: paidAmount,
            paymentMethod,
          },
          transaction,
        });
      }

      return { settled, plot };
    });

    const updated = await bookingRepository.findById(booking.id);
    try {
      await this.syncPaymentNotification(updated, result.plot, result.settled.payment);
    } catch {
      // Non-blocking
    }

    return {
      payment: {
        id: result.settled.payment.id,
        amount: paidAmount,
        paymentMethod,
        status: result.settled.payment.status,
        paymentStatus: result.settled.payment.paymentStatus,
        paymentReference: result.settled.payment.paymentReference
          || result.settled.payment.referenceNumber,
        receiptNumber: result.settled.receipt?.receiptNumber
          || result.settled.payment.receiptNumber,
      },
      booking: {
        id: updated.id,
        bookingNumber: updated.bookingNumber,
        totalPaid: roundMoney(updated.totalPaid),
        remainingBalance: roundMoney(updated.remainingBalance),
      },
      receipt: result.settled.receipt
        ? {
          id: result.settled.receipt.id,
          receiptNumber: result.settled.receipt.receiptNumber,
          receiptStatus: result.settled.receipt.receiptStatus,
        }
        : null,
    };
  }

  async syncPaymentNotification(booking, plot, payment) {
    try {
      await notificationService.paymentReceived({ booking, plot, payment });
    } catch {
      // Non-blocking
    }
  }
}

module.exports = new PaymentService();
