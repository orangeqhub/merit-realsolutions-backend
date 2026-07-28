'use strict';

/**
 * Milestone 4 verification — dual-write + runtime reads + audit (no API contract changes).
 */
require('dotenv').config();
const { sequelize, PlotLayoutConfiguration } = require('../models');
const { ensureLayoutConfiguration, extractLayoutMarketing } = require('../services/plotInventory/layoutPublicSupport');
const layoutConfigSaveService = require('../services/plotInventory/layoutConfigSaveService');
const layoutGenerationSaveService = require('../services/plotInventory/layoutGenerationSaveService');
const layoutLockService = require('../services/plotInventory/layoutLockService');

async function main() {
  const failures = [];
  await sequelize.authenticate();

  const layoutRef = 'LYT-3001';
  const before = await PlotLayoutConfiguration.findOne({ where: { layoutRef } });
  if (!before) {
    console.error('M4_FAIL missing layout');
    process.exit(1);
  }
  const beforePlain = before.get({ plain: true });
  const beforeLifecycle = beforePlain.lifecycleStatus;
  const beforeLocked = beforePlain.isLocked;
  const beforeGeneratedAt = beforePlain.lastGeneratedAt;

  // Profile dual-write (non-destructive)
  const updated = await ensureLayoutConfiguration({
    layoutId: layoutRef,
    layoutName: beforePlain.layoutName,
    ventureId: beforePlain.ventureRef,
    ventureName: beforePlain.ventureName,
    configuration: {
      source: 'admin',
      phase: beforePlain.configuration?.phase || beforePlain.layoutNumber || 'Phase 1',
    },
    media: beforePlain.configuration?.media || {},
    amenities: beforePlain.configuration?.amenities || null,
    userId: 1,
    operation: 'profile',
  });

  const after = updated.get({ plain: true });
  console.log('dual_write', {
    hasConfiguration: Boolean(after.configuration && Object.keys(after.configuration).length),
    hasLegacy: Boolean(after.legacyConfig && Object.keys(after.legacyConfig).length),
    hasRender: Boolean(after.renderConfig),
    hasGeneration: after.generationConfig != null,
    hasEditor: after.editorConfig != null,
    engineMode: after.engineMode,
    updatedBy: after.updatedBy,
    lifecycleStatus: after.lifecycleStatus,
    lastGeneratedAtUnchanged: String(after.lastGeneratedAt) === String(beforeGeneratedAt),
  });

  if (!after.configuration) failures.push('configuration_missing');
  if (!after.legacyConfig) failures.push('legacyConfig_missing');
  if (!after.renderConfig) failures.push('renderConfig_missing');
  if (after.generationConfig == null) failures.push('generationConfig_null');
  if (after.editorConfig == null) failures.push('editorConfig_null');
  if (after.engineMode !== 'LEAFLET') failures.push('engine_not_leaflet');
  if (after.updatedBy !== 1) failures.push('updatedBy_not_set');
  if (after.lifecycleStatus !== beforeLifecycle) failures.push('lifecycle_changed_unexpectedly');
  if (Boolean(after.isLocked) !== Boolean(beforeLocked)) failures.push('lock_changed_unexpectedly');
  if (String(after.lastGeneratedAt) !== String(beforeGeneratedAt)) {
    failures.push('lastGeneratedAt_changed_on_profile');
  }

  // Runtime resolve never null
  const runtime = layoutConfigSaveService.resolveRuntimeConfig(after);
  if (!runtime.configuration || typeof runtime.configuration !== 'object') {
    failures.push('runtime_configuration_invalid');
  }
  if (!runtime.renderConfig || !runtime.renderConfig.engineMode) {
    failures.push('runtime_render_invalid');
  }
  if (runtime.generationConfig == null || runtime.editorConfig == null) {
    failures.push('runtime_modular_null');
  }
  console.log('runtime_ok', {
    engine: runtime.engineMode,
    renderEngine: runtime.renderConfig.engineMode,
    mediaKeys: Object.keys(runtime.configuration.media || {}),
  });

  // Marketing extract still works
  const marketing = extractLayoutMarketing(after);
  console.log('marketing', {
    hasBanner: Boolean(marketing.banner || marketing.thumbnail),
    amenityCount: (marketing.amenities || []).length,
  });

  // getGeneratedLayout response shape unchanged (has configuration key)
  const generated = await layoutGenerationSaveService.getGeneratedLayout(layoutRef);
  if (!generated || !generated.configuration) failures.push('getGeneratedLayout_shape');
  if (generated.layoutId !== layoutRef) failures.push('getGeneratedLayout_id');

  // Lock behavior unchanged: lock then save-generated 409; profile still ok
  await layoutLockService.lock(layoutRef, { userId: 1, reason: 'M4_TEST_LOCK' });
  try {
    await layoutGenerationSaveService.saveGeneratedLayout({
      layoutId: layoutRef,
      layoutName: after.layoutName,
      ventureId: after.ventureRef,
      plots: [{
        plotNumber: 'Z98',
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
    });
    failures.push('save_generated_should_409');
  } catch (error) {
    if (error.status !== 409) failures.push(`save_generated_status_${error.status}`);
    else console.log('lock_still_enforced', error.code);
  }

  await ensureLayoutConfiguration({
    layoutId: layoutRef,
    layoutName: after.layoutName,
    ventureId: after.ventureRef,
    media: after.configuration?.media || {},
    userId: 1,
    operation: 'profile',
  });
  const stillLocked = await layoutLockService.isLocked(layoutRef);
  if (!stillLocked.locked) failures.push('profile_cleared_lock');

  await layoutLockService.unlock(layoutRef, { userId: 1, reason: 'M4_CLEANUP' });

  // Simulate audit generate fields without full wipe (unit of applyAuditFields)
  const auditPayload = layoutConfigSaveService.buildConfigurationRecord({
    layoutRef,
    layoutName: after.layoutName,
    ventureRef: after.ventureRef,
    ventureName: after.ventureName,
    configuration: after.configuration,
    userId: 1,
    existing: after,
    operation: 'generate',
  });
  if (!auditPayload.lastGeneratedAt) failures.push('generate_audit_missing_at');
  if (auditPayload.lastGeneratedBy !== 1) failures.push('generate_audit_missing_by');
  if (auditPayload.createdBy !== undefined && after.createdBy != null) {
    // should be stripped on update
    failures.push('createdBy_overwritten_on_update');
  }
  console.log('generate_audit_payload', {
    lastGeneratedBy: auditPayload.lastGeneratedBy,
    hasLastGeneratedAt: Boolean(auditPayload.lastGeneratedAt),
    createdByStripped: !Object.prototype.hasOwnProperty.call(auditPayload, 'createdBy'),
  });

  if (failures.length) {
    console.error('M4_FAIL', failures);
    await sequelize.close();
    process.exit(1);
  }

  console.log('M4_OK');
  await sequelize.close();
}

main().catch(async (error) => {
  console.error('M4_FAIL', error.message);
  try { await sequelize.close(); } catch { /* ignore */ }
  process.exit(1);
});
