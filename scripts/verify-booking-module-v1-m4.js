'use strict';

/**
 * Booking Module Milestone 4 — Booking Engine verification.
 * Prints BOOKING_M4_VERIFY_OK on success.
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
} = require('../models');
const { migrateBookingModuleV1 } = require('../bootstrap/schemaPatches');
const reservationEngine = require('../services/booking/reservationEngine');
const bookingEngine = require('../services/booking/bookingEngine');
const { BookingError } = require('../services/booking/bookingErrors');
const legacyBookingService = require('../services/plotSalesEngine/bookingService');
const plotLifecycleService = require('../services/plotSalesEngine/plotLifecycleService');
const { resolveCurrentEngineStatus } = require('../services/booking/bookingTransitions');

const LAYOUT_REF = 'LYT-M4-BKG';
const PLOT_REF = 'PLT-M4-BKG-ENGINE';

function assert(failures, condition, label) {
  if (!condition) failures.push(label);
}

async function expectReject(fn, code) {
  try {
    await fn();
    return `expected_reject:${code}`;
  } catch (error) {
    if (!(error instanceof BookingError)) {
      return `wrong_error_type:${code}:${error?.name}:${error?.message}`;
    }
    if (error.code !== code) return `wrong_code:${code}:got:${error.code}`;
    return null;
  }
}

async function cleanup() {
  const bookings = await Booking.findAll({ where: { plotRef: PLOT_REF } });
  for (const booking of bookings) {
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
      plotNumber: 'M4-B1',
      layoutRef: LAYOUT_REF,
      ventureRef: 'VNT-M4-BKG',
      areaSqYards: 150,
      ratePerSqYard: 2000,
      totalPrice: 300000,
      area: 150,
      currentPrice: 300000,
      basePrice: 300000,
      status: 'Available',
      lifecycleStatus: 'AVAILABLE',
      bookingState: 'NONE',
      propertyType: 'RESIDENTIAL_PLOT',
      areaUnit: 'SQ_YARDS',
      shapeType: 'POLYGON',
      polygonPoints: [],
      metadata: { source: 'm4-verify' },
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

async function makeActiveReservation(mobileSuffix) {
  return reservationEngine.createReservation({
    plotRef: PLOT_REF,
    customerName: `M4 Customer ${mobileSuffix}`,
    mobile: `9999911${mobileSuffix}`,
    email: `m4${mobileSuffix}@example.com`,
    tokenAmount: 10000,
    autoActivate: true,
    source: 'ADMIN',
    holdDays: 15,
    graceDays: 2,
  });
}

async function main() {
  const failures = [];
  await sequelize.authenticate();
  await migrateBookingModuleV1();
  await cleanup();
  await ensurePlot();

  // Matrix smoke
  assert(failures, bookingEngine.canTransition('CONFIRMED', 'PARTIALLY_PAID'), 'matrix_confirmed_partial');
  assert(failures, bookingEngine.canTransition('FULLY_PAID', 'REGISTERED'), 'matrix_fully_registered');
  assert(failures, !bookingEngine.canTransition('COMPLETED', 'CONFIRMED'), 'matrix_completed_block');
  assert(failures, bookingEngine.canTransition('CANCELLED', 'REOPENED'), 'matrix_reopen');

  // Convert
  const reservation = await makeActiveReservation('01');
  const converted = await bookingEngine.convertReservationToBooking(reservation.id, {
    agreementValue: 300000,
    advancePaid: 50000,
  });

  const booking = converted.booking;
  assert(failures, booking.bookingStatus === 'PARTIALLY_PAID', `convert_status:${booking.bookingStatus}`);
  assert(failures, booking.status === 'PARTIALLY_PAID', `convert_legacy:${booking.status}`);
  assert(failures, Number(booking.reservationId) === Number(reservation.id), 'convert_reservation_link');
  assert(failures, booking.entityType === 'PLOT', 'convert_entity_type');

  const resAfter = await PlotReservation.findByPk(reservation.id);
  assert(failures, resAfter.reservationStatus === 'CONVERTED', 'reservation_converted');
  assert(failures, Number(resAfter.bookingId) === Number(booking.id), 'reservation_booking_id');

  const plotAfter = await PlotInventoryPlot.findOne({ where: { plotRef: PLOT_REF } });
  assert(failures, plotAfter.status === 'Booked', `plot_booked:${plotAfter.status}`);
  assert(failures, Number(plotAfter.activeBookingId) === Number(booking.id), 'plot_active_booking');
  assert(failures, plotAfter.activeReservationId == null, 'plot_reservation_cleared');

  const projection = await BookingPaymentProjection.findOne({ where: { bookingId: booking.id } });
  assert(failures, Boolean(projection), 'projection_created');
  assert(failures, Number(projection.agreedSaleValue) === 300000, 'projection_agreed');
  assert(failures, Number(projection.totalPaidProjected) === 50000, 'projection_paid');
  assert(failures, Number(projection.remainingBalance) === 250000, 'projection_remaining');

  const parties = await BookingParty.findAll({ where: { bookingId: booking.id } });
  assert(failures, parties.some((p) => p.isPrimary && p.role === 'PRIMARY_BUYER'), 'primary_party');

  const timeline = await BookingTimeline.count({ where: { bookingId: booking.id } });
  assert(failures, timeline >= 1, `timeline:${timeline}`);
  const history = await BookingStatusHistory.count({ where: { bookingId: booking.id } });
  assert(failures, history >= 1, `status_history:${history}`);

  // Duplicate conversion
  const dup = await expectReject(
    () => bookingEngine.convertReservationToBooking(reservation.id, { agreementValue: 300000 }),
    'RESERVATION_ALREADY_CONVERTED'
  );
  assert(failures, dup == null, dup || 'dup_convert_ok');

  // Lifecycle transitions
  const fully = await bookingEngine.transition(booking.id, 'FULLY_PAID', {
    reason: 'm4 full pay mark',
  });
  assert(failures, fully.bookingStatus === 'FULLY_PAID', 'lifecycle_fully');

  const ready = await bookingEngine.transition(fully.id, 'READY_FOR_REGISTRATION', {
    reason: 'm4 ready',
  });
  assert(failures, ready.bookingStatus === 'READY_FOR_REGISTRATION', 'lifecycle_ready');

  const registered = await bookingEngine.transition(ready.id, 'REGISTERED', {
    reason: 'm4 registered',
  });
  assert(failures, registered.bookingStatus === 'REGISTERED', 'lifecycle_registered');
  const plotRegistered = await PlotInventoryPlot.findOne({ where: { plotRef: PLOT_REF } });
  assert(failures, plotRegistered.status === 'Registered', `plot_registered:${plotRegistered.status}`);

  const completed = await bookingEngine.transition(registered.id, 'COMPLETED', {
    reason: 'm4 completed',
  });
  assert(failures, completed.bookingStatus === 'COMPLETED', 'lifecycle_completed');
  assert(failures, Boolean(completed.completedAt), 'completed_at');

  // Cancel path on a fresh booking
  await cleanup();
  await ensurePlot();
  const r2 = await makeActiveReservation('02');
  const c2 = await bookingEngine.convertReservationToBooking(r2.id, {
    agreementValue: 300000,
    advancePaid: 0,
  });
  assert(failures, c2.booking.bookingStatus === 'CONFIRMED', `confirmed:${c2.booking.bookingStatus}`);

  const cancelled = await bookingEngine.cancelBooking(c2.booking.id, {
    reason: 'm4 cancel',
  });
  assert(failures, cancelled.bookingStatus === 'CANCELLED', 'cancel_status');
  const plotCancel = await PlotInventoryPlot.findOne({ where: { plotRef: PLOT_REF } });
  assert(failures, plotCancel.status === 'Available', `plot_after_cancel:${plotCancel.status}`);
  assert(failures, plotCancel.activeBookingId == null, 'active_booking_cleared');

  // Reopen
  const reopened = await bookingEngine.reopenBooking(cancelled.id, {
    reason: 'm4 reopen',
  });
  assert(failures, reopened.bookingStatus === 'REOPENED', 'reopen_status');

  // Transfer
  await cleanup();
  await ensurePlot();
  const r3 = await makeActiveReservation('03');
  const c3 = await bookingEngine.convertReservationToBooking(r3.id, {
    agreementValue: 300000,
  });
  const transferred = await bookingEngine.transferBooking(c3.booking.id, {
    customerName: 'Transferred Buyer',
    mobile: '99999119999',
    email: 'transfer@example.com',
    reason: 'm4 transfer',
  });
  assert(failures, transferred.bookingStatus === 'TRANSFERRED', 'transfer_status');
  assert(failures, transferred.customerName === 'Transferred Buyer', 'transfer_name');

  const allParties = await BookingParty.findAll({
    where: { bookingId: transferred.id },
    order: [['id', 'ASC']],
  });
  assert(failures, allParties.length >= 2, `transfer_parties:${allParties.length}`);
  assert(failures, allParties.some((p) => p.endedAt != null), 'prior_party_ended');
  assert(
    failures,
    allParties.some((p) => p.isPrimary && p.endedAt == null && p.displayName === 'Transferred Buyer'),
    'new_primary_party'
  );

  // Rollback
  await cleanup();
  await ensurePlot();
  const r4 = await makeActiveReservation('04');
  const beforeBookings = await Booking.count({ where: { plotRef: PLOT_REF } });
  try {
    await sequelize.transaction(async (transaction) => {
      await bookingEngine.convertReservationToBooking(r4.id, {
        agreementValue: 300000,
      }, { transaction });
      throw new Error('M4_FORCED_ROLLBACK');
    });
  } catch (error) {
    assert(failures, error.message === 'M4_FORCED_ROLLBACK', 'rollback_threw');
  }
  const afterBookings = await Booking.count({ where: { plotRef: PLOT_REF } });
  assert(failures, afterBookings === beforeBookings, `rollback_bookings:${beforeBookings}->${afterBookings}`);
  const r4After = await PlotReservation.findByPk(r4.id);
  assert(failures, r4After.reservationStatus === 'ACTIVE', `rollback_reservation:${r4After.reservationStatus}`);
  const plotRb = await PlotInventoryPlot.findOne({ where: { plotRef: PLOT_REF } });
  assert(failures, plotRb.status === 'Reserved', `rollback_plot:${plotRb.status}`);

  // Legacy compatibility
  assert(failures, typeof legacyBookingService.convertReservationToBooking === 'function', 'legacy_booking_service');
  assert(failures, typeof plotLifecycleService.updatePlotStatus === 'function', 'legacy_facade');
  assert(
    failures,
    resolveCurrentEngineStatus({ bookingStatus: 'BOOKED', status: 'BOOKED' }) === 'CONFIRMED',
    'legacy_alias_booked'
  );

  await cleanup();

  if (failures.length) {
    console.error('BOOKING_M4_VERIFY_FAILED', failures);
    process.exitCode = 1;
  } else {
    console.log('BOOKING_M4_VERIFY_OK');
  }

  await sequelize.close();
}

main().catch(async (error) => {
  console.error('BOOKING_M4_VERIFY_ERROR', error);
  process.exitCode = 1;
  try { await sequelize.close(); } catch { /* ignore */ }
});
