'use strict';

/**
 * Plot Module Milestone 3 — lifecycle engine verification.
 */
require('dotenv').config();

const {
  sequelize,
  PlotInventoryPlot,
  PlotStatusHistory,
  PlotTimelineEvent,
} = require('../models');
const plotLifecycleEngine = require('../services/plotInventory/plotLifecycleEngine');
const { PlotLifecycleError } = require('../services/plotInventory/plotLifecycleErrors');
const { LIFECYCLE_TRANSITIONS } = require('../constants/plot');
const salesLifecycle = require('../services/plotSalesEngine/plotLifecycleService');

const PLOT_REF = 'PLT-M3-LIFECYCLE';

async function cleanup() {
  const plot = await PlotInventoryPlot.findOne({ where: { plotRef: PLOT_REF } });
  if (!plot) return;
  await PlotTimelineEvent.destroy({ where: { plotRef: PLOT_REF }, force: true }).catch(() => undefined);
  await PlotStatusHistory.destroy({ where: { plotRef: PLOT_REF }, force: true }).catch(() => undefined);
  await plot.destroy({ force: true }).catch(() => undefined);
}

async function createFixture() {
  await cleanup();
  return PlotInventoryPlot.create({
    plotRef: PLOT_REF,
    plotNumber: 'M3-1',
    layoutRef: 'LYT-M3-LIFECYCLE',
    ventureRef: 'VNT-2001',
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
    metadata: {},
    attributes: {},
  });
}

function assert(failures, condition, label) {
  if (!condition) failures.push(label);
}

async function expectReject(fn, code) {
  try {
    await fn();
    return `expected_reject:${code}`;
  } catch (error) {
    if (!(error instanceof PlotLifecycleError)) return `wrong_error_type:${code}:${error.name}`;
    if (error.code !== code) return `wrong_code:${code}:got:${error.code}`;
    return null;
  }
}

async function main() {
  const failures = [];
  await sequelize.authenticate();

  // Matrix smoke
  assert(failures, LIFECYCLE_TRANSITIONS.AVAILABLE.includes('RESERVED'), 'matrix_available_reserved');
  assert(failures, LIFECYCLE_TRANSITIONS.COMPLETED.length === 0, 'matrix_completed_terminal');
  assert(failures, !plotLifecycleEngine.canTransition('AVAILABLE', 'SOLD'), 'matrix_skip_forbidden');
  assert(failures, plotLifecycleEngine.canTransition('AVAILABLE', 'SOLD', { forceOverride: true }), 'matrix_override_allowed');

  // Existing sales engine still loads (BC — untouched)
  assert(failures, typeof salesLifecycle.canTransition === 'function', 'sales_engine_intact');
  assert(failures, salesLifecycle.canTransition('Available', 'Reserved'), 'sales_engine_legacy_matrix');

  const plot = await createFixture();

  // Happy path
  const path = [
    'HOLD',
    'RESERVED',
    'BOOKED',
    'PARTIALLY_PAID',
    'SOLD',
    'REGISTERED',
    'COMPLETED',
  ];
  let current = 'AVAILABLE';
  for (const to of path) {
    const result = await plotLifecycleEngine.transition({
      plotRef: PLOT_REF,
      toStatus: to,
      reason: `m3:${current}->${to}`,
      actorUserId: null,
    });
    assert(failures, result.to === to, `transition_to:${to}`);
    assert(failures, result.plot.lifecycleStatus === to, `dual_lifecycle:${to}`);
    // Dual-write legacy status
    const expectedLegacy = require('../utils/plotDomainHelpers').mapLifecycleToLegacyStatus(to);
    assert(failures, result.plot.status === expectedLegacy, `dual_legacy:${to}:${result.plot.status}`);
    current = to;
  }

  // History + timeline recorded for each transition
  const historyCount = await PlotStatusHistory.count({ where: { plotRef: PLOT_REF } });
  const timelineCount = await PlotTimelineEvent.count({ where: { plotRef: PLOT_REF } });
  assert(failures, historyCount === path.length, `history_count:${historyCount}`);
  assert(failures, timelineCount === path.length, `timeline_count:${timelineCount}`);

  const lastHistory = await PlotStatusHistory.findOne({
    where: { plotRef: PLOT_REF },
    order: [['id', 'DESC']],
  });
  assert(failures, lastHistory?.toLifecycleStatus === 'COMPLETED', 'history_lifecycle_field');
  assert(failures, lastHistory?.transitionType === 'LIFECYCLE', 'history_transition_type');
  assert(failures, lastHistory?.fromStatus != null && lastHistory?.toStatus != null, 'history_legacy_fields');

  // Invalid transition
  const invalid = await expectReject(
    () => plotLifecycleEngine.transition({ plotRef: PLOT_REF, toStatus: 'AVAILABLE' }),
    'INVALID_PLOT_TRANSITION'
  );
  if (invalid) failures.push(invalid);

  const badStatus = await expectReject(
    () => plotLifecycleEngine.transition({ plotRef: PLOT_REF, toStatus: 'NOT_REAL' }),
    'INVALID_LIFECYCLE_STATUS'
  );
  if (badStatus) failures.push(badStatus);

  // Admin override reopen COMPLETED → AVAILABLE
  const overrideNoReason = await expectReject(
    () => plotLifecycleEngine.transition({
      plotRef: PLOT_REF,
      toStatus: 'AVAILABLE',
      forceOverride: true,
    }),
    'LIFECYCLE_OVERRIDE_REASON_REQUIRED'
  );
  if (overrideNoReason) failures.push(overrideNoReason);

  const overridden = await plotLifecycleEngine.transition({
    plotRef: PLOT_REF,
    toStatus: 'AVAILABLE',
    forceOverride: true,
    reason: 'M3 admin reopen for verify',
  });
  assert(failures, overridden.override === true, 'override_flag');
  assert(failures, overridden.plot.lifecycleStatus === 'AVAILABLE', 'override_lifecycle');
  assert(failures, overridden.plot.status === 'Available', 'override_legacy');

  // Cancel / reopen path
  await plotLifecycleEngine.transition({ plotRef: PLOT_REF, toStatus: 'RESERVED', reason: 'hold' });
  await plotLifecycleEngine.transition({ plotRef: PLOT_REF, toStatus: 'BOOKED', reason: 'book' });
  await plotLifecycleEngine.transition({
    plotRef: PLOT_REF,
    toStatus: 'CANCELLED_SALE',
    reason: 'customer cancelled',
  });
  const reopened = await plotLifecycleEngine.transition({
    plotRef: PLOT_REF,
    toStatus: 'AVAILABLE',
    reason: 'reopen inventory',
  });
  assert(failures, reopened.plot.lifecycleStatus === 'AVAILABLE', 'cancel_reopen');
  assert(failures, reopened.plot.status === 'Available', 'cancel_reopen_legacy');

  // Litigation restriction
  await plot.reload();
  await plot.update({ isLitigation: true, lifecycleStatus: 'AVAILABLE', status: 'Available' });
  const litigation = await expectReject(
    () => plotLifecycleEngine.transition({ plotRef: PLOT_REF, toStatus: 'RESERVED', reason: 'x' }),
    'PLOT_TRANSITION_RESTRICTED'
  );
  if (litigation) failures.push(litigation);

  const litigationOverride = await plotLifecycleEngine.transition({
    plotRef: PLOT_REF,
    toStatus: 'RESERVED',
    forceOverride: true,
    reason: 'legal cleared override',
  });
  assert(failures, litigationOverride.plot.lifecycleStatus === 'RESERVED', 'litigation_override');

  // External transaction rollback leaves no committed transition
  await plot.reload();
  await plot.update({
    isLitigation: false,
    lifecycleStatus: 'AVAILABLE',
    status: 'Available',
  });
  await plot.reload();
  assert(failures, plot.lifecycleStatus === 'AVAILABLE', 'pre_tx_reset');
  const beforeHist = await PlotStatusHistory.count({ where: { plotRef: PLOT_REF } });
  try {
    await sequelize.transaction(async (transaction) => {
      await plotLifecycleEngine.transition({
        plotRef: PLOT_REF,
        toStatus: 'HOLD',
        reason: 'tx test',
        transaction,
      });
      throw new Error('force_rollback');
    });
  } catch (error) {
    if (error.message !== 'force_rollback') throw error;
  }
  const afterHist = await PlotStatusHistory.count({ where: { plotRef: PLOT_REF } });
  const afterPlot = await PlotInventoryPlot.findOne({ where: { plotRef: PLOT_REF } });
  assert(failures, afterHist === beforeHist, 'tx_rollback_history');
  assert(failures, afterPlot.lifecycleStatus === 'AVAILABLE', 'tx_rollback_plot');

  await cleanup();

  if (failures.length) {
    console.error('PLOT_M3_VERIFY_FAILED', failures);
    process.exitCode = 1;
  } else {
    console.log('PLOT_M3_VERIFY_OK');
  }

  await sequelize.close();
}

main().catch(async (error) => {
  console.error('PLOT_M3_VERIFY_ERROR', error);
  try { await cleanup(); } catch (_) { /* ignore */ }
  process.exitCode = 1;
  try { await sequelize.close(); } catch (_) { /* ignore */ }
});
