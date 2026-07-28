'use strict';

/**
 * Payment Module Milestone 5 — Runtime Integration verification.
 * Prints PAYMENT_M5_VERIFY_OK on success.
 */
require('dotenv').config();

const fs = require('fs');
const path = require('path');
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
const paymentRuntime = require('../services/payment/paymentRuntime');
const plotPaymentService = require('../services/plotSalesEngine/paymentService');
const installmentPaymentService = require('../services/installmentPaymentService');
const financeModuleService = require('../services/financeModuleService');
const websitePaymentService = require('../services/paymentService');

const LAYOUT_REF = 'LYT-M5-PAY';
const PLOT_REF = 'PLT-M5-PAY-RT';

function assert(failures, condition, label) {
  if (!condition) failures.push(label);
}

async function cleanupPaymentsForBooking(bookingId) {
  const payments = await Payment.findAll({ where: { bookingId }, paranoid: false });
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
    await Installment.destroy({ where: { scheduleId: schedule.id }, force: true }).catch(() => undefined);
    await schedule.destroy({ force: true }).catch(() => undefined);
  }
  await BookingInstallment.destroy({ where: { bookingId }, force: true }).catch(() => undefined);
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
      plotNumber: 'M5-P1',
      layoutRef: LAYOUT_REF,
      ventureRef: 'VNT-M5-PAY',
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
      metadata: { source: 'pay-m5-verify' },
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
    customerName: `Pay M5 Customer ${mobileSuffix}`,
    mobile: `9999944${mobileSuffix}`,
    email: `paym5${mobileSuffix}@example.com`,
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
  return { booking: converted.booking, plot: await PlotInventoryPlot.findOne({ where: { plotRef: PLOT_REF } }) };
}

function scanFacadeDelegation(failures) {
  const files = [
    path.join(__dirname, '../services/plotSalesEngine/paymentService.js'),
    path.join(__dirname, '../services/installmentPaymentService.js'),
    path.join(__dirname, '../services/financeModuleService.js'),
    path.join(__dirname, '../services/payment/paymentRuntime.js'),
  ];

  for (const file of files) {
    const src = fs.readFileSync(file, 'utf8');
    const base = path.basename(file);

    assert(failures, !/\bPlotInventoryPlot\.update\b/.test(src), `no_plot_model_update:${base}`);
    assert(failures, !/\bplot\.update\s*\(/.test(src), `no_plot_instance_update:${base}`);

    // Money facades must not assign Booking totals directly
    assert(
      failures,
      !/bookingRepository\.updateById\([^)]*totalPaid/.test(src)
        && !/\.update\(\s*\{[^}]*totalPaid/.test(src.replace(/\n/g, ' ')),
      `no_direct_booking_totalPaid:${base}`
    );
  }

  const plotPay = fs.readFileSync(files[0], 'utf8');
  const installment = fs.readFileSync(files[1], 'utf8');
  const finance = fs.readFileSync(files[2], 'utf8');
  const runtime = fs.readFileSync(files[3], 'utf8');

  assert(failures, /paymentRuntime|paymentEngine/.test(plotPay), 'plot_pay_delegates');
  assert(failures, !/paymentRepository\.create/.test(plotPay), 'plot_pay_no_repo_create');
  assert(failures, /paymentEngine|paymentRuntime/.test(installment), 'installment_delegates');
  assert(failures, /receiptInstallmentEngine|createSchedule/.test(finance), 'finance_schedule_delegates');
  assert(failures, /postPayment/.test(runtime), 'runtime_posts');
  assert(failures, /generateReceipt/.test(runtime), 'runtime_receipt');
  assert(failures, /allocatePayment/.test(runtime), 'runtime_allocate');
  assert(failures, /applyPaymentPosted/.test(
    fs.readFileSync(path.join(__dirname, '../services/payment/paymentEngine.js'), 'utf8')
  ), 'engine_booking_apply');
}

async function main() {
  const failures = [];
  await sequelize.authenticate();
  await migrateBookingModuleV1();
  await migratePaymentModuleV1();
  await cleanup();
  await ensurePlot();

  // --- Wiring ---
  assert(failures, plotPaymentService.engine === paymentEngine, 'plot_facade_engine');
  assert(failures, plotPaymentService.receiptEngine === receiptInstallmentEngine, 'plot_facade_receipt');
  assert(failures, plotPaymentService.runtime === paymentRuntime, 'plot_facade_runtime');
  assert(failures, installmentPaymentService.engine === paymentEngine, 'inst_facade_engine');
  assert(failures, financeModuleService.paymentEngine === paymentEngine, 'finance_facade_engine');
  assert(failures, websitePaymentService.engine === paymentEngine, 'website_facade_engine');
  scanFacadeDelegation(failures);

  const { booking, plot } = await makeConfirmedBooking('01');

  // Schedule via finance facade → receiptInstallmentEngine
  const scheduleRows = await financeModuleService.ensureInstallmentSchedule(booking, [
    { installmentNumber: 1, amount: 50000, dueDate: '2026-08-01' },
    { installmentNumber: 2, amount: 100000, dueDate: '2026-09-01' },
    { installmentNumber: 3, amount: 150000, dueDate: '2026-10-01' },
  ], { id: null });
  assert(failures, scheduleRows.length === 3, `schedule_rows:${scheduleRows.length}`);
  const canonical = await InstallmentSchedule.findOne({ where: { bookingId: booking.id } });
  assert(failures, Boolean(canonical), 'canonical_schedule');

  const paidBefore = Number(booking.totalPaid || 0);

  // Offline payment via plot facade → full pipeline
  const offline = await plotPaymentService.recordOfflinePayment({
    bookingId: booking.id,
    amount: 50000,
    paymentMethod: 'CASH',
    notes: 'm5 offline',
    actorUser: null,
  });
  assert(failures, Boolean(offline.payment?.id), 'offline_payment');
  assert(failures, offline.payment.status === 'SUCCESS', `offline_legacy:${offline.payment.status}`);

  const postedRow = await Payment.findByPk(offline.payment.id);
  assert(failures, postedRow.paymentStatus === 'POSTED', `offline_engine:${postedRow.paymentStatus}`);

  const receiptCount = await PaymentReceipt.count({
    where: { paymentId: postedRow.id, receiptStatus: 'ISSUED' },
  });
  assert(failures, receiptCount === 1, `receipt_delegated:${receiptCount}`);

  const allocCount = await PaymentAllocation.count({ where: { paymentId: postedRow.id } });
  assert(failures, allocCount >= 1, `alloc_delegated:${allocCount}`);

  const bookingAfter = await Booking.findByPk(booking.id);
  assert(
    failures,
    Number(bookingAfter.totalPaid) === paidBefore + 50000,
    `booking_apply:${bookingAfter.totalPaid}`
  );
  const projection = await BookingPaymentProjection.findOne({ where: { bookingId: booking.id } });
  assert(
    failures,
    projection?.metadata?.appliedPaymentIds?.map(Number).includes(Number(postedRow.id)),
    'booking_apply_payment_id'
  );

  // Legacy installment dual-write
  const legacy1 = await BookingInstallment.findOne({
    where: { bookingId: booking.id, installmentNumber: 1 },
  });
  assert(failures, legacy1?.status === 'PAID', `legacy_alloc:${legacy1?.status}`);

  // Transaction reuse
  let reused = false;
  await sequelize.transaction(async (transaction) => {
    const settled = await paymentRuntime.recordPostedPayment({
      bookingId: booking.id,
      amount: 25000,
      paymentMethod: 'CASH',
      referenceNumber: 'M5-TX-REUSE',
      allocate: { mode: 'FIFO' },
      transaction,
    });
    reused = Boolean(settled.payment?.id);
    assert(failures, settled.payment.paymentStatus === 'POSTED', 'tx_reuse_posted');
  });
  assert(failures, reused, 'tx_reuse_ok');

  // Rollback
  const beforePayments = await Payment.count({ where: { bookingId: booking.id } });
  try {
    await sequelize.transaction(async (transaction) => {
      await paymentRuntime.recordPostedPayment({
        bookingId: booking.id,
        amount: 1000,
        paymentMethod: 'CASH',
        paymentNumber: 'PAY-M5-ROLLBACK',
        referenceNumber: 'M5-ROLLBACK',
        allocate: false,
        transaction,
      });
      throw new Error('M5_FORCED_ROLLBACK');
    });
  } catch (error) {
    assert(failures, error.message === 'M5_FORCED_ROLLBACK', 'rollback_threw');
  }
  const afterPayments = await Payment.count({ where: { bookingId: booking.id } });
  assert(failures, afterPayments === beforePayments, `rollback_count:${beforePayments}->${afterPayments}`);
  const rollbackRow = await Payment.findOne({ where: { paymentNumber: 'PAY-M5-ROLLBACK' } });
  assert(failures, rollbackRow == null, 'rollback_no_row');

  // Plot unchanged by payment facade money path (still Booked from booking convert)
  const plotAfter = await PlotInventoryPlot.findOne({ where: { plotRef: PLOT_REF } });
  assert(failures, plotAfter.status === 'Booked' || plotAfter.status === 'Reserved' || plotAfter.lifecycleStatus === 'BOOKED', `plot_ok:${plotAfter.status}`);
  assert(failures, Number(plotAfter.activeBookingId) === Number(booking.id), 'plot_pointer_intact');

  // Advance via facade
  const advance = await plotPaymentService.recordAdvance({
    booking: await Booking.findByPk(booking.id),
    plot,
    amount: 10000,
    actorUser: null,
  });
  assert(failures, advance.paymentStatus === 'POSTED', `advance_posted:${advance.paymentStatus}`);

  // Website payment service wires to engines
  assert(
    failures,
    typeof websitePaymentService.initiate === 'function'
      && websitePaymentService.runtime === paymentRuntime,
    'website_runtime'
  );

  await cleanup();

  if (failures.length) {
    console.error('PAYMENT_M5_VERIFY_FAILED');
    for (const failure of failures) console.error(` - ${failure}`);
    process.exitCode = 1;
    return;
  }

  console.log('PAYMENT_M5_VERIFY_OK');
}

main()
  .catch((error) => {
    console.error('PAYMENT_M5_VERIFY_FAILED');
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await sequelize.close().catch(() => undefined);
  });
