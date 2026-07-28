'use strict';

/**
 * Final Milestone 1 verification — columns, indexes, soft-map, idempotency.
 * Does not mutate business data beyond re-running the additive IF NOT EXISTS patch.
 */
require('dotenv').config();
const { sequelize } = require('../models');
const { migrateLayoutModuleV2 } = require('../bootstrap/schemaPatches');

const EXPECTED_COLUMNS = [
  'layoutCode', 'layoutNumber', 'layoutType', 'description', 'displayOrder', 'lifecycleStatus',
  'version', 'revision', 'parentLayoutRef', 'createdFrom',
  'isLocked', 'lockedAt', 'lockedReason', 'lockedBy',
  'canvasWidth', 'canvasHeight', 'defaultZoom', 'minZoom', 'maxZoom',
  'backgroundType', 'backgroundFile', 'thumbnail', 'northDirection', 'coordinateSystem',
  'rotation', 'scale', 'viewport', 'layers', 'backgrounds',
  'engineMode',
  'generationConfig', 'renderConfig', 'editorConfig', 'legacyConfig',
  'masterPlanPdf', 'masterPlanImage', 'websiteImage', 'svgFile', 'cadExport',
  'approvedBy', 'approvedAt', 'lastGeneratedBy', 'lastGeneratedAt',
  'lastPublishedBy', 'lastPublishedAt',
];

const EXPECTED_INDEXES = [
  'plot_layout_cfg_venture_display_idx',
  'plot_layout_cfg_lifecycle_idx',
  'plot_layout_cfg_parent_idx',
  'plot_layout_cfg_locked_idx',
  'plot_layout_cfg_engine_idx',
];

async function main() {
  const failures = [];
  await sequelize.authenticate();

  const [cols] = await sequelize.query(`
    SELECT column_name, data_type, udt_name, column_default, is_nullable
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'plot_layout_configurations'
    ORDER BY ordinal_position
  `);
  const byName = Object.fromEntries(cols.map((c) => [c.column_name, c]));

  for (const name of EXPECTED_COLUMNS) {
    if (!byName[name]) failures.push(`missing_column:${name}`);
  }

  // VARCHAR status fields (not PG ENUMs) — Hostinger-safe choice from architecture.
  const typedStringCols = ['layoutType', 'lifecycleStatus', 'engineMode', 'createdFrom', 'backgroundType'];
  for (const name of typedStringCols) {
    const col = byName[name];
    if (!col) continue;
    if (col.data_type !== 'character varying' && col.udt_name !== 'varchar') {
      failures.push(`expected_varchar:${name}:${col.data_type}`);
    }
  }

  // No PG ENUMs / CHECK constraints required for layout v2 (documented VARCHAR approach).
  const [checks] = await sequelize.query(`
    SELECT con.conname
    FROM pg_constraint con
    JOIN pg_class rel ON rel.oid = con.conrelid
    WHERE rel.relname = 'plot_layout_configurations'
      AND con.contype IN ('c', 'e')
  `);
  console.log('check_or_enum_constraints', checks.map((r) => r.conname));

  const [indexes] = await sequelize.query(`
    SELECT indexname
    FROM pg_indexes
    WHERE tablename = 'plot_layout_configurations'
    ORDER BY indexname
  `);
  const indexNames = new Set(indexes.map((r) => r.indexname));
  for (const name of EXPECTED_INDEXES) {
    if (!indexNames.has(name)) failures.push(`missing_index:${name}`);
  }
  console.log('indexes_ok', EXPECTED_INDEXES.every((n) => indexNames.has(n)));

  const [soft] = await sequelize.query(`
    SELECT
      COUNT(*)::int AS total,
      COUNT(*) FILTER (WHERE "engineMode" IS NULL)::int AS engine_null,
      COUNT(*) FILTER (WHERE "lifecycleStatus" IS NULL)::int AS lifecycle_null,
      COUNT(*) FILTER (WHERE "legacyConfig" IS NULL)::int AS legacy_null,
      COUNT(*) FILTER (WHERE "engineMode" = 'LEAFLET')::int AS leaflet,
      COUNT(*) FILTER (WHERE "lifecycleStatus" IN ('PUBLISHED','ACTIVE'))::int AS visible,
      COUNT(*) FILTER (WHERE "layoutType" IS NULL)::int AS type_null,
      COUNT(*) FILTER (WHERE version IS NULL)::int AS version_null,
      COUNT(*) FILTER (WHERE "isLocked" IS NULL)::int AS locked_null,
      COUNT(*) FILTER (WHERE "layoutRef" IS NULL OR "layoutRef" = '')::int AS layout_ref_bad,
      COUNT(*) FILTER (WHERE configuration IS NULL)::int AS configuration_null
    FROM plot_layout_configurations
  `);
  console.log('soft_map_summary', soft[0]);

  if (soft[0].engine_null > 0) failures.push('unexpected_null:engineMode');
  if (soft[0].lifecycle_null > 0) failures.push('unexpected_null:lifecycleStatus');
  if (soft[0].legacy_null > 0) failures.push('unexpected_null:legacyConfig');
  if (soft[0].type_null > 0) failures.push('unexpected_null:layoutType');
  if (soft[0].version_null > 0) failures.push('unexpected_null:version');
  if (soft[0].locked_null > 0) failures.push('unexpected_null:isLocked');
  if (soft[0].layout_ref_bad > 0) failures.push('required_null:layoutRef');
  if (soft[0].configuration_null > 0) failures.push('required_null:configuration');

  const [sample] = await sequelize.query(`
    SELECT "layoutRef", "engineMode", "lifecycleStatus",
           ("legacyConfig" IS NOT NULL) AS has_legacy,
           "layoutType", version, revision, "isLocked"
    FROM plot_layout_configurations
    ORDER BY id
    LIMIT 10
  `);
  console.log('sample_rows', sample);

  // Idempotency: re-run patch; column count and soft-map must remain stable.
  const colCountBefore = cols.length;
  await migrateLayoutModuleV2();
  const [colsAfter] = await sequelize.query(`
    SELECT COUNT(*)::int AS n
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'plot_layout_configurations'
  `);
  const [softAfter] = await sequelize.query(`
    SELECT
      COUNT(*)::int AS total,
      COUNT(*) FILTER (WHERE "engineMode" = 'LEAFLET')::int AS leaflet,
      COUNT(*) FILTER (WHERE "lifecycleStatus" IN ('PUBLISHED','ACTIVE'))::int AS visible,
      COUNT(*) FILTER (WHERE "legacyConfig" IS NOT NULL)::int AS with_legacy
    FROM plot_layout_configurations
  `);
  console.log('idempotency', {
    colCountBefore,
    colCountAfter: colsAfter[0].n,
    softBefore: soft[0],
    softAfter: softAfter[0],
  });
  if (colsAfter[0].n !== colCountBefore) failures.push('idempotency:column_count_changed');
  if (softAfter[0].total !== soft[0].total) failures.push('idempotency:row_count_changed');
  if (softAfter[0].leaflet !== soft[0].leaflet) failures.push('idempotency:leaflet_changed');
  if (softAfter[0].visible !== soft[0].visible) failures.push('idempotency:visible_changed');

  const [meta] = await sequelize.query(`
    SELECT name FROM "SequelizeMeta"
    WHERE name = '20260725000002-layout-module-v2-columns.js'
  `);
  if (!meta.length) failures.push('migration_not_registered');

  if (failures.length) {
    console.error('M1_FINAL_FAIL', failures);
    await sequelize.close();
    process.exit(1);
  }

  console.log('M1_FINAL_OK');
  await sequelize.close();
}

main().catch((error) => {
  console.error('M1_FINAL_FAIL', error.message);
  process.exit(1);
});
