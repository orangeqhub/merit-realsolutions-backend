'use strict';

/**
 * Plot Module Milestone 4 — runtime integration verification.
 * Prints PLOT_M4_VERIFY_OK on success.
 */
require('dotenv').config();

const {
  sequelize,
  PlotInventoryPlot,
  PlotStatusHistory,
  PlotTimelineEvent,
} = require('../models');
const plotLifecycleEngine = require('../services/plotInventory/plotLifecycleEngine');
const plotLifecycleService = require('../services/plotSalesEngine/plotLifecycleService');
const { PLOT_STATUS } = require('../services/plotSalesEngine/constants');
const { mapLegacyStatusToLifecycle } = require('../utils/plotDomainHelpers');

const PLOT_REF = 'PLT-M4-RUNTIME';

async function cleanup() {
  const plot = await PlotInventoryPlot.findOne({ where: { plotRef: PLOT_REF } });
  if (!plot) return;
  await PlotTimelineEvent.destroy({ where: { plotRef: PLOT_REF } }).catch(() => undefined);
  await PlotStatusHistory.destroy({ where: { plotRef: PLOT_REF } }).catch(() => undefined);
  await plot.destroy().catch(() => undefined);
}

async function createFixture() {
  await cleanup();
  return PlotInventoryPlot.create({
    plotRef: PLOT_REF,
    plotNumber: 'M4-1',
    layoutRef: 'LYT-M4-RUNTIME',
    ventureRef: 'VNT-2001',
    areaSqYards: 120,
    ratePerSqYard: 1500,
    totalPrice: 180000,
    area: 120,
    currentPrice: 180000,
    basePrice: 180000,
    status: 'Available',
    lifecycleStatus: 'AVAILABLE',
    bookingState: 'NONE',
    propertyType: 'RESIDENTIAL_PLOT',
    areaUnit: 'SQ_YARDS',
    shapeType: 'POLYGON',
    polygonPoints: [],
    metadata: {},
    attributes: {},
  });
}

function assert(failures, condition, label) {
  if (!condition) failures.push(label);
}

async function main() {
  const failures = [];
  await sequelize.authenticate();

  // Facade still exposes legacy helpers
  assert(failures, typeof plotLifecycleService.updatePlotStatus === 'function', 'facade_update');
  assert(failures, typeof plotLifecycleService.assertAvailable === 'function', 'facade_assert');
  assert(failures, plotLifecycleService.canTransition('Available', 'Reserved'), 'facade_legacy_matrix');
  assert(failures, plotLifecycleService.canTransition('Booked', 'Registered'), 'facade_sales_registered');

  // Engine invoked for sales BC path Booked → Registered → Sold
  assert(
    failures,
    plotLifecycleEngine.canTransition('BOOKED', 'REGISTERED'),
    'engine_booked_registered'
  );
  assert(
    failures,
    plotLifecycleEngine.canTransition('REGISTERED', 'SOLD'),
    'engine_registered_sold'
  );

  await createFixture();

  // Runtime facade dual-write path (legacy API)
  const reserved = await plotLifecycleService.updatePlotStatus({
    plotId: (await PlotInventoryPlot.findOne({ where: { plotRef: PLOT_REF } })).id,
    toStatus: PLOT_STATUS.RESERVED,
    reason: 'M4 reserve via facade',
    actorUserId: null,
    activeReservationId: 9001,
  });
  assert(failures, reserved.status === 'Reserved', 'facade_legacy_status');
  assert(failures, reserved.lifecycleStatus === 'AVAILABLE'
    ? false
    : reserved.lifecycleStatus === mapLegacyStatusToLifecycle('Reserved'), 'facade_lifecycle');
  assert(failures, reserved.lifecycleStatus === 'RESERVED', 'facade_lifecycle_reserved');
  assert(failures, Number(reserved.activeReservationId) === 9001, 'facade_active_reservation');

  const histAfterReserve = await PlotStatusHistory.count({ where: { plotRef: PLOT_REF } });
  assert(failures, histAfterReserve >= 1, 'history_written_via_engine');
  const lastHist = await PlotStatusHistory.findOne({
    where: { plotRef: PLOT_REF },
    order: [['id', 'DESC']],
  });
  assert(failures, lastHist?.toLifecycleStatus === 'RESERVED', 'history_lifecycle_field');
  assert(failures, lastHist?.metadata?.callerModule === 'plotSalesEngine.plotLifecycleService', 'history_caller');

  // Continue sales-compatible path through facade
  await plotLifecycleService.updatePlotStatus({
    plotId: reserved.id,
    toStatus: PLOT_STATUS.BOOKED,
    reason: 'M4 book',
    activeReservationId: null,
    activeBookingId: 9002,
  });
  await plotLifecycleService.updatePlotStatus({
    plotId: reserved.id,
    toStatus: PLOT_STATUS.REGISTERED,
    reason: 'M4 register',
    activeBookingId: 9002,
  });
  const sold = await plotLifecycleService.updatePlotStatus({
    plotId: reserved.id,
    toStatus: PLOT_STATUS.SOLD,
    reason: 'M4 sold',
    activeBookingId: 9002,
  });
  assert(failures, sold.status === 'Sold', 'sales_path_legacy_sold');
  assert(failures, sold.lifecycleStatus === 'SOLD', 'sales_path_lifecycle_sold');

  // Invalid transition still rejected with legacy error shape
  try {
    await plotLifecycleService.updatePlotStatus({
      plotId: sold.id,
      toStatus: PLOT_STATUS.AVAILABLE,
      reason: 'illegal reopen',
    });
    failures.push('expected_invalid_transition');
  } catch (error) {
    assert(failures, error.status === 409, 'invalid_status_code');
    assert(failures, error.code === 'INVALID_PLOT_TRANSITION', 'invalid_error_code');
  }

  // Transaction atomicity: facade + engine join caller tx and roll back together
  await plotLifecycleService.updatePlotStatus({
    plotId: sold.id,
    toStatus: PLOT_STATUS.SOLD,
    reason: 'noop ensure sold',
  }).catch(() => undefined);

  // Reset via engine override for tx test
  await plotLifecycleEngine.transition({
    plotRef: PLOT_REF,
    toStatus: 'AVAILABLE',
    forceOverride: true,
    reason: 'M4 tx reset',
    callerModule: 'verify-m4',
  });
  const before = await PlotStatusHistory.count({ where: { plotRef: PLOT_REF } });
  try {
    await sequelize.transaction(async (transaction) => {
      await plotLifecycleService.updatePlotStatus({
        plotId: (await PlotInventoryPlot.findOne({
          where: { plotRef: PLOT_REF },
          transaction,
        })).id,
        toStatus: PLOT_STATUS.RESERVED,
        reason: 'M4 tx reserve',
        transaction,
        activeReservationId: 1,
      });
      throw new Error('force_rollback');
    });
  } catch (error) {
    if (error.message !== 'force_rollback') throw error;
  }
  const after = await PlotStatusHistory.count({ where: { plotRef: PLOT_REF } });
  const plotAfter = await PlotInventoryPlot.findOne({ where: { plotRef: PLOT_REF } });
  assert(failures, after === before, 'tx_rollback_history');
  assert(failures, plotAfter.lifecycleStatus === 'AVAILABLE', 'tx_rollback_lifecycle');
  assert(failures, plotAfter.status === 'Available', 'tx_rollback_legacy');
  assert(failures, plotAfter.activeReservationId == null, 'tx_rollback_pointer');

  // assertAvailable / assertReserved still work on dual-written rows
  plotLifecycleService.assertAvailable(plotAfter);
  try {
    plotLifecycleService.assertReserved(plotAfter);
    failures.push('assert_reserved_should_fail');
  } catch (error) {
    assert(failures, error.code === 'PLOT_NOT_RESERVED', 'assert_reserved_code');
  }

  // Creation dual-write defaults
  const creationService = require('../services/plotInventory/plotCreationService');
  const records = creationService.buildDatabaseRecords(
    [{ plotNumber: 'X1', areaSqYards: 10, ratePerSqYard: 100, status: 'Available', polygonPoints: [] }],
    { layoutRef: 'LYT-X', baseIndex: 0 }
  );
  assert(failures, records[0].lifecycleStatus === 'AVAILABLE', 'create_lifecycle_default');
  assert(failures, records[0].status === 'Available', 'create_legacy_default');
  assert(failures, records[0].bookingState === 'NONE', 'create_booking_state');

  await cleanup();

  if (failures.length) {
    console.error('PLOT_M4_VERIFY_FAILED', failures);
    process.exitCode = 1;
  } else {
    console.log('PLOT_M4_VERIFY_OK');
  }

  await sequelize.close();
}

main().catch(async (error) => {
  console.error('PLOT_M4_VERIFY_ERROR', error);
  try { await cleanup(); } catch (_) { /* ignore */ }
  process.exitCode = 1;
  try { await sequelize.close(); } catch (_) { /* ignore */ }
});
