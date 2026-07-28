'use strict';

/**
 * Payment Module Milestone 3 — Payment Engine verification.
 * Prints PAYMENT_M3_VERIFY_OK on success.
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
  Payment,
  PaymentTimeline,
  PaymentStatusHistory,
  PaymentAdjustment,
  PaymentReceipt,
  PaymentAllocation,
} = require('../models');
const {
  migrateBookingModuleV1,
  migratePaymentModuleV1,
} = require('../bootstrap/schemaPatches');
const reservationEngine = require('../services/booking/reservationEngine');
const bookingEngine = require('../services/booking/bookingEngine');
const paymentEngine = require('../services/payment/paymentEngine');
const { PaymentError } = require('../services/payment/paymentErrors');
const { resolveCurrentEngineStatus } = require('../services/payment/paymentTransitions');

const LAYOUT_REF = 'LYT-M3-PAY';
const PLOT_REF = 'PLT-M3-PAY-ENGINE';

function assert(failures, condition, label) {
  if (!condition) failures.push(label);
}

async function expectReject(fn, code) {
  try {
    await fn();
    return `expected_reject:${code}`;
  } catch (error) {
    if (!(error instanceof PaymentError)) {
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
    if (PaymentReceipt) {
      await PaymentReceipt.destroy({ where: { paymentId: payment.id } }).catch(() => undefined);
    }
    if (PaymentAllocation) {
      await PaymentAllocation.destroy({ where: { paymentId: payment.id } }).catch(() => undefined);
    }
    await payment.destroy({ force: true }).catch(() => undefined);
  }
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
      plotNumber: 'M3-P1',
      layoutRef: LAYOUT_REF,
      ventureRef: 'VNT-M3-PAY',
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
      metadata: { source: 'pay-m3-verify' },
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
    customerName: `Pay M3 Customer ${mobileSuffix}`,
    mobile: `9999922${mobileSuffix}`,
    email: `paym3${mobileSuffix}@example.com`,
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

async function main() {
  const failures = [];
  await sequelize.authenticate();
  await migrateBookingModuleV1();
  await migratePaymentModuleV1();
  await cleanup();
  await ensurePlot();

  // Matrix smoke
  assert(failures, paymentEngine.canTransition('CREATED', 'PENDING_VERIFICATION'), 'matrix_created_pending');
  assert(failures, paymentEngine.canTransition('VERIFIED', 'APPROVED'), 'matrix_verified_approved');
  assert(failures, paymentEngine.canTransition('APPROVED', 'POSTED'), 'matrix_approved_posted');
  assert(failures, paymentEngine.canTransition('POSTED', 'REVERSED'), 'matrix_posted_reversed');
  assert(failures, !paymentEngine.canTransition('POSTED', 'VOID'), 'matrix_posted_void_block');
  assert(failures, !paymentEngine.canTransition('REJECTED', 'APPROVED'), 'matrix_rejected_terminal');

  const booking = await makeConfirmedBooking('01');
  const bookingPaidBefore = Number(booking.totalPaid || 0);

  // --- Create ---
  const created = await paymentEngine.createPayment({
    bookingId: booking.id,
    amount: 50000,
    paymentMethod: 'CASH',
    remarks: 'm3 cash create',
  });
  assert(failures, created.paymentStatus === 'CREATED', `create_status:${created.paymentStatus}`);
  assert(failures, created.status === 'INITIATED', `create_legacy:${created.status}`);
  assert(failures, Number(created.amount) === 50000, 'create_amount');
  assert(failures, Boolean(created.paymentNumber), 'create_payment_number');
  assert(failures, Number(created.bookingId) === Number(booking.id), 'create_booking_link');

  const bookingAfterCreate = await Booking.findByPk(booking.id);
  assert(
    failures,
    Number(bookingAfterCreate.totalPaid || 0) === bookingPaidBefore,
    'create_no_booking_update'
  );

  const timelineCreate = await PaymentTimeline.count({ where: { paymentId: created.id } });
  assert(failures, timelineCreate >= 1, `timeline_create:${timelineCreate}`);
  const historyCreate = await PaymentStatusHistory.count({ where: { paymentId: created.id } });
  assert(failures, historyCreate >= 1, `history_create:${historyCreate}`);

  // --- Duplicate prevention ---
  const dup = await expectReject(
    () => paymentEngine.createPayment({
      bookingId: booking.id,
      amount: 1000,
      paymentMethod: 'CASH',
      paymentNumber: created.paymentNumber,
    }),
    'DUPLICATE_PAYMENT_NUMBER'
  );
  assert(failures, dup == null, dup || 'dup_ok');

  // --- Verification workflow ---
  const pending = await paymentEngine.submitForVerification(created.id);
  assert(failures, pending.paymentStatus === 'PENDING_VERIFICATION', 'submit_status');
  assert(failures, pending.status === 'PENDING_APPROVAL', 'submit_legacy');

  const verified = await paymentEngine.verifyPayment(created.id, {
    verificationNotes: 'Cash counted and matched',
    verifiedAmount: 50000,
  });
  assert(failures, verified.paymentStatus === 'VERIFIED', 'verify_status');
  assert(failures, Boolean(verified.verifiedAt), 'verify_at');
  assert(failures, Number(verified.verifiedAmount) === 50000, 'verify_amount');
  assert(
    failures,
    String(verified.verificationNotes || '').includes('Cash counted'),
    'verify_notes'
  );

  // --- Approval ---
  const approved = await paymentEngine.approvePayment(created.id, {
    reason: 'm3 approve',
  });
  assert(failures, approved.paymentStatus === 'APPROVED', 'approve_status');
  assert(failures, approved.status === 'APPROVED', 'approve_legacy');
  assert(failures, Boolean(approved.approvedAt), 'approve_at');

  const bookingBeforePost = await Booking.findByPk(booking.id);
  const paidBeforePost = Number(bookingBeforePost.totalPaid || 0);

  // --- Posting + Booking Apply ---
  const posted = await paymentEngine.postPayment(created.id, {
    reason: 'm3 post',
  });
  assert(failures, posted.paymentStatus === 'POSTED', 'post_status');
  assert(failures, posted.status === 'SUCCESS', 'post_legacy');
  assert(failures, Boolean(posted.postedAt), 'post_at');

  const bookingAfterPost = await Booking.findByPk(booking.id);
  assert(
    failures,
    Number(bookingAfterPost.totalPaid) === paidBeforePost + 50000,
    `booking_apply_paid:${bookingAfterPost.totalPaid}`
  );
  assert(
    failures,
    ['PARTIALLY_PAID', 'FULLY_PAID'].includes(bookingAfterPost.bookingStatus),
    `booking_apply_status:${bookingAfterPost.bookingStatus}`
  );

  const projection = await BookingPaymentProjection.findOne({ where: { bookingId: booking.id } });
  assert(failures, Boolean(projection), 'projection_exists');
  assert(
    failures,
    Array.isArray(projection.metadata?.appliedPaymentIds)
      && projection.metadata.appliedPaymentIds.map(Number).includes(Number(posted.id)),
    'booking_apply_payment_id'
  );
  assert(
    failures,
    Number(projection.totalPaidProjected) === paidBeforePost + 50000,
    'projection_paid'
  );

  // No receipt / allocation in M3
  if (PaymentReceipt) {
    const receipts = await PaymentReceipt.count({ where: { paymentId: posted.id } });
    assert(failures, receipts === 0, `no_receipts:${receipts}`);
  }
  if (PaymentAllocation) {
    const allocations = await PaymentAllocation.count({ where: { paymentId: posted.id } });
    assert(failures, allocations === 0, `no_allocations:${allocations}`);
  }

  // Timeline / status history after happy path
  const timelinePosted = await PaymentTimeline.count({ where: { paymentId: posted.id } });
  assert(failures, timelinePosted >= 5, `timeline_posted:${timelinePosted}`);
  const historyPosted = await PaymentStatusHistory.count({ where: { paymentId: posted.id } });
  assert(failures, historyPosted >= 5, `history_posted:${historyPosted}`);

  // --- Reversal ---
  const originalAmount = Number(posted.amount);
  const reversedResult = await paymentEngine.reversePayment(posted.id, {
    reason: 'm3 reverse',
  });
  const reversed = reversedResult.payment;
  assert(failures, reversed.paymentStatus === 'REVERSED', 'reverse_status');
  assert(failures, reversed.status === 'FAILED', 'reverse_legacy');
  assert(failures, Number(reversed.amount) === originalAmount, 'reverse_immutable_amount');
  assert(failures, Boolean(reversedResult.adjustment), 'reverse_adjustment');
  assert(
    failures,
    reversedResult.adjustment.adjustmentType === 'REVERSAL',
    'reverse_adjustment_type'
  );

  const bookingAfterReverse = await Booking.findByPk(booking.id);
  assert(
    failures,
    Number(bookingAfterReverse.totalPaid) === paidBeforePost,
    `reverse_booking_paid:${bookingAfterReverse.totalPaid}`
  );

  // --- Rejection path ---
  await cleanup();
  await ensurePlot();
  const booking2 = await makeConfirmedBooking('02');
  const toReject = await paymentEngine.createPayment({
    bookingId: booking2.id,
    amount: 15000,
    paymentMethod: 'UPI',
    referenceNumber: 'UPI-M3-REJECT-001',
  });
  await paymentEngine.submitForVerification(toReject.id);
  const rejected = await paymentEngine.rejectPayment(toReject.id, {
    reason: 'm3 reject reason',
  });
  assert(failures, rejected.paymentStatus === 'REJECTED', 'reject_status');
  assert(failures, rejected.status === 'REJECTED', 'reject_legacy');
  assert(failures, Boolean(rejected.rejectedAt), 'reject_at');
  const rejectHistory = await PaymentStatusHistory.findOne({
    where: { paymentId: rejected.id, toStatus: 'REJECTED' },
    order: [['id', 'DESC']],
  });
  assert(failures, rejectHistory?.reason === 'm3 reject reason', 'reject_reason_history');

  // --- Void path ---
  const toVoid = await paymentEngine.createPayment({
    bookingId: booking2.id,
    amount: 8000,
    paymentMethod: 'CASH',
  });
  const voided = await paymentEngine.voidPayment(toVoid.id, {
    reason: 'm3 void reason',
  });
  assert(failures, voided.paymentStatus === 'VOID', 'void_status');
  assert(failures, voided.status === 'FAILED', 'void_legacy');
  const stillExists = await Payment.findByPk(voided.id);
  assert(failures, Boolean(stillExists), 'void_no_physical_delete');
  assert(failures, resolveCurrentEngineStatus(stillExists) === 'VOID', 'void_status_resolve');

  // Posted cannot void without override
  const toPost = await paymentEngine.createPayment({
    bookingId: booking2.id,
    amount: 12000,
    paymentMethod: 'BANK_TRANSFER',
    referenceNumber: 'NEFT-M3-VOID-001',
  });
  await paymentEngine.submitForVerification(toPost.id);
  await paymentEngine.verifyPayment(toPost.id, { verificationNotes: 'bank ok' });
  await paymentEngine.approvePayment(toPost.id);
  await paymentEngine.postPayment(toPost.id);
  const voidPosted = await expectReject(
    () => paymentEngine.voidPayment(toPost.id, { reason: 'should fail' }),
    'PAYMENT_REVERSAL_INVALID'
  );
  assert(failures, voidPosted == null, voidPosted || 'void_posted_blocked');

  // --- Cheque verify path ---
  const cheque = await paymentEngine.createPayment({
    bookingId: booking2.id,
    amount: 25000,
    paymentMethod: 'CHEQUE',
    referenceNumber: 'CHQ-778899',
  });
  await paymentEngine.submitForVerification(cheque.id);
  const chequeVerified = await paymentEngine.verifyPayment(cheque.id, {
    verificationNotes: 'Cheque verified cleared',
  });
  assert(failures, chequeVerified.paymentStatus === 'VERIFIED', 'cheque_verified');

  // --- Rollback ---
  const beforeCount = await Payment.count({ where: { bookingId: booking2.id } });
  try {
    await sequelize.transaction(async (transaction) => {
      await paymentEngine.createPayment({
        bookingId: booking2.id,
        amount: 999,
        paymentMethod: 'CASH',
        paymentNumber: 'PAY-M3-ROLLBACK',
      }, { transaction });
      throw new Error('M3_FORCED_ROLLBACK');
    });
  } catch (error) {
    assert(failures, error.message === 'M3_FORCED_ROLLBACK', 'rollback_threw');
  }
  const afterCount = await Payment.count({ where: { bookingId: booking2.id } });
  assert(failures, afterCount === beforeCount, `rollback_count:${beforeCount}->${afterCount}`);
  const rollbackRow = await Payment.findOne({ where: { paymentNumber: 'PAY-M3-ROLLBACK' } });
  assert(failures, rollbackRow == null, 'rollback_no_row');

  // --- Validation rejects ---
  const badAmount = await expectReject(
    () => paymentEngine.createPayment({
      bookingId: booking2.id,
      amount: 0,
      paymentMethod: 'CASH',
    }),
    'VALIDATION_ERROR'
  );
  assert(failures, badAmount == null, badAmount || 'bad_amount_ok');

  const badRef = await expectReject(
    () => paymentEngine.createPayment({
      bookingId: booking2.id,
      amount: 1000,
      paymentMethod: 'UPI',
    }),
    'VALIDATION_ERROR'
  );
  assert(failures, badRef == null, badRef || 'bad_ref_ok');

  // Cleanup fixture data
  await cleanup();

  if (failures.length) {
    console.error('PAYMENT_M3_VERIFY_FAILED');
    for (const failure of failures) console.error(` - ${failure}`);
    process.exitCode = 1;
    return;
  }

  console.log('PAYMENT_M3_VERIFY_OK');
}

main()
  .catch((error) => {
    console.error('PAYMENT_M3_VERIFY_FAILED');
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await sequelize.close().catch(() => undefined);
  });
