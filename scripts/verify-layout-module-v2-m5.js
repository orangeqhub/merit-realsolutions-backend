'use strict';

/**
 * Milestone 5 verification — additive API/DTO fields, BC preserved.
 */
require('dotenv').config();
const { sequelize } = require('../models');
const plotInventoryPublicService = require('../services/plotInventory/plotInventoryPublicService');
const layoutGenerationSaveService = require('../services/plotInventory/layoutGenerationSaveService');
const layoutLockService = require('../services/plotInventory/layoutLockService');

const REQUIRED_PUBLIC_KEYS = [
  'id', 'layoutId', 'name', 'ventureId', 'configuration',
  'plots', 'roads', 'statistics', 'stats', 'gallery',
];

const REQUIRED_PUBLIC_V2 = [
  'layoutType', 'engineMode', 'lifecycleStatus', 'isLocked', 'version', 'revision',
];

const REQUIRED_ADMIN_V2 = [
  'layoutType', 'layoutNumber', 'layoutCode',
  'engineMode', 'canvasWidth', 'canvasHeight',
  'lifecycleStatus', 'isLocked',
  'version', 'revision', 'parentLayoutRef', 'createdFrom',
];

async function main() {
  const failures = [];
  await sequelize.authenticate();
  const layoutRef = 'LYT-3001';

  // Discover venture from layout detail
  const detail = await plotInventoryPublicService.getLayoutDetail(layoutRef);
  for (const key of REQUIRED_PUBLIC_KEYS) {
    if (!(key in detail)) failures.push(`public_detail_missing:${key}`);
  }
  for (const key of REQUIRED_PUBLIC_V2) {
    if (!(key in detail)) failures.push(`public_v2_missing:${key}`);
  }
  if (!detail.configuration || typeof detail.configuration !== 'object') {
    failures.push('public_configuration_invalid');
  }
  if (detail.engineMode !== 'LEAFLET') failures.push('public_engine');
  console.log('public_detail', {
    layoutId: detail.layoutId,
    layoutType: detail.layoutType,
    engineMode: detail.engineMode,
    lifecycleStatus: detail.lifecycleStatus,
    isLocked: detail.isLocked,
    version: detail.version,
    plotCount: (detail.plots || []).length,
  });

  const ventureId = detail.ventureId;
  if (ventureId) {
    const list = await plotInventoryPublicService.listLayoutsByVenture(ventureId);
    if (!Array.isArray(list) || !list.length) failures.push('public_list_empty');
    const first = list.find((l) => l.layoutId === layoutRef) || list[0];
    for (const key of REQUIRED_PUBLIC_V2) {
      if (!(key in first)) failures.push(`public_list_v2_missing:${key}`);
    }
    console.log('public_list', { count: list.length, sample: first.layoutId, engineMode: first.engineMode });
  } else {
    failures.push('no_venture_on_layout');
  }

  const generated = await layoutGenerationSaveService.getGeneratedLayout(layoutRef);
  if (!generated) failures.push('admin_generated_missing');
  else {
    for (const key of REQUIRED_ADMIN_V2) {
      if (!(key in generated)) failures.push(`admin_generated_v2_missing:${key}`);
    }
    if (!generated.configuration) failures.push('admin_generated_configuration');
    if (!('plots' in generated) || !('roads' in generated)) failures.push('admin_generated_legacy');
    console.log('admin_generated', {
      layoutType: generated.layoutType,
      engineMode: generated.engineMode,
      lifecycleStatus: generated.lifecycleStatus,
      version: generated.version,
      revision: generated.revision,
    });
  }

  // Lock still 409
  await layoutLockService.lock(layoutRef, { userId: 1, reason: 'M5_TEST' });
  try {
    await layoutGenerationSaveService.saveGeneratedLayout({
      layoutId: layoutRef,
      plots: [{
        plotNumber: 'Z97',
        areaSqYards: 10,
        ratePerSqYard: 1,
        polygonPoints: [
          { lat: 1, lng: 1 }, { lat: 1, lng: 2 }, { lat: 2, lng: 2 }, { lat: 2, lng: 1 },
        ],
      }],
      createdBy: 1,
    });
    failures.push('expected_409');
  } catch (error) {
    if (error.status !== 409) failures.push(`lock_status_${error.status}`);
    else console.log('lock_409_ok');
  }
  await layoutLockService.unlock(layoutRef, { userId: 1, reason: 'M5_CLEANUP' });

  if (failures.length) {
    console.error('M5_FAIL', failures);
    await sequelize.close();
    process.exit(1);
  }
  console.log('M5_OK');
  await sequelize.close();
}

main().catch(async (e) => {
  console.error('M5_FAIL', e.message);
  try { await sequelize.close(); } catch { /* ignore */ }
  process.exit(1);
});
