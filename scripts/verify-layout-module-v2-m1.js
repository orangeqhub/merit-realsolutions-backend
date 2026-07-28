'use strict';

require('dotenv').config();
const { sequelize } = require('../models');
const { migrateLayoutModuleV2 } = require('../bootstrap/schemaPatches');

async function main() {
  await sequelize.authenticate();
  console.log('DB ok');

  const [before] = await sequelize.query(`
    SELECT column_name
    FROM information_schema.columns
    WHERE table_name = 'plot_layout_configurations'
    ORDER BY ordinal_position
  `);
  console.log('column_count_before', before.length);

  await migrateLayoutModuleV2();
  console.log('migrateLayoutModuleV2 complete');

  const [keyCols] = await sequelize.query(`
    SELECT column_name
    FROM information_schema.columns
    WHERE table_name = 'plot_layout_configurations'
      AND column_name IN (
        'lifecycleStatus', 'engineMode', 'legacyConfig',
        'isLocked', 'layoutType', 'generationConfig', 'renderConfig'
      )
    ORDER BY column_name
  `);
  console.log('key_columns', keyCols.map((r) => r.column_name));

  const [counts] = await sequelize.query(`
    SELECT
      COUNT(*)::int AS total,
      COUNT(*) FILTER (WHERE "lifecycleStatus" = 'PUBLISHED')::int AS published,
      COUNT(*) FILTER (WHERE "isLocked" = true)::int AS locked,
      COUNT(*) FILTER (WHERE "engineMode" = 'LEAFLET')::int AS leaflet,
      COUNT(*) FILTER (WHERE "legacyConfig" IS NOT NULL)::int AS with_legacy
    FROM plot_layout_configurations
  `);
  console.log('soft_map', counts[0]);

  // Smoke: existing model still loads configurations without new attrs
  const { PlotLayoutConfiguration } = require('../models');
  const sample = await PlotLayoutConfiguration.findOne({
    attributes: ['id', 'layoutRef', 'layoutName', 'ventureRef', 'configuration'],
  });
  console.log('model_smoke', sample ? { id: sample.id, layoutRef: sample.layoutRef } : null);

  const [meta] = await sequelize.query(`
    SELECT name FROM "SequelizeMeta"
    WHERE name LIKE '%layout%' OR name LIKE '%20260725%'
    ORDER BY name
  `);
  console.log('sequelize_meta', meta);

  await sequelize.close();
  console.log('MILESTONE_1_OK');
}

main().catch((error) => {
  console.error('MILESTONE_1_FAIL', error.message);
  process.exit(1);
});
