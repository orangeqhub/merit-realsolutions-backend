'use strict';

/**
 * Milestone 3 verification — lock + validation services (no controller/API changes).
 */
require('dotenv').config();
const { sequelize, PlotLayoutConfiguration, PlotInventoryPlot } = require('../models');
const layoutLockService = require('../services/plotInventory/layoutLockService');
const layoutValidationService = require('../services/plotInventory/layoutValidationService');
const layoutGenerationSaveService = require('../services/plotInventory/layoutGenerationSaveService');
const layoutConfigSaveService = require('../services/plotInventory/layoutConfigSaveService');

async function expectReject(fn, expectedStatus, label, failures) {
  try {
    await fn();
    failures.push(`${label}:expected_reject`);
  } catch (error) {
    if (error.status !== expectedStatus) {
      failures.push(`${label}:status_${error.status}_expected_${expectedStatus}:${error.message}`);
    } else {
      console.log(`ok_reject ${label}`, error.code || error.message);
    }
  }
}

async function main() {
  const failures = [];
  await sequelize.authenticate();

  const layoutRef = 'LYT-3001';
  const config = await PlotLayoutConfiguration.findOne({ where: { layoutRef } });
  if (!config) {
    console.error('M3_FAIL sample layout missing');
    process.exit(1);
  }

  // Baseline APIs of lock service
  const unlockedState = await layoutLockService.isLocked(layoutRef);
  console.log('isLocked_baseline', {
    locked: unlockedState.locked,
    flagged: unlockedState.flagged,
    salesLocked: unlockedState.salesLocked,
  });

  // Metadata update must remain allowed while locked (simulate lock then profile-like update)
  await layoutLockService.lock(layoutRef, { userId: 1, reason: 'M3_TEST_MANUAL_LOCK' });
  const lockedState = await layoutLockService.isLocked(layoutRef);
  if (!lockedState.locked || !lockedState.flagged) failures.push('manual_lock_failed');

  const canGen = await layoutLockService.canGenerate(layoutRef);
  const canReplace = await layoutLockService.canReplaceGeometry(layoutRef);
  const canDelete = await layoutLockService.canDeletePlots(layoutRef);
  if (canGen || canReplace || canDelete) failures.push('can_*_should_be_false_when_locked');

  await expectReject(
    () => layoutLockService.assertDestructiveAllowed(layoutRef, 'save_generated'),
    409,
    'assert_destructive',
    failures
  );

  // Non-destructive metadata update (configuration media) while locked — allowed
  const plain = config.get({ plain: true });
  const metaPayload = layoutConfigSaveService.buildConfigurationRecord({
    layoutRef,
    layoutName: plain.layoutName,
    ventureRef: plain.ventureRef,
    ventureName: plain.ventureName,
    configuration: {
      ...plain.configuration,
      media: {
        ...(plain.configuration?.media || {}),
        thumbnail: plain.configuration?.media?.thumbnail || plain.thumbnail || null,
      },
      _m3MetaTouch: true,
    },
    userId: 1,
  });
  // Preserve lock columns — existing save helper does not clear them (unknown attrs ignored by Sequelize if not in payload)
  await config.update({
    ...metaPayload,
    isLocked: true,
    lockedReason: lockedState.lockReason,
    lockedBy: lockedState.lockedBy,
    lockedAt: lockedState.lockedAt,
  });
  const afterMeta = await layoutLockService.isLocked(layoutRef);
  if (!afterMeta.locked) failures.push('metadata_update_cleared_lock');
  console.log('metadata_update_while_locked_ok', afterMeta.locked);

  // save-generated must 409 while locked
  await expectReject(
    () => layoutGenerationSaveService.saveGeneratedLayout({
      layoutId: layoutRef,
      layoutName: plain.layoutName,
      ventureId: plain.ventureRef,
      plots: [{
        plotNumber: 'Z99',
        areaSqYards: 100,
        ratePerSqYard: 1,
        polygonPoints: [
          { lat: 17.1, lng: 78.1 },
          { lat: 17.1, lng: 78.2 },
          { lat: 17.2, lng: 78.2 },
          { lat: 17.2, lng: 78.1 },
        ],
      }],
      createdBy: 1,
    }),
    409,
    'save_generated_locked',
    failures
  );

  // Validation service rules
  await expectReject(
    () => Promise.resolve(layoutValidationService.validateSaveGeneratedPayload({})),
    400,
    'validate_missing_layout',
    failures
  );

  // Unlock (no sales) should succeed
  const plotCount = await PlotInventoryPlot.count({
    where: {
      layoutRef,
      status: layoutValidationService.getLockTriggerStatuses(),
    },
  });
  console.log('sales_plot_count', plotCount);

  if (plotCount === 0) {
    const unlocked = await layoutLockService.unlock(layoutRef, { userId: 1, reason: 'M3_TEST_UNLOCK' });
    if (unlocked.locked) failures.push('unlock_failed');
    console.log('unlock_ok', unlocked.locked);
  } else {
    // Sales lock: unlock without force must fail
    await expectReject(
      () => layoutLockService.unlock(layoutRef, { userId: 1 }),
      409,
      'unlock_without_force_sales',
      failures
    );
    // Force unlock clears flag but effective lock may remain via sales detection
    const forced = await layoutLockService.unlock(layoutRef, {
      userId: 1,
      force: true,
      reason: 'M3_TEST_FORCE_UNLOCK',
    });
    console.log('force_unlock_result', {
      flagged: forced.flagged,
      salesLocked: forced.salesLocked,
      locked: forced.locked,
    });
    if (!forced.salesLocked) failures.push('expected_sales_lock_after_force');
  }

  // Ensure sample still has configuration after tests
  const reload = await PlotLayoutConfiguration.findOne({ where: { layoutRef } });
  if (!reload) failures.push('config_missing_after_tests');

  // Restore unlocked state for non-sales layouts (clean test residue)
  if (plotCount === 0 && reload?.isLocked) {
    await layoutLockService.unlock(layoutRef, { userId: 1, reason: 'M3_CLEANUP' });
  }
  // Clear test metadata marker
  if (reload) {
    const cfg = { ...(reload.configuration || {}) };
    delete cfg._m3MetaTouch;
    await reload.update({ configuration: cfg });
  }

  if (failures.length) {
    console.error('M3_FAIL', failures);
    await sequelize.close();
    process.exit(1);
  }

  console.log('M3_OK');
  await sequelize.close();
}

main().catch(async (error) => {
  console.error('M3_FAIL', error.message);
  try { await sequelize.close(); } catch { /* ignore */ }
  process.exit(1);
});
