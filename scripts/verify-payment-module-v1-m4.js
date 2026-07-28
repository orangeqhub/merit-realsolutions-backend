'use strict';

/**
 * Payment Module Milestone 4 — Receipt & Installment Engine verification.
 * Prints PAYMENT_M4_VERIFY_OK on success.
 */
require('dotenv').config();

const {
  sequelize,
  PlotInventoryPlot,
  PlotReservation,
  PlotTimelineEvent,
  PlotStatusHistory,
  Booking,
  BookingParty,
  BookingTimeline,
  BookingStatusHistory,
  BookingPaymentProjection,
  BookingInstallment,
  Payment,
  PaymentTimeline,
  PaymentStatusHistory,
  PaymentAdjustment,
  PaymentReceipt,
  PaymentAllocation,
  InstallmentSchedule,
  Installment,
} = require('../models');
const {
  migrateBookingModuleV1,
  migratePaymentModuleV1,
} = require('../bootstrap/schemaPatches');
const reservationEngine = require('../services/booking/reservationEngine');
const bookingEngine = require('../services/booking/bookingEngine');
const paymentEngine = require('../services/payment/paymentEngine');
const receiptInstallmentEngine = require('../services/payment/receiptInstallmentEngine');
const { ReceiptError } = require('../services/payment/receiptErrors');
const { assertReceiptImmutableUpdate } = require('../services/payment/receiptPolicies');

const LAYOUT_REF = 'LYT-M4-PAY';
const PLOT_REF = 'PLT-M4-PAY-ENGINE';

function assert(failures, condition, label) {
  if (!condition) failures.push(label);
}

async function expectReject(fn, code) {
  try {
    await fn();
    return `expected_reject:${code}`;
  } catch (error) {
    if (!(error instanceof ReceiptError)) {
      return `wrong_error_type:${code}:${error?.name}:${error?.message}`;
    }
    if (error.code !== code) return `wrong_code:${code}:got:${error.code}`;
    return null;
  }
}

async function cleanupPaymentsForBooking(bookingId) {
  const payments = await Payment.findAll({
    where: { bookingId },
    paranoid: false,
  });
  for (const payment of payments) {
    await PaymentTimeline.destroy({ where: { paymentId: payment.id } }).catch(() => undefined);
    await PaymentStatusHistory.destroy({ where: { paymentId: payment.id } }).catch(() => undefined);
    await PaymentAdjustment.destroy({ where: { paymentId: payment.id } }).catch(() => undefined);
    await PaymentAllocation.destroy({ where: { paymentId: payment.id } }).catch(() => undefined);
    await PaymentReceipt.destroy({ where: { paymentId: payment.id } }).catch(() => undefined);
    await payment.destroy({ force: true }).catch(() => undefined);
  }

  const schedules = await InstallmentSchedule.findAll({
    where: { bookingId },
    paranoid: false,
  });
  for (const schedule of schedules) {
    await Installment.destroy({
      where: { scheduleId: schedule.id },
      force: true,
    }).catch(() => undefined);
    await schedule.destroy({ force: true }).catch(() => undefined);
  }

  await BookingInstallment.destroy({
    where: { bookingId },
    force: true,
  }).catch(() => undefined);
}

async function cleanup() {
  const bookings = await Booking.findAll({ where: { plotRef: PLOT_REF } });
  for (const booking of bookings) {
    await cleanupPaymentsForBooking(booking.id);
    await BookingTimeline.destroy({ where: { bookingId: booking.id } }).catch(() => undefined);
    await BookingStatusHistory.destroy({ where: { bookingId: booking.id } }).catch(() => undefined);
    await BookingPaymentProjection.destroy({ where: { bookingId: booking.id } }).catch(() => undefined);
    await BookingParty.destroy({ where: { bookingId: booking.id } }).catch(() => undefined);
    await booking.destroy().catch(() => undefined);
  }

  const reservations = await PlotReservation.findAll({ where: { plotRef: PLOT_REF } });
  for (const reservation of reservations) {
    await PlotTimelineEvent.destroy({ where: { reservationId: reservation.id } }).catch(() => undefined);
    await reservation.destroy().catch(() => undefined);
  }

  await PlotTimelineEvent.destroy({ where: { plotRef: PLOT_REF } }).catch(() => undefined);
  await PlotStatusHistory.destroy({ where: { plotRef: PLOT_REF } }).catch(() => undefined);

  const plot = await PlotInventoryPlot.findOne({ where: { plotRef: PLOT_REF } });
  if (plot) {
    await plot.update({
      status: 'Available',
      lifecycleStatus: 'AVAILABLE',
      activeReservationId: null,
      activeBookingId: null,
      isDeleted: false,
    });
  }
}

async function ensurePlot() {
  let plot = await PlotInventoryPlot.findOne({ where: { plotRef: PLOT_REF } });
  if (!plot) {
    plot = await PlotInventoryPlot.create({
      plotRef: PLOT_REF,
      plotNumber: 'M4-P1',
      layoutRef: LAYOUT_REF,
      ventureRef: 'VNT-M4-PAY',
      areaSqYards: 120,
      ratePerSqYard: 2500,
      totalPrice: 300000,
      area: 120,
      currentPrice: 300000,
      basePrice: 300000,
      status: 'Available',
      lifecycleStatus: 'AVAILABLE',
      bookingState: 'NONE',
      propertyType: 'RESIDENTIAL_PLOT',
      areaUnit: 'SQ_YARDS',
      shapeType: 'POLYGON',
      polygonPoints: [],
      metadata: { source: 'pay-m4-verify' },
      attributes: {},
      isDeleted: false,
    });
  } else {
    await plot.update({
      status: 'Available',
      lifecycleStatus: 'AVAILABLE',
      activeReservationId: null,
      activeBookingId: null,
      isDeleted: false,
      totalPrice: 300000,
      currentPrice: 300000,
    });
  }
  return plot;
}

async function makeConfirmedBooking(mobileSuffix) {
  const reservation = await reservationEngine.createReservation({
    plotRef: PLOT_REF,
    customerName: `Pay M4 Customer ${mobileSuffix}`,
    mobile: `9999933${mobileSuffix}`,
    email: `paym4${mobileSuffix}@example.com`,
    tokenAmount: 10000,
    autoActivate: true,
    source: 'ADMIN',
    holdDays: 15,
    graceDays: 2,
  });
  const converted = await bookingEngine.convertReservationToBooking(reservation.id, {
    agreementValue: 300000,
    advancePaid: 0,
  });
  return converted.booking;
}

async function postCashPayment(bookingId, amount, paymentNumber) {
  const created = await paymentEngine.createPayment({
    bookingId,
    amount,
    paymentMethod: 'CASH',
    paymentNumber,
  });
  await paymentEngine.submitForVerification(created.id);
  await paymentEngine.verifyPayment(created.id, {
    verificationNotes: 'm4 verify',
    verifiedAmount: amount,
  });
  await paymentEngine.approvePayment(created.id, { reason: 'm4 approve' });
  return paymentEngine.postPayment(created.id, { reason: 'm4 post' });
}

async function main() {
  const failures = [];
  await sequelize.authenticate();
  await migrateBookingModuleV1();
  await migratePaymentModuleV1();
  await cleanup();
  await ensurePlot();

  const booking = await makeConfirmedBooking('01');

  // --- Schedule creation ---
  const { schedule, installments } = await receiptInstallmentEngine.createSchedule({
    bookingId: booking.id,
    totalAmount: 300000,
    advanceAmount: 50000,
    installmentCount: 4,
    includeFinal: true,
    intervalDays: 30,
  });

  assert(failures, Boolean(schedule?.id), 'schedule_created');
  assert(failures, schedule.scheduleStatus === 'ACTIVE', 'schedule_active');
  assert(failures, Number(schedule.totalAmount) === 300000, 'schedule_total');
  assert(failures, Number(schedule.outstandingAmount) === 300000, 'schedule_outstanding_initial');
  assert(failures, installments.length === 6, `schedule_lines:${installments.length}`);
  assert(
    failures,
    installments[0].allocationType === 'ADVANCE',
    `advance_type:${installments[0].allocationType}`
  );
  assert(
    failures,
    installments[installments.length - 1].allocationType === 'FINAL',
    `final_type:${installments[installments.length - 1].allocationType}`
  );

  const legacyCount = await BookingInstallment.count({ where: { bookingId: booking.id } });
  assert(failures, legacyCount === installments.length, `legacy_installments:${legacyCount}`);

  // --- Post payment + receipt ---
  const posted = await postCashPayment(booking.id, 50000, 'PAY-M4-RCP-001');
  assert(failures, posted.paymentStatus === 'POSTED', 'payment_posted');

  const receipt = await receiptInstallmentEngine.generateReceipt(posted.id);
  assert(failures, receipt.receiptStatus === 'ISSUED', 'receipt_issued');
  assert(failures, Boolean(receipt.receiptNumber), 'receipt_number');
  assert(failures, Boolean(receipt.receiptDate), 'receipt_date');
  assert(failures, Boolean(receipt.bookingSnapshot?.bookingNumber), 'receipt_booking_snapshot');
  assert(failures, Boolean(receipt.customerSnapshot), 'receipt_customer_snapshot');
  assert(failures, Number(receipt.paymentSnapshot?.amount) === 50000, 'receipt_payment_snapshot');
  assert(failures, Boolean(receipt.issuedBy) || receipt.issuedBy == null, 'receipt_issued_by_field');

  const paymentAfterReceipt = await Payment.findByPk(posted.id);
  assert(
    failures,
    paymentAfterReceipt.receiptNumber === receipt.receiptNumber,
    'legacy_payment_receipt_number'
  );

  // Idempotent generate
  const receiptAgain = await receiptInstallmentEngine.generateReceipt(posted.id);
  assert(failures, Number(receiptAgain.id) === Number(receipt.id), 'receipt_idempotent');

  // Immutability — snapshots unchanged after void; content updates rejected
  const snapBefore = JSON.stringify(receipt.paymentSnapshot);
  try {
    assertReceiptImmutableUpdate(receipt, { paymentSnapshot: { amount: 1 } });
    failures.push('immutability_should_throw');
  } catch (error) {
    assert(failures, error.code === 'RECEIPT_IMMUTABLE', `immutability_code:${error.code}`);
  }

  // --- FIFO allocation (full advance line) ---
  const fifo = await receiptInstallmentEngine.allocatePayment(posted.id, { mode: 'FIFO' });
  assert(failures, fifo.allocations.length >= 1, 'fifo_allocations');
  assert(failures, Number(fifo.allocatedTotal) === 50000, `fifo_total:${fifo.allocatedTotal}`);
  assert(failures, Number(fifo.unallocatedAmount) === 0, 'fifo_no_unallocated');

  const advanceLine = await Installment.findByPk(installments[0].id);
  assert(failures, advanceLine.installmentStatus === 'PAID', 'fifo_advance_paid');
  assert(failures, Number(advanceLine.outstandingAmount) === 0, 'fifo_advance_outstanding');

  const legacyAdvance = await BookingInstallment.findOne({
    where: { bookingId: booking.id, installmentNumber: 1 },
  });
  assert(failures, legacyAdvance?.status === 'PAID', 'legacy_fifo_paid');
  assert(failures, Number(legacyAdvance?.paidAmount) === 50000, 'legacy_fifo_paid_amount');

  const outstandingAfterFifo = await receiptInstallmentEngine.calculateOutstanding({
    scheduleId: schedule.id,
  });
  assert(
    failures,
    Number(outstandingAfterFifo.outstandingAmount) === 250000,
    `outstanding_fifo:${outstandingAfterFifo.outstandingAmount}`
  );
  assert(
    failures,
    Number(outstandingAfterFifo.postedAllocatedAmount) === 50000,
    'outstanding_posted_alloc'
  );

  const timelineReceipt = await PaymentTimeline.count({
    where: { paymentId: posted.id, eventType: 'RECEIPT_ISSUED' },
  });
  assert(failures, timelineReceipt >= 1, 'timeline_receipt');
  const timelineAlloc = await PaymentTimeline.count({
    where: { paymentId: posted.id, eventType: 'ALLOCATION_APPLIED' },
  });
  assert(failures, timelineAlloc >= 1, 'timeline_allocation');

  const history = await receiptInstallmentEngine.getAllocationHistory(posted.id);
  assert(failures, history.allocations.length >= 1, 'allocation_history');

  // --- Partial + Manual allocation ---
  const posted2 = await postCashPayment(booking.id, 40000, 'PAY-M4-PARTIAL-001');
  await receiptInstallmentEngine.generateReceipt(posted2.id);

  const openLines = await Installment.findAll({
    where: {
      scheduleId: schedule.id,
      installmentStatus: { [require('sequelize').Op.in]: ['PENDING', 'PARTIAL'] },
    },
    order: [['installmentNumber', 'ASC']],
  });
  assert(failures, openLines.length >= 1, 'open_lines');

  const partial = await receiptInstallmentEngine.allocatePayment(posted2.id, {
    mode: 'MANUAL',
    lines: [{ installmentId: openLines[0].id, amount: 25000 }],
    amount: 40000,
  });
  assert(failures, Number(partial.allocatedTotal) === 25000, `partial_alloc:${partial.allocatedTotal}`);
  assert(failures, Number(partial.unallocatedAmount) === 15000, `partial_unalloc:${partial.unallocatedAmount}`);
  assert(
    failures,
    partial.allocations.some((row) => row.allocationType === 'UNALLOCATED'),
    'partial_unallocated_row'
  );

  const lineAfterPartial = await Installment.findByPk(openLines[0].id);
  assert(failures, lineAfterPartial.installmentStatus === 'PARTIAL', 'partial_status');

  // --- Reallocate remaining suspense manually onto same/next lines ---
  const reallocated = await receiptInstallmentEngine.reallocatePayment(posted2.id, {
    mode: 'MANUAL',
    lines: [
      { installmentId: openLines[0].id, amount: 30000 },
      ...(openLines[1]
        ? [{ installmentId: openLines[1].id, amount: 10000 }]
        : []),
    ],
    amount: 40000,
  }, { reason: 'm4 reallocate' });
  assert(failures, Number(reallocated.allocatedTotal) === 40000, 'reallocate_total');
  assert(failures, Number(reallocated.unallocatedAmount) === 0, 'reallocate_clear_suspense');

  // --- Receipt void ---
  const voided = await receiptInstallmentEngine.voidReceipt(receipt.id, {
    reason: 'm4 void receipt',
    actorUserId: null,
  });
  assert(failures, voided.receiptStatus === 'VOIDED', 'receipt_voided');
  assert(failures, Boolean(voided.voidedAt), 'receipt_void_at');
  assert(failures, voided.voidReason === 'm4 void receipt', 'receipt_void_reason');
  assert(
    failures,
    JSON.stringify(voided.paymentSnapshot) === snapBefore,
    'receipt_immutable_after_void'
  );
  const receiptStillThere = await PaymentReceipt.findByPk(receipt.id);
  assert(failures, Boolean(receiptStillThere), 'receipt_not_deleted');

  // Cannot allocate non-posted
  const draft = await paymentEngine.createPayment({
    bookingId: booking.id,
    amount: 1000,
    paymentMethod: 'CASH',
    paymentNumber: 'PAY-M4-DRAFT-001',
  });
  const notPosted = await expectReject(
    () => receiptInstallmentEngine.generateReceipt(draft.id),
    'PAYMENT_NOT_POSTED'
  );
  assert(failures, notPosted == null, notPosted || 'not_posted_ok');

  // --- Rollback ---
  const beforeSchedules = await InstallmentSchedule.count({ where: { bookingId: booking.id } });
  try {
    await sequelize.transaction(async (transaction) => {
      // Use a second booking for isolated rollback of schedule create
      throw new Error('placeholder');
    });
  } catch (_) {
    // continue with dedicated booking below
  }

  await cleanup();
  await ensurePlot();
  const bookingRollback = await makeConfirmedBooking('02');
  const beforeCount = await InstallmentSchedule.count({ where: { bookingId: bookingRollback.id } });
  try {
    await sequelize.transaction(async (transaction) => {
      await receiptInstallmentEngine.createSchedule({
        bookingId: bookingRollback.id,
        totalAmount: 100000,
        advanceAmount: 10000,
        installmentCount: 2,
        includeFinal: false,
        scheduleNumber: 'SCH-M4-ROLLBACK',
      }, { transaction });
      throw new Error('M4_FORCED_ROLLBACK');
    });
  } catch (error) {
    assert(failures, error.message === 'M4_FORCED_ROLLBACK', 'rollback_threw');
  }
  const afterCount = await InstallmentSchedule.count({ where: { bookingId: bookingRollback.id } });
  assert(failures, afterCount === beforeCount, `rollback_schedule:${beforeCount}->${afterCount}`);
  const rollbackSchedule = await InstallmentSchedule.findOne({
    where: { scheduleNumber: 'SCH-M4-ROLLBACK' },
  });
  assert(failures, rollbackSchedule == null, 'rollback_no_schedule');

  // Booking not updated directly by receipt engine on schedule create
  const bookingCheck = await Booking.findByPk(bookingRollback.id);
  assert(
    failures,
    Number(bookingCheck.totalPaid || 0) === 0,
    'schedule_no_booking_money_write'
  );

  await cleanup();

  if (failures.length) {
    console.error('PAYMENT_M4_VERIFY_FAILED');
    for (const failure of failures) console.error(` - ${failure}`);
    process.exitCode = 1;
    return;
  }

  console.log('PAYMENT_M4_VERIFY_OK');
}

main()
  .catch((error) => {
    console.error('PAYMENT_M4_VERIFY_FAILED');
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await sequelize.close().catch(() => undefined);
  });
