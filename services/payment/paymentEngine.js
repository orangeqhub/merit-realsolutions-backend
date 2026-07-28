'use strict';

/**
 * Payment Engine — canonical financial authority for payment lifecycle.
 *
 * Owns create → verify → approve → post / reject / void / reverse.
 * Does NOT generate receipts or allocate installments (M4).
 * Booking updates only via Booking Engine applyPaymentPosted/Reversed.
 */

const { Op } = require('sequelize');
const {
  sequelize,
  Payment,
  PaymentTimeline,
  PaymentStatusHistory,
  PaymentAdjustment,
} = require('../../models');
const bookingEngine = require('../booking/bookingEngine');
const {
  PAYMENT_TIMELINE_EVENTS,
  DEFAULT_CURRENCY,
} = require('../../constants/paymentModule');
const { PaymentError } = require('./paymentErrors');
const {
  assertTransition,
  resolveCurrentEngineStatus,
  mapEngineToLegacyStatus,
  canTransition,
  getAllowedTransitions,
  normalizeEngineStatus,
} = require('./paymentTransitions');
const {
  roundMoney,
  DEFAULT_PAYMENT_METHOD,
} = require('./paymentPolicies');
const {
  assertCreatePayload,
  loadBookingForPayment,
  assertBookingActiveForPayment,
  assertPaymentNumberAvailable,
  loadPaymentOrThrow,
  assertReason,
  resolvePaymentAmount,
} = require('./paymentValidators');

const CALLER = 'payment.paymentEngine';

function trimReason(reason) {
  if (reason == null) return null;
  const text = String(reason).trim();
  return text || null;
}

function toPlain(row) {
  if (!row) return null;
  return typeof row.get === 'function' ? row.get({ plain: true }) : row;
}

async function runInTransaction(externalTx, work) {
  if (externalTx) return work(externalTx);
  return sequelize.transaction(async (transaction) => work(transaction));
}

async function generatePaymentNumber(transaction) {
  const last = await Payment.findOne({
    where: { paymentNumber: { [Op.like]: 'PAY-%' } },
    order: [['id', 'DESC']],
    transaction,
    paranoid: false,
  });
  let next = 1;
  if (last?.paymentNumber) {
    const parsed = parseInt(String(last.paymentNumber).replace(/^PAY-/, ''), 10);
    if (!Number.isNaN(parsed)) next = parsed + 1;
  }
  return `PAY-${String(next).padStart(6, '0')}`;
}

async function writePaymentAudit({
  payment,
  from,
  to,
  eventType,
  title,
  description,
  reason,
  actorUserId,
  transitionType,
  override = false,
  metadata = {},
  transaction,
}) {
  const plain = toPlain(payment);

  await PaymentTimeline.create({
    paymentId: plain.id,
    eventType,
    title,
    description: description || reason || title,
    actorUserId: actorUserId || null,
    createdBy: actorUserId || null,
    metadata: {
      fromStatus: from,
      toStatus: to,
      source: CALLER,
      ...metadata,
    },
  }, { transaction });

  if (from !== to) {
    await PaymentStatusHistory.create({
      paymentId: plain.id,
      fromStatus: from,
      toStatus: to,
      fromLegacyStatus: from ? mapEngineToLegacyStatus(from) : null,
      toLegacyStatus: mapEngineToLegacyStatus(to),
      transitionType: override ? 'ADMIN_OVERRIDE' : (transitionType || 'PAYMENT'),
      reason: reason || null,
      actorUserId: actorUserId || null,
      createdBy: actorUserId || null,
      metadata: { source: CALLER, ...metadata },
    }, { transaction });
  }
}

class PaymentEngine {
  get transitions() {
    return require('./paymentTransitions').PAYMENT_TRANSITIONS;
  }

  canTransition(fromStatus, toStatus, options) {
    return canTransition(fromStatus, toStatus, options);
  }

  getAllowedTransitions(fromStatus) {
    return getAllowedTransitions(fromStatus);
  }

  resolveStatus(payment) {
    return resolveCurrentEngineStatus(payment);
  }

  /**
   * Create a payment in CREATED status. No Booking table writes.
   */
  async createPayment(payload = {}, {
    actorUserId = null,
    transaction: externalTx = null,
  } = {}) {
    const data = assertCreatePayload(payload);

    return runInTransaction(externalTx, async (transaction) => {
      const booking = await loadBookingForPayment(data, transaction);
      assertBookingActiveForPayment(booking);

      const paymentNumber = data.paymentNumber || await generatePaymentNumber(transaction);
      await assertPaymentNumberAvailable(paymentNumber, transaction);

      const engineStatus = 'CREATED';
      const legacyStatus = mapEngineToLegacyStatus(engineStatus);

      const payment = await Payment.create({
        paymentNumber,
        bookingId: booking.id,
        customerId: data.customerId || booking.customerUserId || null,
        amount: data.amount,
        expectedAmount: data.expectedAmount,
        receivedAmount: data.receivedAmount,
        verifiedAmount: null,
        currency: data.currency || DEFAULT_CURRENCY,
        paymentMethod: data.paymentMethod || DEFAULT_PAYMENT_METHOD,
        status: legacyStatus,
        paymentStatus: engineStatus,
        paymentReference: data.referenceNumber,
        referenceNumber: data.referenceNumber,
        remarks: data.remarks,
        receiptType: data.receiptType,
        submittedByUserId: actorUserId,
        receivedBy: actorUserId,
        version: 1,
        isDeleted: false,
        createdBy: actorUserId,
        updatedBy: actorUserId,
        metadata: {
          ...data.metadata,
          source: CALLER,
        },
        attributes: {},
        gatewayPayload: {},
      }, { transaction });

      await writePaymentAudit({
        payment,
        from: null,
        to: engineStatus,
        eventType: PAYMENT_TIMELINE_EVENTS.PAYMENT_CREATED,
        title: 'Payment created',
        description: `Payment ${paymentNumber} created for booking ${booking.bookingNumber}`,
        reason: 'Payment created',
        actorUserId,
        transitionType: 'PAYMENT',
        transaction,
        metadata: {
          amount: data.amount,
          paymentMethod: data.paymentMethod,
        },
      });

      await payment.reload({ transaction });
      return payment;
    });
  }

  /**
   * CREATED → PENDING_VERIFICATION
   */
  async submitForVerification(idOrNumber, {
    actorUserId = null,
    reason = 'Submitted for verification',
    transaction: externalTx = null,
    forceOverride = false,
  } = {}) {
    return runInTransaction(externalTx, async (transaction) => {
      const payment = await loadPaymentOrThrow(idOrNumber, transaction);
      return this.#transition(payment, 'PENDING_VERIFICATION', {
        actorUserId,
        reason,
        forceOverride,
        transaction,
        eventType: PAYMENT_TIMELINE_EVENTS.PAYMENT_SUBMITTED,
        title: 'Payment submitted for verification',
        transitionType: 'VERIFICATION',
      });
    });
  }

  /**
   * PENDING_VERIFICATION → VERIFIED
   */
  async verifyPayment(idOrNumber, {
    actorUserId = null,
    reason = 'Payment verified',
    verificationNotes = null,
    verifiedAmount = null,
    transaction: externalTx = null,
    forceOverride = false,
  } = {}) {
    return runInTransaction(externalTx, async (transaction) => {
      const payment = await loadPaymentOrThrow(idOrNumber, transaction);
      const amount = verifiedAmount != null
        ? roundMoney(verifiedAmount)
        : resolvePaymentAmount(payment);

      return this.#transition(payment, 'VERIFIED', {
        actorUserId,
        reason,
        forceOverride,
        transaction,
        eventType: PAYMENT_TIMELINE_EVENTS.PAYMENT_VERIFIED,
        title: 'Payment verified',
        transitionType: 'VERIFICATION',
        extraUpdates: {
          verifiedBy: actorUserId,
          verifiedAt: new Date(),
          verificationNotes: verificationNotes != null
            ? String(verificationNotes)
            : payment.verificationNotes,
          verifiedAmount: amount,
          receivedAmount: payment.receivedAmount != null
            ? payment.receivedAmount
            : amount,
        },
      });
    });
  }

  /**
   * VERIFIED → APPROVED
   */
  async approvePayment(idOrNumber, {
    actorUserId = null,
    reason = null,
    transaction: externalTx = null,
    forceOverride = false,
  } = {}) {
    return runInTransaction(externalTx, async (transaction) => {
      const payment = await loadPaymentOrThrow(idOrNumber, transaction);
      return this.#transition(payment, 'APPROVED', {
        actorUserId,
        reason: reason || 'Payment approved',
        forceOverride,
        transaction,
        eventType: PAYMENT_TIMELINE_EVENTS.PAYMENT_APPROVED,
        title: 'Payment approved',
        transitionType: 'APPROVAL',
        extraUpdates: {
          approvedByUserId: actorUserId,
          approvedAt: new Date(),
        },
      });
    });
  }

  /**
   * APPROVED → POSTED — accounting event + Booking Apply API.
   * Does not generate receipts or allocate installments.
   */
  async postPayment(idOrNumber, {
    actorUserId = null,
    reason = 'Payment posted',
    transaction: externalTx = null,
    forceOverride = false,
  } = {}) {
    return runInTransaction(externalTx, async (transaction) => {
      const payment = await loadPaymentOrThrow(idOrNumber, transaction);
      const posted = await this.#transition(payment, 'POSTED', {
        actorUserId,
        reason,
        forceOverride,
        transaction,
        eventType: PAYMENT_TIMELINE_EVENTS.PAYMENT_POSTED,
        title: 'Payment posted',
        transitionType: 'POSTING',
        extraUpdates: {
          postedBy: actorUserId,
          postedAt: new Date(),
          paidAt: payment.paidAt || new Date(),
        },
      });

      const amount = resolvePaymentAmount(posted);
      await bookingEngine.applyPaymentPosted({
        bookingId: posted.bookingId,
        paymentId: posted.id,
        amount,
        currency: posted.currency || DEFAULT_CURRENCY,
        postedAt: posted.postedAt || new Date(),
        actorUserId,
        transaction,
        metadata: {
          paymentNumber: posted.paymentNumber,
          source: CALLER,
        },
      });

      await posted.reload({ transaction });
      try {
        await require('../commissionEngineService').calculate(posted.bookingId, actorUserId, transaction);
      } catch (error) {
        console.error('[CommissionEngine] payment-posted calculation failed', { bookingId: posted.bookingId, error: error.message });
      }
      return posted;
    });
  }

  /**
   * Reject payment (terminal).
   */
  async rejectPayment(idOrNumber, {
    actorUserId = null,
    reason = null,
    transaction: externalTx = null,
    forceOverride = false,
  } = {}) {
    const text = assertReason(reason, 'rejection');
    return runInTransaction(externalTx, async (transaction) => {
      const payment = await loadPaymentOrThrow(idOrNumber, transaction);
      return this.#transition(payment, 'REJECTED', {
        actorUserId,
        reason: text,
        forceOverride,
        transaction,
        eventType: PAYMENT_TIMELINE_EVENTS.PAYMENT_REJECTED,
        title: 'Payment rejected',
        transitionType: 'REJECTION',
        extraUpdates: {
          rejectedByUserId: actorUserId,
          rejectedAt: new Date(),
        },
      });
    });
  }

  /**
   * Void payment (never physical delete).
   */
  async voidPayment(idOrNumber, {
    actorUserId = null,
    reason = null,
    transaction: externalTx = null,
    forceOverride = false,
  } = {}) {
    const text = assertReason(reason, 'void');
    return runInTransaction(externalTx, async (transaction) => {
      const payment = await loadPaymentOrThrow(idOrNumber, transaction);
      const from = resolveCurrentEngineStatus(payment);
      if (from === 'POSTED' && !forceOverride) {
        const { reversalInvalid } = require('./paymentErrors');
        throw reversalInvalid('Posted payments must be reversed, not voided', {
          paymentNumber: payment.paymentNumber,
        });
      }
      return this.#transition(payment, 'VOID', {
        actorUserId,
        reason: text,
        forceOverride,
        transaction,
        eventType: PAYMENT_TIMELINE_EVENTS.PAYMENT_VOIDED,
        title: 'Payment voided',
        transitionType: 'VOID',
      });
    });
  }

  /**
   * Reverse a POSTED payment — immutable original + adjustment row + Booking apply.
   */
  async reversePayment(idOrNumber, {
    actorUserId = null,
    reason = null,
    transaction: externalTx = null,
    forceOverride = false,
  } = {}) {
    const text = assertReason(reason, 'reversal');

    return runInTransaction(externalTx, async (transaction) => {
      const payment = await loadPaymentOrThrow(idOrNumber, transaction);
      const from = resolveCurrentEngineStatus(payment);
      if (from !== 'POSTED' && !forceOverride) {
        const { reversalInvalid } = require('./paymentErrors');
        throw reversalInvalid(`status must be POSTED (got ${from})`, {
          paymentNumber: payment.paymentNumber,
          status: from,
        });
      }

      const amount = resolvePaymentAmount(payment);

      const adjustment = await PaymentAdjustment.create({
        paymentId: payment.id,
        adjustmentType: 'REVERSAL',
        amount,
        reason: text,
        approvedBy: actorUserId,
        approvedAt: new Date(),
        createdBy: actorUserId,
        updatedBy: actorUserId,
        metadata: {
          source: CALLER,
          originalPaymentNumber: payment.paymentNumber,
        },
        attributes: {},
      }, { transaction });

      const reversed = await this.#transition(payment, 'REVERSED', {
        actorUserId,
        reason: text,
        forceOverride: forceOverride || from !== 'POSTED',
        transaction,
        eventType: PAYMENT_TIMELINE_EVENTS.PAYMENT_REVERSED,
        title: 'Payment reversed',
        transitionType: 'REVERSAL',
        metadata: { adjustmentId: adjustment.id },
      });

      await bookingEngine.applyPaymentReversed({
        bookingId: reversed.bookingId,
        paymentId: reversed.id,
        amount,
        reason: text,
        actorUserId,
        transaction,
        metadata: {
          paymentNumber: reversed.paymentNumber,
          adjustmentId: adjustment.id,
          source: CALLER,
        },
      });

      await writePaymentAudit({
        payment: reversed,
        from: 'REVERSED',
        to: 'REVERSED',
        eventType: PAYMENT_TIMELINE_EVENTS.ADJUSTMENT_RECORDED,
        title: 'Reversal adjustment recorded',
        description: `Adjustment #${adjustment.id} for ${amount}`,
        reason: text,
        actorUserId,
        transitionType: 'REVERSAL',
        transaction,
        metadata: { adjustmentId: adjustment.id },
      });

      await reversed.reload({ transaction });
      return { payment: reversed, adjustment };
    });
  }

  async #transition(payment, toStatus, {
    actorUserId,
    reason,
    forceOverride = false,
    transaction,
    eventType = null,
    title = null,
    transitionType = 'PAYMENT',
    extraUpdates = {},
    metadata = {},
  }) {
    const from = resolveCurrentEngineStatus(payment);
    const decided = assertTransition(from, toStatus, {
      forceOverride,
      reason,
    });

    if (decided.noop) {
      await payment.reload({ transaction });
      return payment;
    }

    const updates = {
      paymentStatus: decided.to,
      status: mapEngineToLegacyStatus(decided.to),
      updatedBy: actorUserId,
      version: Number(payment.version || 1) + 1,
      ...extraUpdates,
    };

    await payment.update(updates, { transaction });

    await writePaymentAudit({
      payment,
      from: decided.from,
      to: decided.to,
      eventType: eventType || PAYMENT_TIMELINE_EVENTS.STATUS_CHANGED,
      title: title || `Payment ${decided.to}`,
      description: trimReason(reason) || title,
      reason: trimReason(reason),
      actorUserId,
      transitionType: decided.override ? 'ADMIN_OVERRIDE' : transitionType,
      override: decided.override,
      transaction,
      metadata,
    });

    await payment.reload({ transaction });
    return payment;
  }
}

module.exports = new PaymentEngine();
module.exports.PaymentEngine = PaymentEngine;
module.exports.PaymentError = PaymentError;
module.exports.normalizeEngineStatus = normalizeEngineStatus;
module.exports.mapEngineToLegacyStatus = mapEngineToLegacyStatus;
