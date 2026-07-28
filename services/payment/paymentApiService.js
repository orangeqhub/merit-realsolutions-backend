'use strict';

/**
 * Payment Module API service (M6/M7).
 * Reads + DTO shaping + orchestration into engines/runtime.
 * No lifecycle business rules beyond delegation.
 *
 * Security (M7):
 * - Updates are allowlisted (PAYMENT_UPDATE_ALLOWLIST)
 * - Posted / terminal payments cannot be field-updated
 * - Receipts have no content-update API (void only)
 * - List responses omit gatewayPayload
 *
 * Performance (M7):
 * - List endpoints always paginated (page/limit capped in validation)
 * - List queries avoid eager loading / N+1
 * - Detail nested resources loaded in parallel with limits
 */

const { Op } = require('sequelize');
const {
  Payment,
  PaymentReceipt,
  PaymentTimeline,
  PaymentStatusHistory,
  PaymentAllocation,
  InstallmentSchedule,
  Installment,
  Booking,
} = require('../../models');
const paymentEngine = require('./paymentEngine');
const receiptInstallmentEngine = require('./receiptInstallmentEngine');
const paymentRuntime = require('./paymentRuntime');
const { PaymentError, paymentNotFound } = require('./paymentErrors');
const { receiptNotFound } = require('./receiptErrors');
const { resolveCurrentEngineStatus } = require('./paymentTransitions');

/** Attributes excluded from list DTOs (sensitive / heavy). */
const LIST_OMIT_FIELDS = Object.freeze([
  'gatewayPayload',
  'proofOfPaymentUrl',
  'attributes',
]);

function toPlain(row) {
  if (!row) return null;
  return typeof row.get === 'function' ? row.get({ plain: true }) : row;
}

function serializePayment(payment, { list = false } = {}) {
  const plain = toPlain(payment);
  if (!plain) return null;
  const data = {
    ...plain,
    paymentStatus: resolveCurrentEngineStatus(plain),
  };
  if (list) {
    for (const field of LIST_OMIT_FIELDS) {
      delete data[field];
    }
  }
  return data;
}

async function loadPaymentOrThrow(idOrNumber) {
  const raw = String(idOrNumber || '').trim();
  if (!raw) throw paymentNotFound(idOrNumber);

  let payment = null;
  if (/^\d+$/.test(raw)) {
    payment = await Payment.findByPk(Number(raw));
  } else {
    payment = await Payment.findOne({
      where: {
        [Op.or]: [
          { paymentNumber: raw },
          { uuid: raw },
          { receiptNumber: raw },
        ],
      },
    });
  }
  if (!payment || payment.isDeleted) throw paymentNotFound(idOrNumber);
  return payment;
}

async function createPayment(payload, actorUserId = null) {
  const payment = await paymentEngine.createPayment(payload, { actorUserId });
  return serializePayment(payment);
}

async function getPayment(idOrNumber) {
  const payment = await loadPaymentOrThrow(idOrNumber);
  const [receipts, allocations, timeline, statusHistory] = await Promise.all([
    PaymentReceipt.findAll({
      where: { paymentId: payment.id },
      order: [['id', 'DESC']],
    }),
    PaymentAllocation.findAll({
      where: { paymentId: payment.id },
      order: [['allocationOrder', 'ASC'], ['id', 'ASC']],
    }),
    PaymentTimeline.findAll({
      where: { paymentId: payment.id },
      order: [['createdAt', 'DESC'], ['id', 'DESC']],
      limit: 50,
    }),
    PaymentStatusHistory.findAll({
      where: { paymentId: payment.id },
      order: [['createdAt', 'DESC'], ['id', 'DESC']],
      limit: 50,
    }),
  ]);

  return {
    ...serializePayment(payment),
    receipts: receipts.map(toPlain),
    allocations: allocations.map(toPlain),
    timeline: timeline.map(toPlain),
    statusHistory: statusHistory.map(toPlain),
  };
}

const PAYMENT_UPDATE_ALLOWLIST = Object.freeze([
  'remarks',
  'referenceNumber',
  'paymentReference',
  'paymentMethod',
  'receiptType',
  'expectedAmount',
  'receivedAmount',
  'metadata',
]);

function sanitizeMetadataMerge(prior, incoming) {
  const base = prior && typeof prior === 'object' && !Array.isArray(prior) ? { ...prior } : {};
  if (!incoming || typeof incoming !== 'object' || Array.isArray(incoming)) return base;
  for (const [key, value] of Object.entries(incoming)) {
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
    base[key] = value;
  }
  return base;
}

async function updatePayment(idOrNumber, fields, actorUserId = null) {
  const payment = await loadPaymentOrThrow(idOrNumber);
  const status = resolveCurrentEngineStatus(payment);
  if (['POSTED', 'REJECTED', 'VOID', 'REVERSED'].includes(status)) {
    throw new PaymentError(`Payment fields cannot be updated in status ${status}`, {
      code: 'PAYMENT_UPDATE_FORBIDDEN',
      status: 409,
      details: { paymentNumber: payment.paymentNumber, status },
    });
  }

  const updates = { updatedBy: actorUserId };
  for (const key of PAYMENT_UPDATE_ALLOWLIST) {
    if (!Object.prototype.hasOwnProperty.call(fields || {}, key)) continue;
    if (key === 'metadata') {
      updates.metadata = sanitizeMetadataMerge(payment.metadata, fields.metadata);
    } else {
      updates[key] = fields[key];
    }
  }
  await payment.update(updates);
  await payment.reload();
  return serializePayment(payment);
}

async function listPayments(filters = {}) {
  // Pagination is mandatory — validation supplies defaults; harden here too.
  const page = Math.max(1, Number(filters.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(filters.limit) || 20));
  const sort = filters.sort || 'createdAt';
  const order = filters.order === 'ASC' ? 'ASC' : 'DESC';

  const where = {
    isDeleted: { [Op.or]: [false, null] },
  };

  if (filters.paymentStatus) where.paymentStatus = filters.paymentStatus;
  if (filters.paymentMethod) where.paymentMethod = filters.paymentMethod;
  if (filters.bookingId) where.bookingId = filters.bookingId;
  if (filters.customerId) where.customerId = filters.customerId;

  if (filters.dateFrom || filters.dateTo) {
    where.createdAt = {};
    if (filters.dateFrom) where.createdAt[Op.gte] = filters.dateFrom;
    if (filters.dateTo) where.createdAt[Op.lte] = filters.dateTo;
  }

  if (filters.search) {
    const like = `%${filters.search}%`;
    where[Op.and] = [
      ...(where[Op.and] || []),
      {
        [Op.or]: [
          { paymentNumber: { [Op.iLike]: like } },
          { referenceNumber: { [Op.iLike]: like } },
          { paymentReference: { [Op.iLike]: like } },
          { receiptNumber: { [Op.iLike]: like } },
          { transactionReference: { [Op.iLike]: like } },
          { remarks: { [Op.iLike]: like } },
        ],
      },
    ];
  }

  const offset = (page - 1) * limit;
  // Lean list: no includes (avoids N+1 / heavy joins); omit gatewayPayload column.
  const { rows, count } = await Payment.findAndCountAll({
    where,
    attributes: {
      exclude: ['gatewayPayload', 'attributes'],
    },
    order: [[sort, order]],
    limit,
    offset,
    distinct: true,
  });

  return {
    items: rows.map((row) => serializePayment(row, { list: true })),
    pagination: {
      page,
      limit,
      total: count,
      totalPages: Math.max(1, Math.ceil(count / limit)),
      sort,
      order,
    },
  };
}

async function submitVerification(id, payload, actorUserId = null) {
  const payment = await paymentEngine.submitForVerification(id, {
    actorUserId,
    reason: payload.reason,
    forceOverride: payload.forceOverride,
  });
  return serializePayment(payment);
}

async function verifyPayment(id, payload, actorUserId = null) {
  const payment = await paymentEngine.verifyPayment(id, {
    actorUserId,
    reason: payload.reason,
    verificationNotes: payload.verificationNotes,
    verifiedAmount: payload.verifiedAmount,
    forceOverride: payload.forceOverride,
  });
  return serializePayment(payment);
}

async function approvePayment(id, payload, actorUserId = null) {
  const payment = await paymentEngine.approvePayment(id, {
    actorUserId,
    reason: payload.reason,
    forceOverride: payload.forceOverride,
  });
  return serializePayment(payment);
}

async function postPayment(id, payload, actorUserId = null) {
  return paymentRuntime.runInTransaction(null, async (transaction) => {
    const posted = await paymentEngine.postPayment(id, {
      actorUserId,
      reason: payload.reason,
      forceOverride: payload.forceOverride,
      transaction,
    });

    if (payload.settle === false) {
      return { payment: serializePayment(posted), receipt: null, allocation: null };
    }

    const settled = await paymentRuntime.settlePostedPayment(posted.id, {
      actorUserId,
      allocate: payload.allocate,
      transaction,
    });

    return {
      payment: serializePayment(settled.payment),
      receipt: toPlain(settled.receipt),
      allocation: settled.allocation
        ? {
          allocations: (settled.allocation.allocations || []).map(toPlain),
          allocatedTotal: settled.allocation.allocatedTotal,
          unallocatedAmount: settled.allocation.unallocatedAmount,
        }
        : null,
    };
  });
}

async function rejectPayment(id, payload, actorUserId = null) {
  const payment = await paymentEngine.rejectPayment(id, {
    actorUserId,
    reason: payload.reason,
    forceOverride: payload.forceOverride,
  });
  return serializePayment(payment);
}

async function voidPayment(id, payload, actorUserId = null) {
  const payment = await paymentEngine.voidPayment(id, {
    actorUserId,
    reason: payload.reason,
    forceOverride: payload.forceOverride,
  });
  return serializePayment(payment);
}

async function reversePayment(id, payload, actorUserId = null) {
  const result = await paymentEngine.reversePayment(id, {
    actorUserId,
    reason: payload.reason,
    forceOverride: payload.forceOverride,
  });
  return {
    payment: serializePayment(result.payment),
    adjustment: toPlain(result.adjustment),
  };
}

async function getPaymentReceipt(paymentIdOrNumber) {
  const payment = await loadPaymentOrThrow(paymentIdOrNumber);
  const receipt = await PaymentReceipt.findOne({
    where: { paymentId: payment.id, receiptStatus: 'ISSUED' },
    order: [['id', 'DESC']],
  });
  if (!receipt) {
    const any = await PaymentReceipt.findOne({
      where: { paymentId: payment.id },
      order: [['id', 'DESC']],
    });
    if (!any) throw receiptNotFound(`payment:${payment.paymentNumber}`);
    return toPlain(any);
  }
  return toPlain(receipt);
}

async function listReceipts(filters = {}) {
  const page = Math.max(1, Number(filters.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(filters.limit) || 20));
  const sort = filters.sort || 'createdAt';
  const order = filters.order === 'ASC' ? 'ASC' : 'DESC';

  const where = {};
  if (filters.receiptStatus) where.receiptStatus = filters.receiptStatus;
  if (filters.paymentId) where.paymentId = filters.paymentId;

  if (filters.dateFrom || filters.dateTo) {
    where.receiptDate = {};
    if (filters.dateFrom) where.receiptDate[Op.gte] = filters.dateFrom;
    if (filters.dateTo) where.receiptDate[Op.lte] = filters.dateTo;
  }

  if (filters.search) {
    const like = `%${filters.search}%`;
    where[Op.or] = [
      { receiptNumber: { [Op.iLike]: like } },
    ];
  }

  let include = null;
  if (filters.bookingId) {
    include = [{
      model: Payment,
      as: 'payment',
      required: true,
      attributes: ['id', 'bookingId'],
      where: { bookingId: filters.bookingId },
    }];
  }

  const offset = (page - 1) * limit;
  const findOptions = {
    where,
    attributes: {
      // Snapshots can be large — keep on list for register views, exclude attributes blob
      exclude: ['attributes'],
    },
    order: [[sort, order]],
    limit,
    offset,
    distinct: true,
  };
  if (include) findOptions.include = include;

  const { rows, count } = await PaymentReceipt.findAndCountAll(findOptions);
  return {
    items: rows.map(toPlain),
    pagination: {
      page,
      limit,
      total: count,
      totalPages: Math.max(1, Math.ceil(count / limit)),
      sort,
      order,
    },
  };
}

async function voidReceipt(id, payload, actorUserId = null) {
  const receipt = await receiptInstallmentEngine.voidReceipt(id, {
    actorUserId,
    reason: payload.reason,
  });
  return toPlain(receipt);
}

async function createInstallmentSchedule(bookingId, payload, actorUserId = null) {
  const result = await receiptInstallmentEngine.createSchedule({
    bookingId,
    ...payload,
  }, { actorUserId });
  return {
    schedule: toPlain(result.schedule),
    installments: (result.installments || []).map(toPlain),
  };
}

async function getInstallmentSchedule(bookingId) {
  const raw = String(bookingId || '').trim();
  let booking = null;
  if (/^\d+$/.test(raw)) {
    booking = await Booking.findByPk(Number(raw));
  } else {
    booking = await Booking.findOne({
      where: {
        [Op.or]: [
          { bookingNumber: raw },
          { bookingReference: raw },
        ],
      },
    });
  }
  if (!booking || booking.isDeleted) {
    throw new PaymentError(`Booking not found: ${bookingId}`, {
      code: 'BOOKING_NOT_FOUND',
      status: 404,
      details: { bookingId },
    });
  }

  const schedule = await InstallmentSchedule.findOne({
    where: { bookingId: booking.id, isDeleted: false },
    include: [{
      model: Installment,
      as: 'installments',
    }],
    order: [[{ model: Installment, as: 'installments' }, 'installmentNumber', 'ASC']],
  });

  if (!schedule) {
    throw new PaymentError(`Installment schedule not found for booking: ${booking.bookingNumber}`, {
      code: 'SCHEDULE_NOT_FOUND',
      status: 404,
      details: { bookingId: booking.id },
    });
  }

  const outstanding = await receiptInstallmentEngine.calculateOutstanding({
    scheduleId: schedule.id,
  });

  return {
    ...toPlain(schedule),
    outstanding,
  };
}

async function allocatePayment(id, payload, actorUserId = null) {
  const result = await receiptInstallmentEngine.allocatePayment(id, payload, { actorUserId });
  return {
    payment: serializePayment(result.payment),
    schedule: toPlain(result.schedule),
    allocations: (result.allocations || []).map(toPlain),
    allocatedTotal: result.allocatedTotal,
    unallocatedAmount: result.unallocatedAmount,
  };
}

async function reallocatePayment(id, payload, actorUserId = null) {
  const result = await receiptInstallmentEngine.reallocatePayment(id, payload, {
    actorUserId,
    reason: payload.reason,
  });
  return {
    payment: serializePayment(result.payment),
    schedule: toPlain(result.schedule),
    allocations: (result.allocations || []).map(toPlain),
    allocatedTotal: result.allocatedTotal,
    unallocatedAmount: result.unallocatedAmount,
  };
}

async function listAllocations(id) {
  const history = await receiptInstallmentEngine.getAllocationHistory(id);
  return {
    payment: serializePayment(history.payment),
    allocations: history.allocations,
  };
}

async function listTimeline(id) {
  const payment = await loadPaymentOrThrow(id);
  const rows = await PaymentTimeline.findAll({
    where: { paymentId: payment.id },
    order: [['createdAt', 'DESC'], ['id', 'DESC']],
  });
  return rows.map(toPlain);
}

async function listStatusHistory(id) {
  const payment = await loadPaymentOrThrow(id);
  const rows = await PaymentStatusHistory.findAll({
    where: { paymentId: payment.id },
    order: [['createdAt', 'DESC'], ['id', 'DESC']],
  });
  return rows.map(toPlain);
}

module.exports = {
  PAYMENT_UPDATE_ALLOWLIST,
  createPayment,
  getPayment,
  updatePayment,
  listPayments,
  submitVerification,
  verifyPayment,
  approvePayment,
  postPayment,
  rejectPayment,
  voidPayment,
  reversePayment,
  getPaymentReceipt,
  listReceipts,
  voidReceipt,
  createInstallmentSchedule,
  getInstallmentSchedule,
  allocatePayment,
  reallocatePayment,
  listAllocations,
  listTimeline,
  listStatusHistory,
};
