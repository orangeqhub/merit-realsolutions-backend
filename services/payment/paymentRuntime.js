'use strict';

/**
 * Payment Module runtime orchestrator (M5).
 *
 * Canonical pipeline:
 *   Legacy facade → Payment Engine → Receipt & Installment Engine
 *     → Booking Apply API (inside postPayment) → commit
 *
 * Single transaction boundary — join caller TX or create one.
 */

const { sequelize, InstallmentSchedule, Installment, BookingInstallment } = require('../../models');
const paymentEngine = require('./paymentEngine');
const receiptInstallmentEngine = require('./receiptInstallmentEngine');
const { resolveCurrentEngineStatus } = require('./paymentTransitions');
const { resolvePaymentMoney } = require('./receiptPolicies');
const { roundMoney } = require('../../utils/paymentDomainHelpers');

const CALLER = 'payment.paymentRuntime';

async function runInTransaction(externalTx, work) {
  if (externalTx) return work(externalTx);
  return sequelize.transaction(async (transaction) => work(transaction));
}

/**
 * Advance a payment through verification → approval → POSTED.
 * Idempotent if already POSTED.
 */
async function advanceToPosted(paymentIdOrNumber, {
  actorUserId = null,
  reason = 'Runtime post',
  verificationNotes = 'Runtime verification',
  transaction: externalTx = null,
} = {}) {
  return runInTransaction(externalTx, async (transaction) => {
    const { loadPaymentOrThrow } = require('./paymentValidators');
    let payment = await loadPaymentOrThrow(paymentIdOrNumber, transaction);
    let status = resolveCurrentEngineStatus(payment);

    if (status === 'POSTED') {
      return payment;
    }
    if (['REJECTED', 'VOID', 'REVERSED'].includes(status)) {
      const { PaymentError } = require('./paymentErrors');
      throw new PaymentError(`Cannot post payment in status ${status}`, {
        code: 'PAYMENT_TERMINAL',
        status: 409,
        details: { paymentNumber: payment.paymentNumber, status },
      });
    }

    if (status === 'CREATED') {
      payment = await paymentEngine.submitForVerification(payment.id, {
        actorUserId,
        reason: 'Submitted for verification',
        transaction,
      });
      status = resolveCurrentEngineStatus(payment);
    }

    if (status === 'PENDING_VERIFICATION') {
      payment = await paymentEngine.verifyPayment(payment.id, {
        actorUserId,
        reason: 'Payment verified',
        verificationNotes,
        transaction,
      });
      status = resolveCurrentEngineStatus(payment);
    }

    if (status === 'VERIFIED') {
      payment = await paymentEngine.approvePayment(payment.id, {
        actorUserId,
        reason: reason || 'Payment approved',
        transaction,
      });
      status = resolveCurrentEngineStatus(payment);
    }

    if (status === 'APPROVED') {
      payment = await paymentEngine.postPayment(payment.id, {
        actorUserId,
        reason: reason || 'Payment posted',
        transaction,
      });
    }

    return payment;
  });
}

/**
 * After POSTED: issue receipt + allocate (when schedule exists).
 * Does not call Booking Apply (already done in postPayment).
 */
async function settlePostedPayment(paymentIdOrNumber, {
  actorUserId = null,
  allocate = { mode: 'FIFO' },
  transaction: externalTx = null,
} = {}) {
  return runInTransaction(externalTx, async (transaction) => {
    const { loadPaymentOrThrow } = require('./paymentValidators');
    let payment = await loadPaymentOrThrow(paymentIdOrNumber, transaction);
    const status = resolveCurrentEngineStatus(payment);
    if (status !== 'POSTED') {
      const { paymentNotPosted } = require('./receiptErrors');
      throw paymentNotPosted(payment.paymentNumber, status);
    }

    const receipt = await receiptInstallmentEngine.generateReceipt(payment.id, {
      actorUserId,
      transaction,
    });

    let allocation = null;
    if (allocate !== false) {
      const schedule = await InstallmentSchedule.findOne({
        where: { bookingId: payment.bookingId, isDeleted: false },
        transaction,
      });
      if (schedule) {
        const existing = await require('../../models').PaymentAllocation.count({
          where: { paymentId: payment.id },
          transaction,
        });
        if (!existing) {
          const allocPayload = allocate && typeof allocate === 'object'
            ? allocate
            : { mode: 'FIFO' };
          allocation = await receiptInstallmentEngine.allocatePayment(
            payment.id,
            allocPayload,
            { actorUserId, transaction }
          );
        } else {
          allocation = await receiptInstallmentEngine.getAllocationHistory(payment.id, {
            transaction,
          });
        }
      }
    }

    payment = await payment.reload({ transaction });
    return { payment, receipt, allocation };
  });
}

/**
 * Full pipeline for a new offline/posted payment in one TX:
 * create → verify → approve → post (Booking Apply) → receipt → allocate
 */
async function recordPostedPayment({
  bookingId,
  amount,
  paymentMethod = 'CASH',
  referenceNumber = null,
  remarks = null,
  receiptType = null,
  customerId = null,
  paymentNumber = null,
  metadata = {},
  allocate = { mode: 'FIFO' },
  actorUserId = null,
  verificationNotes = 'Offline payment verified',
  reason = 'Offline payment posted',
  transaction: externalTx = null,
} = {}) {
  return runInTransaction(externalTx, async (transaction) => {
    const created = await paymentEngine.createPayment({
      bookingId,
      amount: roundMoney(amount),
      paymentMethod,
      referenceNumber,
      remarks,
      receiptType,
      customerId,
      paymentNumber,
      metadata: { ...metadata, source: CALLER },
    }, { actorUserId, transaction });

    const posted = await advanceToPosted(created.id, {
      actorUserId,
      reason,
      verificationNotes,
      transaction,
    });

    const settled = await settlePostedPayment(posted.id, {
      actorUserId,
      allocate,
      transaction,
    });

    return {
      payment: settled.payment,
      receipt: settled.receipt,
      allocation: settled.allocation,
    };
  });
}

/**
 * Approve a pending payment through post + settle (one TX).
 */
async function approveAndSettle(paymentIdOrNumber, {
  actorUserId = null,
  reason = 'Payment approved',
  verificationNotes = 'Verified on approval',
  allocate = { mode: 'FIFO' },
  transaction: externalTx = null,
} = {}) {
  return runInTransaction(externalTx, async (transaction) => {
    const posted = await advanceToPosted(paymentIdOrNumber, {
      actorUserId,
      reason,
      verificationNotes,
      transaction,
    });
    const settled = await settlePostedPayment(posted.id, {
      actorUserId,
      allocate,
      transaction,
    });
    return settled;
  });
}

/**
 * Resolve canonical installment for a legacy booking_installments row.
 */
async function resolveCanonicalInstallmentForLegacy(legacyInstallment, transaction) {
  const metaId = legacyInstallment.metadata?.installmentId;
  if (metaId) {
    const byMeta = await Installment.findByPk(Number(metaId), { transaction });
    if (byMeta) return byMeta;
  }

  const schedule = await InstallmentSchedule.findOne({
    where: { bookingId: legacyInstallment.bookingId, isDeleted: false },
    transaction,
  });
  if (!schedule) return null;

  return Installment.findOne({
    where: {
      scheduleId: schedule.id,
      installmentNumber: legacyInstallment.installmentNumber,
      isDeleted: false,
    },
    transaction,
  });
}

/**
 * Build MANUAL allocate payload targeting a legacy installment amount.
 */
async function buildManualAllocateForLegacy(legacyInstallment, amount, transaction) {
  const canonical = await resolveCanonicalInstallmentForLegacy(legacyInstallment, transaction);
  if (!canonical) {
    return { mode: 'FIFO', amount: roundMoney(amount) };
  }
  return {
    mode: 'MANUAL',
    amount: roundMoney(amount),
    lines: [{
      installmentId: canonical.id,
      amount: roundMoney(amount),
      allocationType: 'INSTALLMENT',
    }],
  };
}

module.exports = {
  CALLER,
  runInTransaction,
  advanceToPosted,
  settlePostedPayment,
  recordPostedPayment,
  approveAndSettle,
  resolveCanonicalInstallmentForLegacy,
  buildManualAllocateForLegacy,
  paymentEngine,
  receiptInstallmentEngine,
  resolveCurrentEngineStatus,
  resolvePaymentMoney,
};
