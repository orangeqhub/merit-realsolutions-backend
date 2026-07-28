'use strict';

/**
 * Booking Module Milestone 5 — Runtime Integration verification.
 * Prints BOOKING_M5_VERIFY_OK on success.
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
} = require('../models');
const { migrateBookingModuleV1 } = require('../bootstrap/schemaPatches');
const reservationService = require('../services/plotSalesEngine/reservationService');
const bookingService = require('../services/plotSalesEngine/bookingService');
const reservationEngine = require('../services/booking/reservationEngine');
const bookingEngine = require('../services/booking/bookingEngine');
const plotLifecycleService = require('../services/plotSalesEngine/plotLifecycleService');
const paymentService = require('../services/plotSalesEngine/paymentService');

const LAYOUT_REF = 'LYT-M5-RT';
const PLOT_REF = 'PLT-M5-RUNTIME';

function assert(failures, condition, label) {
  if (!condition) failures.push(label);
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

  // Also catch bookings linked only via entityId
  const plot = await PlotInventoryPlot.findOne({ where: { plotRef: PLOT_REF } });
  if (plot) {
    const byEntity = await Booking.findAll({
      where: { entityType: 'PLOT', entityId: plot.id },
    });
    for (const booking of byEntity) {
      await BookingTimeline.destroy({ where: { bookingId: booking.id } }).catch(() => undefined);
      await BookingStatusHistory.destroy({ where: { bookingId: booking.id } }).catch(() => undefined);
      await BookingPaymentProjection.destroy({ where: { bookingId: booking.id } }).catch(() => undefined);
      await BookingParty.destroy({ where: { bookingId: booking.id } }).catch(() => undefined);
      await booking.destroy().catch(() => undefined);
    }
  }

  const reservations = await PlotReservation.findAll({ where: { plotRef: PLOT_REF } });
  for (const reservation of reservations) {
    await PlotTimelineEvent.destroy({ where: { reservationId: reservation.id } }).catch(() => undefined);
    await reservation.destroy().catch(() => undefined);
  }

  await PlotTimelineEvent.destroy({ where: { plotRef: PLOT_REF } }).catch(() => undefined);
  await PlotStatusHistory.destroy({ where: { plotRef: PLOT_REF } }).catch(() => undefined);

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
      plotNumber: 'M5-R1',
      layoutRef: LAYOUT_REF,
      ventureRef: 'VNT-M5-RT',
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
      metadata: { source: 'm5-verify' },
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

function scanNoDirectPlotWrites(failures) {
  const roots = [
    path.join(__dirname, '../services/plotSalesEngine/reservationService.js'),
    path.join(__dirname, '../services/plotSalesEngine/bookingService.js'),
    path.join(__dirname, '../services/booking/reservationEngine.js'),
    path.join(__dirname, '../services/booking/bookingEngine.js'),
  ];

  for (const file of roots) {
    const src = fs.readFileSync(file, 'utf8');
    const base = path.basename(file);
    // Engines/facades must not call PlotInventoryPlot.update / plot.update for lifecycle.
    assert(
      failures,
      !/\bPlotInventoryPlot\.update\b/.test(src),
      `no_direct_plot_model_update:${base}`
    );
    assert(
      failures,
      !/\bplot\.update\s*\(/.test(src),
      `no_direct_plot_instance_update:${base}`
    );
    assert(
      failures,
      /plotLifecycleService/.test(src) || base.includes('reservationService'),
      `uses_plot_facade_or_delegate:${base}`
    );
  }

  // Facade files must delegate to engines
  const reservationSrc = fs.readFileSync(roots[0], 'utf8');
  const bookingSrc = fs.readFileSync(roots[1], 'utf8');
  assert(failures, /reservationEngine/.test(reservationSrc), 'facade_requires_reservation_engine');
  assert(failures, /bookingEngine/.test(bookingSrc), 'facade_requires_booking_engine');
  assert(failures, !/PlotReservation\.create\s*\(/.test(reservationSrc), 'facade_no_direct_reservation_create');
  assert(failures, !/bookingRepository\.create\s*\(/.test(bookingSrc), 'facade_no_direct_booking_create');
}

async function main() {
  const failures = [];
  await sequelize.authenticate();
  await migrateBookingModuleV1();
  await cleanup();
  await ensurePlot();

  // --- Wiring: legacy facades point at engines ---
  assert(failures, reservationService.engine === reservationEngine, 'reservation_facade_engine');
  assert(failures, bookingService.engine === bookingEngine, 'booking_facade_engine');
  assert(
    failures,
    typeof reservationService.createReservation === 'function'
      && typeof reservationService.cancelReservation === 'function'
      && typeof reservationService.processExpiredReservations === 'function'
      && typeof reservationService.approveReservation === 'function'
      && typeof reservationService.extendReservation === 'function',
    'reservation_public_api'
  );
  assert(
    failures,
    typeof bookingService.convertReservationToBooking === 'function'
      && typeof bookingService.updatePlotBookingStatus === 'function',
    'booking_public_api'
  );
  scanNoDirectPlotWrites(failures);

  // --- Reservation runtime via legacy facade ---
  const created = await reservationService.createReservation({
    plotRef: PLOT_REF,
    customerName: 'M5 Runtime Customer',
    mobile: '9999922001',
    email: 'm5rt@example.com',
    tokenAmount: 5000,
    source: 'ADMIN',
    autoApprove: false,
  });
  assert(failures, Boolean(created.reservationNumber), 'reservation_created_number');
  assert(failures, created.status === 'PENDING_APPROVAL', `reservation_pending:${created.status}`);

  const createdRow = await PlotReservation.findByPk(created.id);
  assert(failures, createdRow.reservationStatus === 'CREATED', 'reservation_engine_status_created');
  assert(
    failures,
    createdRow.metadata?.source === 'booking.reservationEngine'
      || createdRow.metadata?.legacyFacade === 'plotSalesEngine.reservationService',
    'reservation_engine_metadata'
  );

  let plot = await PlotInventoryPlot.findOne({ where: { plotRef: PLOT_REF } });
  assert(failures, plot.status === 'Reserved', `plot_reserved:${plot.status}`);
  assert(failures, Number(plot.activeReservationId) === Number(created.id), 'plot_active_reservation');

  const approved = await reservationService.approveReservation(created.id, { id: 9001 });
  assert(failures, approved.status === 'APPROVED', `reservation_approved_legacy:${approved.status}`);
  const approvedRow = await PlotReservation.findByPk(created.id);
  assert(failures, approvedRow.reservationStatus === 'ACTIVE', 'reservation_engine_active');
  assert(failures, approvedRow.status === 'APPROVED', 'reservation_dual_write_approved');

  // --- Convert via legacy booking facade ---
  const clientBooking = await bookingService.convertReservationToBooking(
    created.id,
    { agreementValue: 300000, advancePaid: 0, paymentPlan: [{ label: 'M5' }] },
    { id: 9001 }
  );
  assert(failures, Boolean(clientBooking.bookingNumber), 'booking_created_number');
  assert(failures, clientBooking.status != null, 'booking_legacy_status');

  const bookingRow = await Booking.findByPk(clientBooking.id);
  assert(failures, Boolean(bookingRow.bookingStatus), 'booking_engine_status');
  assert(failures, Number(bookingRow.reservationId) === Number(created.id), 'booking_reservation_link');
  assert(
    failures,
    bookingRow.metadata?.source === 'booking.bookingEngine'
      || bookingRow.metadata?.legacyFacade === 'plotSalesEngine.bookingService',
    'booking_engine_metadata'
  );

  const resAfter = await PlotReservation.findByPk(created.id);
  assert(failures, resAfter.reservationStatus === 'CONVERTED', 'reservation_converted');
  assert(failures, resAfter.status === 'CONVERTED', 'reservation_legacy_converted');

  plot = await PlotInventoryPlot.findOne({ where: { plotRef: PLOT_REF } });
  assert(failures, plot.status === 'Booked', `plot_booked:${plot.status}`);
  assert(failures, Number(plot.activeBookingId) === Number(bookingRow.id), 'plot_active_booking');
  assert(failures, plot.activeReservationId == null, 'plot_reservation_cleared');

  const projection = await BookingPaymentProjection.findOne({ where: { bookingId: bookingRow.id } });
  assert(failures, Boolean(projection), 'payment_projection');

  const timeline = await BookingTimeline.count({ where: { bookingId: bookingRow.id } });
  assert(failures, timeline >= 1, `booking_timeline:${timeline}`);
  const history = await BookingStatusHistory.count({ where: { bookingId: bookingRow.id } });
  assert(failures, history >= 1, `booking_status_history:${history}`);

  // --- Booking status update via facade (legacy jump → REGISTERED) ---
  const registered = await bookingService.updatePlotBookingStatus(
    bookingRow.id,
    'REGISTERED',
    { id: 9001 }
  );
  assert(failures, registered.status === 'REGISTERED' || registered.bookingStatus === 'REGISTERED', 'booking_registered');
  plot = await PlotInventoryPlot.findOne({ where: { plotRef: PLOT_REF } });
  assert(failures, plot.status === 'Registered', `plot_registered:${plot.status}`);

  // --- Cancel booking via facade ---
  await cleanup();
  await ensurePlot();
  const r2 = await reservationService.createReservation({
    plotRef: PLOT_REF,
    customerName: 'M5 Cancel Customer',
    mobile: '9999922002',
    autoApprove: true,
    source: 'ADMIN',
  });
  assert(failures, r2.status === 'APPROVED', `auto_approve_legacy:${r2.status}`);
  const b2 = await bookingService.convertReservationToBooking(r2.id, {
    agreementValue: 300000,
    advancePaid: 0,
  });
  await bookingService.updatePlotBookingStatus(b2.id, 'CANCELLED', { id: 9002 });
  const cancelled = await Booking.findByPk(b2.id);
  assert(
    failures,
    cancelled.bookingStatus === 'CANCELLED' || cancelled.status === 'CANCELLED',
    'booking_cancelled'
  );
  plot = await PlotInventoryPlot.findOne({ where: { plotRef: PLOT_REF } });
  assert(failures, plot.status === 'Available', `plot_available_after_cancel:${plot.status}`);
  assert(failures, plot.activeBookingId == null, 'plot_booking_cleared');

  // --- Cancel reservation via facade ---
  await cleanup();
  await ensurePlot();
  const r3 = await reservationService.createReservation({
    plotRef: PLOT_REF,
    customerName: 'M5 Res Cancel',
    mobile: '9999922003',
    autoApprove: true,
    source: 'ADMIN',
  });
  await reservationService.cancelReservation(r3.id, { id: 9003 }, 'M5 cancel');
  const r3row = await PlotReservation.findByPk(r3.id);
  assert(failures, r3row.reservationStatus === 'CANCELLED', 'reservation_cancelled_engine');
  plot = await PlotInventoryPlot.findOne({ where: { plotRef: PLOT_REF } });
  assert(failures, plot.status === 'Available', `plot_after_res_cancel:${plot.status}`);

  // --- Transaction rollback (single TX: facade → engines → plot facade) ---
  await cleanup();
  await ensurePlot();
  const r4 = await reservationService.createReservation({
    plotRef: PLOT_REF,
    customerName: 'M5 Rollback',
    mobile: '9999922004',
    autoApprove: true,
    source: 'ADMIN',
  });
  const beforeBookings = await Booking.count({ where: { plotRef: PLOT_REF } });
  const originalAdvance = paymentService.recordAdvance.bind(paymentService);
  paymentService.recordAdvance = async () => {
    throw new Error('M5_FORCED_ROLLBACK');
  };
  try {
    await bookingService.convertReservationToBooking(r4.id, {
      agreementValue: 300000,
      advancePaid: 1000,
    }, { id: 9004 });
    failures.push('rollback_expected_throw');
  } catch (error) {
    assert(failures, error.message === 'M5_FORCED_ROLLBACK', `rollback_threw:${error.message}`);
  } finally {
    paymentService.recordAdvance = originalAdvance;
  }
  const afterBookings = await Booking.count({ where: { plotRef: PLOT_REF } });
  assert(failures, afterBookings === beforeBookings, `rollback_booking_count:${beforeBookings}->${afterBookings}`);
  const r4after = await PlotReservation.findByPk(r4.id);
  assert(failures, r4after.reservationStatus === 'ACTIVE' || r4after.status === 'APPROVED', 'rollback_reservation_intact');
  plot = await PlotInventoryPlot.findOne({ where: { plotRef: PLOT_REF } });
  assert(failures, plot.status === 'Reserved', `rollback_plot_reserved:${plot.status}`);

  // Outer TX join: create reservation inside caller transaction then rollback
  await cleanup();
  await ensurePlot();
  const beforeRes = await PlotReservation.count({ where: { plotRef: PLOT_REF } });
  try {
    await sequelize.transaction(async (transaction) => {
      await reservationService.createReservation({
        plotRef: PLOT_REF,
        customerName: 'M5 Outer Tx',
        mobile: '9999922005',
        autoApprove: true,
        source: 'ADMIN',
        customerUserId: null,
        transaction,
      }, null);
      throw new Error('M5_OUTER_TX_ROLLBACK');
    });
  } catch (error) {
    assert(failures, error.message === 'M5_OUTER_TX_ROLLBACK', `outer_tx_threw:${error.message}`);
  }
  const afterRes = await PlotReservation.count({ where: { plotRef: PLOT_REF } });
  assert(failures, afterRes === beforeRes, `outer_tx_res_count:${beforeRes}->${afterRes}`);
  plot = await PlotInventoryPlot.findOne({ where: { plotRef: PLOT_REF } });
  assert(failures, plot.status === 'Available', `outer_tx_plot:${plot.status}`);

  // --- Legacy compatibility: mapToClient + engines still callable ---
  assert(failures, typeof reservationService.mapToClient === 'function', 'legacy_reservation_map');
  assert(failures, typeof bookingService.mapToClient === 'function', 'legacy_booking_map');
  assert(failures, typeof plotLifecycleService.updatePlotStatus === 'function', 'plot_facade');

  await cleanup();

  if (failures.length) {
    console.error('BOOKING_M5_VERIFY_FAILED', failures);
    process.exitCode = 1;
  } else {
    console.log('BOOKING_M5_VERIFY_OK');
  }

  await sequelize.close();
}

main().catch(async (error) => {
  console.error('BOOKING_M5_VERIFY_ERROR', error);
  process.exitCode = 1;
  try { await sequelize.close(); } catch { /* ignore */ }
});
