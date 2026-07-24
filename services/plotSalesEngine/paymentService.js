'use strict';

const { Payment } = require('../../models');
const paymentRepository = require('../../repositories/paymentRepository');
const timelineService = require('./timelineService');
const notificationService = require('./notificationService');
const { TIMELINE_EVENTS } = require('./constants');

function roundMoney(value) {
  return Number(Number(value || 0).toFixed(2));
}

class PaymentService {
  async recordAdvance({ booking, plot, amount, actorUser, transaction, paymentMethod = 'CASH' }) {
    const payment = await paymentRepository.create(
      {
        bookingId: booking.id,
        amount: roundMoney(amount),
        paymentMethod,
        status: 'APPROVED',
        paymentReference: `ADV-${booking.bookingNumber}`,
        paidAt: new Date(),
        approvedByUserId: actorUser?.id || null,
        metadata: { type: 'ADVANCE', plotRef: plot.plotRef },
      },
      transaction
    );

    await timelineService.record({
      plotId: plot.id,
      plotRef: plot.plotRef,
      eventType: TIMELINE_EVENTS.PAYMENT_RECEIVED,
      title: 'Advance Payment Received',
      description: `Advance of ₹${roundMoney(amount)} recorded for booking ${booking.bookingNumber}.`,
      bookingId: booking.id,
      actorUserId: actorUser?.id || null,
      metadata: { paymentId: payment.id, amount: roundMoney(amount) },
      transaction,
    });

    return payment;
  }

  async getLedger(bookingId) {
    const payments = await Payment.findAll({
      where: { bookingId },
      order: [['createdAt', 'ASC']],
    });

    const totalPaid = payments
      .filter((payment) => ['APPROVED', 'SUCCESS'].includes(payment.status))
      .reduce((sum, payment) => sum + Number(payment.amount || 0), 0);

    return {
      installments: payments.map((payment) => {
        const plain = payment.get({ plain: true });
        return {
          id: plain.id,
          amount: roundMoney(plain.amount),
          status: plain.status,
          paymentMethod: plain.paymentMethod,
          paymentReference: plain.paymentReference,
          dueDate: plain.metadata?.dueDate || null,
          paidAt: plain.paidAt,
          receiptUrl: plain.receiptUrl || null,
        };
      }),
      totalPaid: roundMoney(totalPaid),
      receipts: payments
        .filter((payment) => payment.receiptUrl)
        .map((payment) => ({
          id: payment.id,
          receiptUrl: payment.receiptUrl,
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
  }) {
    const bookingRepository = require('../../repositories/bookingRepository');
    const plotLifecycleService = require('./plotLifecycleService');
    const { sequelize } = require('../../models');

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

    const transaction = await sequelize.transaction();
    try {
      const plot = await plotLifecycleService.findPlotById(booking.entityId, transaction);
      const payment = await paymentRepository.create(
        {
          bookingId: booking.id,
          amount: paidAmount,
          paymentMethod,
          status: 'APPROVED',
          paymentReference: `OFF-${booking.bookingNumber}-${Date.now()}`,
          paidAt: new Date(),
          approvedByUserId: actorUser?.id || null,
          metadata: { type: 'OFFLINE', notes, plotRef: plot.plotRef },
        },
        transaction
      );

      const nextPaid = roundMoney(Number(booking.totalPaid || 0) + paidAmount);
      const price = roundMoney(booking.propertyPrice || booking.totalAmount || 0);
      const remaining = Math.max(0, roundMoney(price - nextPaid));

      await bookingRepository.updateById(
        booking.id,
        {
          totalPaid: nextPaid,
          remainingBalance: remaining,
          amount: paidAmount,
        },
        transaction
      );

      await timelineService.record({
        plotId: plot.id,
        plotRef: plot.plotRef,
        eventType: TIMELINE_EVENTS.PAYMENT_RECEIVED,
        title: 'Offline Payment Recorded',
        description: `₹${paidAmount} recorded for booking ${booking.bookingNumber}.`,
        bookingId: booking.id,
        actorUserId: actorUser?.id || null,
        metadata: { paymentId: payment.id, amount: paidAmount, paymentMethod },
        transaction,
      });

      await transaction.commit();

      const updated = await bookingRepository.findById(booking.id);
      try {
        await this.syncPaymentNotification(updated, plot, payment);
      } catch {
        // Non-blocking
      }

      return {
        payment: {
          id: payment.id,
          amount: paidAmount,
          paymentMethod,
          status: payment.status,
          paymentReference: payment.paymentReference,
        },
        booking: {
          id: updated.id,
          bookingNumber: updated.bookingNumber,
          totalPaid: roundMoney(updated.totalPaid),
          remainingBalance: roundMoney(updated.remainingBalance),
        },
      };
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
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
