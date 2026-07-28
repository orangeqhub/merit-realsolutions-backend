'use strict';

/**
 * Receipt & Installment Engine — receipts, schedules, allocations, outstanding.
 *
 * Does NOT own payment approval/posting, interest, penalty, or Booking/Plot writes.
 * Booking money projection is owned by Payment Engine → Booking Apply API.
 * This engine never double-applies posted amounts to Booking.
 */

const { Op } = require('sequelize');
const {
  sequelize,
  Payment,
  PaymentReceipt,
  PaymentTimeline,
  PaymentAllocation,
  InstallmentSchedule,
  Installment,
  Booking,
  BookingInstallment,
  BookingPaymentProjection,
} = require('../../models');
const {
  PAYMENT_TIMELINE_EVENTS,
  DEFAULT_CURRENCY,
} = require('../../constants/paymentModule');
const { ReceiptError } = require('./receiptErrors');
const {
  receiptNotIssued,
  scheduleExists,
  allocationInvalid,
} = require('./receiptErrors');
const {
  assertReason,
  loadPaymentOrThrow,
  assertPaymentPosted,
  loadBookingOrThrow,
  loadReceiptOrThrow,
  loadScheduleOrThrow,
  assertSchedulePayload,
  assertAllocatePayload,
} = require('./receiptValidators');
const {
  resolvePaymentMoney,
  buildBookingSnapshot,
  buildCustomerSnapshot,
  buildPaymentSnapshot,
  assertReceiptImmutableUpdate,
} = require('./receiptPolicies');
const {
  buildSchedulePlan,
  planFifoAllocation,
  planManualAllocation,
  deriveInstallmentStatus,
  installmentOutstanding,
  calculateScheduleOutstanding,
  sumPostedAllocations,
} = require('./allocationPolicies');
const { roundMoney } = require('../../utils/paymentDomainHelpers');
const { resolveCurrentEngineStatus } = require('./paymentTransitions');

const CALLER = 'payment.receiptInstallmentEngine';

function toPlain(row) {
  if (!row) return null;
  return typeof row.get === 'function' ? row.get({ plain: true }) : row;
}

async function runInTransaction(externalTx, work) {
  if (externalTx) return work(externalTx);
  return sequelize.transaction(async (transaction) => work(transaction));
}

function parseRcpSequence(receiptNumber) {
  const parsed = parseInt(String(receiptNumber || '').replace(/^RCP-/, ''), 10);
  return Number.isNaN(parsed) ? 0 : parsed;
}

async function generateReceiptNumber(transaction) {
  // Unique across payment_receipts AND legacy Payments.receiptNumber
  const [lastReceipt, lastPayment] = await Promise.all([
    PaymentReceipt.findOne({
      where: { receiptNumber: { [Op.like]: 'RCP-%' } },
      order: [['id', 'DESC']],
      transaction,
    }),
    Payment.findOne({
      where: { receiptNumber: { [Op.like]: 'RCP-%' } },
      order: [['id', 'DESC']],
      transaction,
      paranoid: false,
    }),
  ]);
  const next = Math.max(
    parseRcpSequence(lastReceipt?.receiptNumber),
    parseRcpSequence(lastPayment?.receiptNumber)
  ) + 1;
  return `RCP-${String(next).padStart(6, '0')}`;
}

async function generateScheduleNumber(booking, transaction) {
  const base = booking.bookingNumber
    ? `SCH-${booking.bookingNumber}`
    : `SCH-${booking.id}`;
  const existing = await InstallmentSchedule.findOne({
    where: { scheduleNumber: base },
    transaction,
    paranoid: false,
  });
  if (!existing) return base;
  return `${base}-${Date.now().toString(36).toUpperCase()}`;
}

async function writePaymentTimeline({
  paymentId,
  eventType,
  title,
  description,
  actorUserId,
  metadata = {},
  transaction,
}) {
  if (!paymentId) return null;
  return PaymentTimeline.create({
    paymentId,
    eventType,
    title,
    description,
    actorUserId: actorUserId || null,
    createdBy: actorUserId || null,
    metadata: { source: CALLER, ...metadata },
  }, { transaction });
}

function mapLegacyInstallmentStatus(status) {
  if (status === 'PAID') return 'PAID';
  if (status === 'PARTIAL') return 'PARTIAL';
  if (status === 'CANCELLED' || status === 'WAIVED') return 'CANCELLED';
  if (status === 'OVERDUE') return 'OVERDUE';
  return 'PENDING';
}

class ReceiptInstallmentEngine {
  /**
   * Issue an immutable receipt for a POSTED payment.
   * Idempotent when an ISSUED receipt already exists.
   */
  async generateReceipt(paymentIdOrNumber, {
    actorUserId = null,
    transaction: externalTx = null,
    forceNew = false,
  } = {}) {
    return runInTransaction(externalTx, async (transaction) => {
      const payment = await loadPaymentOrThrow(paymentIdOrNumber, transaction);
      assertPaymentPosted(payment);

      const active = await PaymentReceipt.findOne({
        where: { paymentId: payment.id, receiptStatus: 'ISSUED' },
        transaction,
      });
      if (active && !forceNew) {
        return active;
      }
      if (active && forceNew) {
        await active.update({
          receiptStatus: 'SUPERSEDED',
          voidedBy: actorUserId,
          voidedAt: new Date(),
          voidReason: 'Superseded by re-issue',
          version: Number(active.version || 1) + 1,
        }, { transaction });
        await writePaymentTimeline({
          paymentId: payment.id,
          eventType: PAYMENT_TIMELINE_EVENTS.RECEIPT_SUPERSEDED,
          title: 'Receipt superseded',
          description: `Receipt ${active.receiptNumber} superseded`,
          actorUserId,
          transaction,
          metadata: { receiptId: active.id, receiptNumber: active.receiptNumber },
        });
      }

      const booking = await Booking.findByPk(payment.bookingId, { transaction });
      const receiptNumber = await generateReceiptNumber(transaction);
      const issuedAt = new Date();
      const amount = resolvePaymentMoney(payment);

      const receipt = await PaymentReceipt.create({
        paymentId: payment.id,
        receiptNumber,
        receiptStatus: 'ISSUED',
        receiptDate: issuedAt,
        bookingSnapshot: buildBookingSnapshot(booking),
        customerSnapshot: buildCustomerSnapshot(booking, payment),
        paymentSnapshot: buildPaymentSnapshot(payment),
        issuedBy: actorUserId,
        version: 1,
        metadata: {
          source: CALLER,
          amount,
          paymentMethod: payment.paymentMethod,
          referenceNumber: payment.referenceNumber || payment.paymentReference || null,
          issuedAt: issuedAt.toISOString(),
        },
        attributes: {},
      }, { transaction });

      // Legacy BC: mirror receipt number onto Payments row when free
      if (!payment.receiptNumber) {
        const clash = await Payment.findOne({
          where: {
            receiptNumber,
            id: { [Op.ne]: payment.id },
          },
          transaction,
          paranoid: false,
        });
        if (!clash) {
          await payment.update({
            receiptNumber,
            updatedBy: actorUserId,
          }, { transaction });
        }
      }

      await writePaymentTimeline({
        paymentId: payment.id,
        eventType: PAYMENT_TIMELINE_EVENTS.RECEIPT_ISSUED,
        title: 'Receipt issued',
        description: `Receipt ${receiptNumber} issued for ${amount}`,
        actorUserId,
        transaction,
        metadata: {
          receiptId: receipt.id,
          receiptNumber,
          amount,
        },
      });

      await receipt.reload({ transaction });
      return receipt;
    });
  }

  /**
   * Void an ISSUED receipt (never deletes; never mutates snapshots).
   */
  async voidReceipt(receiptIdOrNumber, {
    actorUserId = null,
    reason = null,
    transaction: externalTx = null,
  } = {}) {
    const text = assertReason(reason, 'receipt void');

    return runInTransaction(externalTx, async (transaction) => {
      const receipt = await loadReceiptOrThrow(receiptIdOrNumber, transaction);
      if (receipt.receiptStatus !== 'ISSUED') {
        throw receiptNotIssued(receipt.receiptNumber, receipt.receiptStatus);
      }

      assertReceiptImmutableUpdate(receipt, {
        // Guard surface — void only touches status/void fields below
      });

      const voidedAt = new Date();
      await receipt.update({
        receiptStatus: 'VOIDED',
        voidedBy: actorUserId,
        voidedAt,
        voidReason: text,
        version: Number(receipt.version || 1) + 1,
        metadata: {
          ...(receipt.metadata || {}),
          voidedAt: voidedAt.toISOString(),
          voidActorUserId: actorUserId,
        },
      }, { transaction });

      await writePaymentTimeline({
        paymentId: receipt.paymentId,
        eventType: PAYMENT_TIMELINE_EVENTS.RECEIPT_VOIDED,
        title: 'Receipt voided',
        description: text,
        actorUserId,
        transaction,
        metadata: {
          receiptId: receipt.id,
          receiptNumber: receipt.receiptNumber,
          reason: text,
        },
      });

      await receipt.reload({ transaction });
      return receipt;
    });
  }

  /**
   * Mark ISSUED receipt SUPERSEDED and optionally issue a replacement.
   */
  async supersedeReceipt(receiptIdOrNumber, {
    actorUserId = null,
    reason = null,
    reissue = true,
    transaction: externalTx = null,
  } = {}) {
    const text = assertReason(reason, 'receipt supersede');

    return runInTransaction(externalTx, async (transaction) => {
      const receipt = await loadReceiptOrThrow(receiptIdOrNumber, transaction);
      if (receipt.receiptStatus !== 'ISSUED') {
        throw receiptNotIssued(receipt.receiptNumber, receipt.receiptStatus);
      }

      const supersededAt = new Date();
      await receipt.update({
        receiptStatus: 'SUPERSEDED',
        voidedBy: actorUserId,
        voidedAt: supersededAt,
        voidReason: text,
        version: Number(receipt.version || 1) + 1,
      }, { transaction });

      await writePaymentTimeline({
        paymentId: receipt.paymentId,
        eventType: PAYMENT_TIMELINE_EVENTS.RECEIPT_SUPERSEDED,
        title: 'Receipt superseded',
        description: text,
        actorUserId,
        transaction,
        metadata: {
          receiptId: receipt.id,
          receiptNumber: receipt.receiptNumber,
          reason: text,
        },
      });

      let replacement = null;
      if (reissue) {
        replacement = await this.generateReceipt(receipt.paymentId, {
          actorUserId,
          transaction,
          forceNew: false,
        });
      }

      await receipt.reload({ transaction });
      return { receipt, replacement };
    });
  }

  /**
   * Create installment schedule + lines for a booking.
   * Dual-writes legacy booking_installments for BC when enabled.
   */
  async createSchedule(payload = {}, {
    actorUserId = null,
    transaction: externalTx = null,
  } = {}) {
    const data = assertSchedulePayload(payload);

    return runInTransaction(externalTx, async (transaction) => {
      const booking = await loadBookingOrThrow(
        data.bookingId || data.bookingNumber,
        transaction
      );

      const existing = await InstallmentSchedule.findOne({
        where: { bookingId: booking.id, isDeleted: false },
        transaction,
      });
      if (existing) {
        throw scheduleExists(booking.id, existing.scheduleNumber);
      }

      const plan = buildSchedulePlan({
        totalAmount: data.totalAmount,
        advanceAmount: data.advanceAmount,
        installmentCount: data.installmentCount,
        includeFinal: data.includeFinal,
        startDate: data.startDate,
        intervalDays: data.intervalDays,
        customLines: data.lines,
      });

      const totalAmount = roundMoney(
        plan.reduce((acc, row) => acc + Number(row.expectedAmount), 0)
      );
      const scheduleNumber = data.scheduleNumber || await generateScheduleNumber(booking, transaction);

      const schedule = await InstallmentSchedule.create({
        bookingId: booking.id,
        scheduleNumber,
        totalAmount,
        outstandingAmount: totalAmount,
        currency: data.currency || DEFAULT_CURRENCY,
        scheduleStatus: 'ACTIVE',
        version: 1,
        isDeleted: false,
        createdBy: actorUserId,
        updatedBy: actorUserId,
        metadata: {
          source: CALLER,
          ...data.metadata,
        },
        attributes: {},
      }, { transaction });

      const installments = [];
      for (const line of plan) {
        const installment = await Installment.create({
          scheduleId: schedule.id,
          installmentNumber: line.installmentNumber,
          dueDate: line.dueDate,
          expectedAmount: line.expectedAmount,
          allocatedAmount: 0,
          outstandingAmount: line.expectedAmount,
          installmentStatus: 'PENDING',
          allocationType: line.allocationType,
          version: 1,
          isDeleted: false,
          createdBy: actorUserId,
          updatedBy: actorUserId,
          metadata: { source: CALLER },
          attributes: {},
        }, { transaction });
        installments.push(installment);

        if (data.dualWriteLegacy) {
          await BookingInstallment.create({
            bookingId: booking.id,
            installmentNumber: line.installmentNumber,
            dueDate: line.dueDate,
            amount: line.expectedAmount,
            paidAmount: 0,
            pendingAmount: line.expectedAmount,
            status: 'PENDING',
            remarks: `Canonical schedule ${scheduleNumber}`,
            metadata: {
              source: CALLER,
              scheduleId: schedule.id,
              installmentId: installment.id,
              allocationType: line.allocationType,
            },
            createdByUserId: actorUserId,
            updatedByUserId: actorUserId,
          }, { transaction });
        }
      }

      // Timeline needs a paymentId — attach to latest posted payment if any, else skip
      const postedPayment = await Payment.findOne({
        where: { bookingId: booking.id, paymentStatus: 'POSTED' },
        order: [['id', 'DESC']],
        transaction,
      });
      if (postedPayment) {
        await writePaymentTimeline({
          paymentId: postedPayment.id,
          eventType: PAYMENT_TIMELINE_EVENTS.SCHEDULE_CREATED,
          title: 'Installment schedule created',
          description: `Schedule ${scheduleNumber} with ${installments.length} lines`,
          actorUserId,
          transaction,
          metadata: {
            scheduleId: schedule.id,
            scheduleNumber,
            bookingId: booking.id,
            totalAmount,
          },
        });
      }

      await schedule.reload({
        transaction,
        include: [{ model: Installment, as: 'installments' }],
      });

      return { schedule, installments };
    });
  }

  /**
   * Allocate a POSTED payment to installment lines (FIFO or MANUAL).
   * Always creates PaymentAllocation rows (including UNALLOCATED remainder).
   */
  async allocatePayment(paymentIdOrNumber, payload = {}, {
    actorUserId = null,
    transaction: externalTx = null,
  } = {}) {
    const data = assertAllocatePayload(payload);

    return runInTransaction(externalTx, async (transaction) => {
      const payment = await loadPaymentOrThrow(paymentIdOrNumber, transaction);
      assertPaymentPosted(payment);

      const existingAllocations = await PaymentAllocation.findAll({
        where: { paymentId: payment.id },
        transaction,
      });
      if (existingAllocations.length) {
        throw allocationInvalid('payment already allocated; use reallocatePayment', {
          paymentId: payment.id,
          count: existingAllocations.length,
        });
      }

      const schedule = await InstallmentSchedule.findOne({
        where: { bookingId: payment.bookingId, isDeleted: false },
        transaction,
      });
      if (!schedule) {
        throw allocationInvalid('no installment schedule for booking', {
          bookingId: payment.bookingId,
        });
      }

      const installments = await Installment.findAll({
        where: { scheduleId: schedule.id, isDeleted: false },
        order: [['installmentNumber', 'ASC']],
        transaction,
      });

      const paymentAmount = data.amount != null
        ? data.amount
        : resolvePaymentMoney(payment);

      const plan = data.mode === 'MANUAL'
        ? planManualAllocation(installments, data.lines, paymentAmount)
        : planFifoAllocation(installments, paymentAmount);

      const created = await this.#persistAllocationPlan({
        payment,
        schedule,
        plan,
        mode: data.mode,
        actorUserId,
        transaction,
        metadata: data.metadata,
      });

      return created;
    });
  }

  /**
   * Clear prior allocations for a payment and apply a new plan.
   */
  async reallocatePayment(paymentIdOrNumber, payload = {}, {
    actorUserId = null,
    reason = null,
    transaction: externalTx = null,
  } = {}) {
    const text = assertReason(reason, 'reallocation');
    const data = assertAllocatePayload(payload);

    return runInTransaction(externalTx, async (transaction) => {
      const payment = await loadPaymentOrThrow(paymentIdOrNumber, transaction);
      assertPaymentPosted(payment);

      const schedule = await InstallmentSchedule.findOne({
        where: { bookingId: payment.bookingId, isDeleted: false },
        transaction,
      });
      if (!schedule) {
        throw allocationInvalid('no installment schedule for booking', {
          bookingId: payment.bookingId,
        });
      }

      await this.#rollbackPaymentAllocations(payment, schedule, {
        actorUserId,
        reason: text,
        transaction,
      });

      const installments = await Installment.findAll({
        where: { scheduleId: schedule.id, isDeleted: false },
        order: [['installmentNumber', 'ASC']],
        transaction,
      });

      const paymentAmount = data.amount != null
        ? data.amount
        : resolvePaymentMoney(payment);

      const plan = data.mode === 'MANUAL'
        ? planManualAllocation(installments, data.lines, paymentAmount)
        : planFifoAllocation(installments, paymentAmount);

      return this.#persistAllocationPlan({
        payment,
        schedule,
        plan,
        mode: data.mode,
        actorUserId,
        transaction,
        metadata: { ...data.metadata, reallocationReason: text },
      });
    });
  }

  /**
   * Outstanding = expected − posted allocations (schedule or booking scoped).
   */
  async calculateOutstanding({ scheduleId = null, bookingId = null } = {}, {
    transaction: externalTx = null,
  } = {}) {
    return runInTransaction(externalTx, async (transaction) => {
      let schedule = null;
      if (scheduleId) {
        schedule = await loadScheduleOrThrow(scheduleId, transaction);
      } else if (bookingId) {
        schedule = await InstallmentSchedule.findOne({
          where: { bookingId: Number(bookingId), isDeleted: false },
          transaction,
        });
      }
      if (!schedule) {
        return {
          expectedAmount: 0,
          postedAllocatedAmount: 0,
          outstandingAmount: 0,
          schedule: null,
        };
      }

      const installments = await Installment.findAll({
        where: { scheduleId: schedule.id, isDeleted: false },
        transaction,
      });
      const installmentIds = installments.map((row) => row.id);

      let postedAllocatedAmount = 0;
      if (installmentIds.length) {
        const allocations = await PaymentAllocation.findAll({
          where: {
            installmentId: { [Op.in]: installmentIds },
            allocationType: { [Op.ne]: 'UNALLOCATED' },
          },
          include: [{
            model: Payment,
            as: 'payment',
            required: true,
            where: { paymentStatus: 'POSTED' },
          }],
          transaction,
        });
        postedAllocatedAmount = sumPostedAllocations(allocations);
      }

      const expectedAmount = roundMoney(
        installments.reduce((acc, row) => acc + Number(row.expectedAmount || 0), 0)
      );
      const outstandingAmount = calculateScheduleOutstanding(
        expectedAmount,
        postedAllocatedAmount
      );

      return {
        expectedAmount,
        postedAllocatedAmount,
        outstandingAmount,
        schedule: toPlain(schedule),
        installments: installments.map(toPlain),
      };
    });
  }

  async getAllocationHistory(paymentIdOrNumber, {
    transaction: externalTx = null,
  } = {}) {
    return runInTransaction(externalTx, async (transaction) => {
      const payment = await loadPaymentOrThrow(paymentIdOrNumber, transaction);
      const allocations = await PaymentAllocation.findAll({
        where: { paymentId: payment.id },
        order: [['allocationOrder', 'ASC'], ['id', 'ASC']],
        include: [{ model: Installment, as: 'installment', required: false }],
        transaction,
      });
      return {
        payment: toPlain(payment),
        allocations: allocations.map(toPlain),
      };
    });
  }

  async #persistAllocationPlan({
    payment,
    schedule,
    plan,
    mode,
    actorUserId,
    transaction,
    metadata = {},
  }) {
    const createdAllocations = [];
    let order = 1;

    for (const item of plan.allocations) {
      const installment = item.installment;
      const amount = roundMoney(item.amount);
      const priorAllocated = roundMoney(installment.allocatedAmount || 0);
      const expected = roundMoney(installment.expectedAmount || 0);
      const nextAllocated = roundMoney(priorAllocated + amount);
      const nextOutstanding = roundMoney(Math.max(0, expected - nextAllocated));
      const nextStatus = deriveInstallmentStatus(expected, nextAllocated);

      const allocation = await PaymentAllocation.create({
        paymentId: payment.id,
        installmentId: installment.id,
        allocatedAmount: amount,
        allocationOrder: order++,
        allocationType: item.allocationType || (mode === 'FIFO' ? 'FIFO' : 'MANUAL'),
        createdBy: actorUserId,
        updatedBy: actorUserId,
        metadata: {
          source: CALLER,
          mode,
          ...metadata,
        },
      }, { transaction });
      createdAllocations.push(allocation);

      await installment.update({
        allocatedAmount: nextAllocated,
        outstandingAmount: nextOutstanding,
        installmentStatus: nextStatus,
        updatedBy: actorUserId,
        version: Number(installment.version || 1) + 1,
      }, { transaction });

      await this.#dualWriteLegacyInstallment(payment, installment, {
        allocatedAmount: nextAllocated,
        outstandingAmount: nextOutstanding,
        status: nextStatus,
        actorUserId,
        transaction,
      });
    }

    if (plan.unallocatedAmount > 0) {
      const unallocated = await PaymentAllocation.create({
        paymentId: payment.id,
        installmentId: null,
        allocatedAmount: plan.unallocatedAmount,
        allocationOrder: order++,
        allocationType: 'UNALLOCATED',
        createdBy: actorUserId,
        updatedBy: actorUserId,
        metadata: {
          source: CALLER,
          mode,
          suspense: true,
          ...metadata,
        },
      }, { transaction });
      createdAllocations.push(unallocated);
    }

    await this.#refreshScheduleOutstanding(schedule, { actorUserId, transaction });

    const allocatedTotal = roundMoney(
      plan.allocations.reduce((acc, row) => acc + Number(row.amount), 0)
    );

    await writePaymentTimeline({
      paymentId: payment.id,
      eventType: PAYMENT_TIMELINE_EVENTS.ALLOCATION_APPLIED,
      title: 'Payment allocated',
      description: `${mode} allocation of ${allocatedTotal}`
        + (plan.unallocatedAmount > 0 ? ` (${plan.unallocatedAmount} unallocated)` : ''),
      actorUserId,
      transaction,
      metadata: {
        mode,
        allocatedTotal,
        unallocatedAmount: plan.unallocatedAmount,
        allocationIds: createdAllocations.map((row) => row.id),
        scheduleId: schedule.id,
        ...metadata,
      },
    });

    // Financial projection totals are owned by Payment Engine posting.
    // Allocation only splits posted money; do not re-apply Booking amounts.
    // Expose projection read for callers that need completion context.
    const projection = await BookingPaymentProjection.findOne({
      where: { bookingId: payment.bookingId },
      transaction,
    });

    return {
      payment: await payment.reload({ transaction }),
      schedule: await schedule.reload({ transaction }),
      allocations: createdAllocations,
      allocatedTotal,
      unallocatedAmount: plan.unallocatedAmount,
      projection: toPlain(projection),
    };
  }

  async #rollbackPaymentAllocations(payment, schedule, {
    actorUserId,
    reason,
    transaction,
  }) {
    const allocations = await PaymentAllocation.findAll({
      where: {
        paymentId: payment.id,
        installmentId: { [Op.ne]: null },
      },
      transaction,
    });

    for (const allocation of allocations) {
      const installment = await Installment.findByPk(allocation.installmentId, { transaction });
      if (!installment) continue;
      const amount = roundMoney(allocation.allocatedAmount);
      const nextAllocated = roundMoney(Math.max(0, Number(installment.allocatedAmount) - amount));
      const expected = roundMoney(installment.expectedAmount);
      const nextOutstanding = roundMoney(Math.max(0, expected - nextAllocated));
      const nextStatus = deriveInstallmentStatus(expected, nextAllocated);

      await installment.update({
        allocatedAmount: nextAllocated,
        outstandingAmount: nextOutstanding,
        installmentStatus: nextStatus,
        updatedBy: actorUserId,
        version: Number(installment.version || 1) + 1,
      }, { transaction });

      await this.#dualWriteLegacyInstallment(payment, installment, {
        allocatedAmount: nextAllocated,
        outstandingAmount: nextOutstanding,
        status: nextStatus,
        actorUserId,
        transaction,
      });
    }

    await PaymentAllocation.destroy({
      where: { paymentId: payment.id },
      transaction,
    });

    await this.#refreshScheduleOutstanding(schedule, { actorUserId, transaction });

    await writePaymentTimeline({
      paymentId: payment.id,
      eventType: PAYMENT_TIMELINE_EVENTS.ALLOCATION_REVERSED,
      title: 'Payment allocations cleared',
      description: reason,
      actorUserId,
      transaction,
      metadata: { reason, scheduleId: schedule.id },
    });
  }

  async #refreshScheduleOutstanding(schedule, { actorUserId, transaction }) {
    const installments = await Installment.findAll({
      where: { scheduleId: schedule.id, isDeleted: false },
      transaction,
    });
    const outstandingAmount = roundMoney(
      installments.reduce((acc, row) => acc + installmentOutstanding(row), 0)
    );
    const allPaid = installments.length > 0
      && installments.every((row) => deriveInstallmentStatus(
        row.expectedAmount,
        row.allocatedAmount
      ) === 'PAID');

    await schedule.update({
      outstandingAmount,
      scheduleStatus: allPaid ? 'COMPLETED' : (schedule.scheduleStatus === 'COMPLETED' ? 'ACTIVE' : schedule.scheduleStatus),
      updatedBy: actorUserId,
      version: Number(schedule.version || 1) + 1,
    }, { transaction });
  }

  async #dualWriteLegacyInstallment(payment, installment, {
    allocatedAmount,
    outstandingAmount,
    status,
    actorUserId,
    transaction,
  }) {
    const legacy = await BookingInstallment.findOne({
      where: {
        bookingId: payment.bookingId,
        installmentNumber: installment.installmentNumber,
      },
      transaction,
    });
    if (!legacy) return;

    await legacy.update({
      paidAmount: allocatedAmount,
      pendingAmount: outstandingAmount,
      status: mapLegacyInstallmentStatus(status),
      paidDate: status === 'PAID' ? new Date() : legacy.paidDate,
      paymentId: payment.id,
      paymentMethod: payment.paymentMethod,
      receiptNumber: payment.receiptNumber || legacy.receiptNumber,
      updatedByUserId: actorUserId,
      metadata: {
        ...(legacy.metadata || {}),
        source: CALLER,
        installmentId: installment.id,
      },
    }, { transaction });
  }
}

module.exports = new ReceiptInstallmentEngine();
module.exports.ReceiptInstallmentEngine = ReceiptInstallmentEngine;
module.exports.ReceiptError = ReceiptError;
module.exports.resolveCurrentEngineStatus = resolveCurrentEngineStatus;
