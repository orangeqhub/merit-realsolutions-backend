'use strict';

/**
 * Booking Module Milestone 3 — Reservation Engine verification.
 * Prints BOOKING_M3_VERIFY_OK on success.
 */
require('dotenv').config();

const {
  sequelize,
  PlotInventoryPlot,
  PlotReservation,
  PlotStatusHistory,
  PlotTimelineEvent,
  Booking,
} = require('../models');
const { migrateBookingModuleV1 } = require('../bootstrap/schemaPatches');
const reservationEngine = require('../services/booking/reservationEngine');
const { ReservationError } = require('../services/booking/reservationErrors');
const plotLifecycleService = require('../services/plotSalesEngine/plotLifecycleService');
const legacyReservationService = require('../services/plotSalesEngine/reservationService');
const { resolveCurrentEngineStatus } = require('../services/booking/reservationTransitions');

const LAYOUT_REF = 'LYT-M3-RSV';
const PLOT_REF = 'PLT-M3-RSV-ENGINE';

function assert(failures, condition, label) {
  if (!condition) failures.push(label);
}

async function expectReject(fn, code) {
  try {
    await fn();
    return `expected_reject:${code}`;
  } catch (error) {
    if (!(error instanceof ReservationError)) {
      return `wrong_error_type:${code}:${error?.name}:${error?.message}`;
    }
    if (error.code !== code) return `wrong_code:${code}:got:${error.code}`;
    return null;
  }
}

async function cleanup() {
  const reservation = await PlotReservation.findOne({ where: { plotRef: PLOT_REF } });
  if (reservation) {
    await PlotTimelineEvent.destroy({ where: { reservationId: reservation.id } }).catch(() => undefined);
    await PlotStatusHistory.destroy({ where: { plotRef: PLOT_REF } }).catch(() => undefined);
    await reservation.destroy().catch(() => undefined);
  }
  const extras = await PlotReservation.findAll({
    where: { plotRef: PLOT_REF },
  });
  for (const row of extras) {
    await row.destroy().catch(() => undefined);
  }

  const plot = await PlotInventoryPlot.findOne({ where: { plotRef: PLOT_REF } });
  if (plot) {
    await PlotTimelineEvent.destroy({ where: { plotRef: PLOT_REF } }).catch(() => undefined);
    await PlotStatusHistory.destroy({ where: { plotRef: PLOT_REF } }).catch(() => undefined);
    await plot.update({
      status: 'Available',
      lifecycleStatus: 'AVAILABLE',
      activeReservationId: null,
      activeBookingId: null,
      isDeleted: false,
    }).catch(() => undefined);
  }
}

async function ensurePlot() {
  let plot = await PlotInventoryPlot.findOne({ where: { plotRef: PLOT_REF } });
  if (!plot) {
    plot = await PlotInventoryPlot.create({
      plotRef: PLOT_REF,
      plotNumber: 'M3-R1',
      layoutRef: LAYOUT_REF,
      ventureRef: 'VNT-M3-RSV',
      areaSqYards: 100,
      ratePerSqYard: 1000,
      totalPrice: 100000,
      area: 100,
      currentPrice: 100000,
      basePrice: 100000,
      status: 'Available',
      lifecycleStatus: 'AVAILABLE',
      bookingState: 'NONE',
      propertyType: 'RESIDENTIAL_PLOT',
      areaUnit: 'SQ_YARDS',
      shapeType: 'POLYGON',
      polygonPoints: [],
      metadata: { source: 'm3-verify' },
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
    });
  }
  return plot;
}

async function main() {
  const failures = [];
  await sequelize.authenticate();
  await migrateBookingModuleV1();

  await cleanup();
  await ensurePlot();

  // Matrix smoke
  assert(failures, reservationEngine.canTransition('CREATED', 'ACTIVE'), 'matrix_created_active');
  assert(failures, reservationEngine.canTransition('ACTIVE', 'EXPIRED'), 'matrix_active_expired');
  assert(failures, !reservationEngine.canTransition('EXPIRED', 'ACTIVE'), 'matrix_expired_terminal');
  assert(failures, reservationEngine.canTransition('EXPIRED', 'RELEASED'), 'matrix_expired_released');

  // Create
  const created = await reservationEngine.createReservation({
    plotRef: PLOT_REF,
    customerName: 'M3 Customer',
    mobile: '9999900003',
    email: 'm3@example.com',
    tokenAmount: 5000,
    autoActivate: true,
    source: 'ADMIN',
    holdDays: 10,
    graceDays: 2,
  }, { actorUserId: null });

  assert(failures, created.reservationStatus === 'ACTIVE', `create_status:${created.reservationStatus}`);
  assert(failures, created.status === 'ACTIVE', `create_legacy:${created.status}`);
  assert(failures, Array.isArray(created.metadata?.statusHistory), 'create_status_history');
  assert(failures, Array.isArray(created.metadata?.auditTrail), 'create_audit_trail');

  const plotAfterCreate = await PlotInventoryPlot.findOne({ where: { plotRef: PLOT_REF } });
  assert(failures, plotAfterCreate.status === 'Reserved', `plot_reserved:${plotAfterCreate.status}`);
  assert(
    failures,
    Number(plotAfterCreate.activeReservationId) === Number(created.id),
    'plot_pointer'
  );

  const timelineCount = await PlotTimelineEvent.count({
    where: { reservationId: created.id },
  });
  assert(failures, timelineCount >= 1, `timeline_events:${timelineCount}`);

  // Duplicate prevention
  const dup = await expectReject(
    () => reservationEngine.createReservation({
      plotRef: PLOT_REF,
      customerName: 'Other',
      mobile: '9999900004',
      autoActivate: true,
    }),
    'ACTIVE_RESERVATION_EXISTS'
  );
  assert(failures, dup == null, dup || 'duplicate_ok');

  // Extend
  const extended = await reservationEngine.extendReservation(created.id, { days: 5 }, {
    reason: 'm3 extend',
  });
  assert(failures, new Date(extended.expiryDate) > new Date(created.expiryDate), 'extend_expiry');

  // Cancel + plot release
  const cancelled = await reservationEngine.cancelReservation(created.id, {
    reason: 'm3 cancel',
  });
  assert(failures, cancelled.reservationStatus === 'CANCELLED', 'cancel_status');
  assert(failures, cancelled.status === 'CANCELLED', 'cancel_legacy');
  assert(failures, Boolean(cancelled.cancelledAt), 'cancel_timestamp');

  const plotAfterCancel = await PlotInventoryPlot.findOne({ where: { plotRef: PLOT_REF } });
  assert(failures, plotAfterCancel.status === 'Available', `plot_after_cancel:${plotAfterCancel.status}`);
  assert(failures, plotAfterCancel.activeReservationId == null, 'pointer_cleared');

  // Create again for expiry / release / rollback paths
  await cleanup();
  await ensurePlot();

  const hold = await reservationEngine.createReservation({
    plotRef: PLOT_REF,
    customerName: 'M3 Hold',
    mobile: '9999900005',
    autoActivate: true,
    holdDays: 1,
    graceDays: 0,
  });

  // Force expiry clock
  await hold.update({ expiryDate: new Date(Date.now() - 60_000) });
  const expired = await reservationEngine.expireReservation(hold.id, {
    reason: 'm3 expire',
  });
  assert(failures, expired.reservationStatus === 'EXPIRED', 'expire_status');
  assert(failures, Boolean(expired.expiredAt), 'expire_timestamp');

  const plotAfterExpire = await PlotInventoryPlot.findOne({ where: { plotRef: PLOT_REF } });
  assert(failures, plotAfterExpire.status === 'Available', 'plot_after_expire');

  // Release from EXPIRED
  const released = await reservationEngine.releaseReservation(hold.id, {
    reason: 'm3 release',
  });
  assert(failures, released.reservationStatus === 'RELEASED', 'release_status');
  // Dual-write legacy CANCELLED for RELEASED
  assert(failures, released.status === 'CANCELLED', `release_legacy:${released.status}`);

  // Grace period path
  await cleanup();
  await ensurePlot();
  const graceHold = await reservationEngine.createReservation({
    plotRef: PLOT_REF,
    customerName: 'M3 Grace',
    mobile: '9999900006',
    autoActivate: true,
    holdDays: 1,
    graceDays: 3,
  });
  await graceHold.update({
    expiryDate: new Date(Date.now() - 60_000),
    graceEndsAt: new Date(Date.now() + 3600_000),
  });
  const graced = await reservationEngine.enterGracePeriod(graceHold.id, {
    reason: 'm3 grace',
  });
  assert(failures, graced.reservationStatus === 'GRACE_PERIOD', 'grace_status');
  const plotInGrace = await PlotInventoryPlot.findOne({ where: { plotRef: PLOT_REF } });
  assert(failures, plotInGrace.status === 'Reserved', 'plot_still_reserved_in_grace');

  // Convert reservation-side only (no booking create / no Plot Booked)
  await cleanup();
  await ensurePlot();
  const toConvert = await reservationEngine.createReservation({
    plotRef: PLOT_REF,
    customerName: 'M3 Convert',
    mobile: '9999900007',
    autoActivate: true,
  });
  const converted = await reservationEngine.markConverted(toConvert.id, {
    reason: 'm3 convert side only',
  });
  assert(failures, converted.reservationStatus === 'CONVERTED', 'convert_status');
  const plotAfterConvert = await PlotInventoryPlot.findOne({ where: { plotRef: PLOT_REF } });
  assert(failures, plotAfterConvert.status === 'Reserved', 'convert_keeps_plot_reserved');

  // Rollback: forced failure after create setup inside TX
  await cleanup();
  await ensurePlot();
  const beforeCount = await PlotReservation.count({ where: { plotRef: PLOT_REF } });
  try {
    await sequelize.transaction(async (transaction) => {
      await reservationEngine.createReservation({
        plotRef: PLOT_REF,
        customerName: 'M3 Rollback',
        mobile: '9999900008',
        autoActivate: true,
      }, { transaction });
      throw new Error('M3_FORCED_ROLLBACK');
    });
  } catch (error) {
    assert(failures, error.message === 'M3_FORCED_ROLLBACK', 'rollback_threw');
  }
  const afterCount = await PlotReservation.count({ where: { plotRef: PLOT_REF } });
  assert(failures, afterCount === beforeCount, `rollback_count:${beforeCount}->${afterCount}`);
  const plotAfterRollback = await PlotInventoryPlot.findOne({ where: { plotRef: PLOT_REF } });
  assert(failures, plotAfterRollback.status === 'Available', 'rollback_plot_available');

  // Legacy compatibility — sales reservation service + facade still load
  assert(
    failures,
    typeof legacyReservationService.createReservation === 'function',
    'legacy_reservation_service'
  );
  assert(
    failures,
    typeof plotLifecycleService.updatePlotStatus === 'function',
    'legacy_plot_facade'
  );
  assert(failures, typeof Booking.findOne === 'function', 'legacy_booking_model');

  // Legacy read of engine-created row (after a fresh create)
  await cleanup();
  await ensurePlot();
  const legacyRead = await reservationEngine.createReservation({
    plotRef: PLOT_REF,
    customerName: 'M3 Legacy Read',
    mobile: '9999900009',
    autoActivate: true,
  });
  const viaLegacyMap = legacyReservationService.mapToClient(legacyRead);
  assert(failures, viaLegacyMap.reservationNumber === legacyRead.reservationNumber, 'legacy_map');
  assert(failures, viaLegacyMap.status === 'ACTIVE', 'legacy_map_status');
  assert(
    failures,
    resolveCurrentEngineStatus(legacyRead) === 'ACTIVE',
    'engine_resolve_status'
  );

  // Status history depth
  assert(
    failures,
    (legacyRead.metadata?.statusHistory || []).length >= 1,
    'status_history_present'
  );

  await cleanup();

  if (failures.length) {
    console.error('BOOKING_M3_VERIFY_FAILED', failures);
    process.exitCode = 1;
  } else {
    console.log('BOOKING_M3_VERIFY_OK');
  }

  await sequelize.close();
}

main().catch(async (error) => {
  console.error('BOOKING_M3_VERIFY_ERROR', error);
  process.exitCode = 1;
  try { await sequelize.close(); } catch { /* ignore */ }
});
