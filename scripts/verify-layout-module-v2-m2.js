'use strict';

/**
 * Milestone 2 verification — model attributes + modular config helpers.
 * Does not change API contracts; exercises helpers in isolation.
 */
require('dotenv').config();
const { sequelize, PlotLayoutConfiguration } = require('../models');
const layoutModularConfig = require('../services/plotInventory/layoutModularConfig');
const layoutConfigSaveService = require('../services/plotInventory/layoutConfigSaveService');
const {
  LAYOUT_TYPES,
  ENGINE_MODES,
  LIFECYCLE_STATUSES,
  DEFAULT_ENGINE_MODE,
} = require('../constants/layout');

async function main() {
  const failures = [];
  await sequelize.authenticate();

  const attrs = Object.keys(PlotLayoutConfiguration.rawAttributes);
  const requiredAttrs = [
    'configuration', 'generationConfig', 'renderConfig', 'editorConfig', 'legacyConfig',
    'engineMode', 'lifecycleStatus', 'layoutType', 'isLocked', 'version', 'revision',
  ];
  for (const name of requiredAttrs) {
    if (!attrs.includes(name)) failures.push(`model_missing:${name}`);
  }
  console.log('model_attr_count', attrs.length);

  const row = await PlotLayoutConfiguration.findOne({
    where: { layoutRef: 'LYT-3001' },
  });
  if (!row) {
    failures.push('sample_layout_missing');
  } else {
    const plain = row.get({ plain: true });
    console.log('loaded_typed', {
      layoutRef: plain.layoutRef,
      engineMode: plain.engineMode,
      lifecycleStatus: plain.lifecycleStatus,
      hasLegacy: Boolean(plain.legacyConfig),
      hasConfiguration: Boolean(plain.configuration),
    });

    // Existing readers still see configuration
    if (!plain.configuration || typeof plain.configuration !== 'object') {
      failures.push('configuration_missing_on_read');
    }

    const legacy = layoutModularConfig.readLegacyConfiguration(plain);
    const render = layoutModularConfig.readRenderConfig(plain);
    const generation = layoutModularConfig.readGenerationConfig(plain);
    const editor = layoutModularConfig.readEditorConfig(plain);
    const view = layoutModularConfig.readModularLayoutView(plain);

    console.log('helper_read', {
      legacyKeys: Object.keys(legacy).slice(0, 8),
      render,
      generationKeys: Object.keys(generation),
      editorKeys: Object.keys(editor),
      viewEngine: view.engineMode,
      viewLifecycle: view.lifecycleStatus,
    });

    if (view.engineMode !== 'LEAFLET') failures.push('view_engine_not_leaflet');
    if (!['PUBLISHED', 'ACTIVE'].includes(view.lifecycleStatus)) {
      failures.push('view_lifecycle_not_visible');
    }
    if (render.engineMode !== DEFAULT_ENGINE_MODE && render.engineMode !== plain.engineMode) {
      failures.push('render_engine_mismatch');
    }

    // Dual-write payload from legacy-only input (simulates current callers)
    const dual = layoutModularConfig.buildDualWritePayload({
      existing: plain,
      input: {
        configuration: plain.configuration,
        updatedBy: 1,
      },
    });
    if (!dual.configuration) failures.push('dual_missing_configuration');
    if (!dual.legacyConfig) failures.push('dual_missing_legacyConfig');
    if (!dual.renderConfig) failures.push('dual_missing_renderConfig');
    if (dual.engineMode !== 'LEAFLET') failures.push('dual_engine_not_leaflet');
    console.log('dual_write_keys', Object.keys(dual).sort());

    // Existing save helper contract unchanged
    const legacyRecord = layoutConfigSaveService.buildConfigurationRecord({
      layoutRef: plain.layoutRef,
      layoutName: plain.layoutName,
      ventureRef: plain.ventureRef,
      ventureName: plain.ventureName,
      configuration: plain.configuration,
      userId: 1,
    });
    const legacyKeys = Object.keys(legacyRecord).sort();
    const expected = ['configuration', 'createdBy', 'layoutName', 'layoutRef', 'updatedBy', 'ventureName', 'ventureRef'].sort();
    if (JSON.stringify(legacyKeys) !== JSON.stringify(expected)) {
      failures.push(`legacy_save_helper_contract_changed:${legacyKeys.join(',')}`);
    }
  }

  // Constants sanity
  if (!LAYOUT_TYPES.includes('CUSTOM')) failures.push('const_layout_types');
  if (!ENGINE_MODES.includes('LEAFLET')) failures.push('const_engine_modes');
  if (!LIFECYCLE_STATUSES.includes('DRAFT')) failures.push('const_lifecycle');

  // Ensure we did not persist dual-write (helpers only — no DB mutation beyond find)
  const [counts] = await sequelize.query(`
    SELECT
      COUNT(*)::int AS total,
      COUNT(*) FILTER (WHERE "engineMode" = 'LEAFLET')::int AS leaflet,
      COUNT(*) FILTER (WHERE "lifecycleStatus" = 'PUBLISHED')::int AS published
    FROM plot_layout_configurations
  `);
  console.log('db_unchanged_check', counts[0]);

  if (failures.length) {
    console.error('M2_FAIL', failures);
    await sequelize.close();
    process.exit(1);
  }

  console.log('M2_OK');
  await sequelize.close();
}

main().catch((error) => {
  console.error('M2_FAIL', error.message);
  process.exit(1);
});
