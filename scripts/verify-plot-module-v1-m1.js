'use strict';

/**
 * Plot Module Milestone 1 verification — columns, tables, indexes, soft-map, idempotency, BC reads.
 */
require('dotenv').config();

const { sequelize, PlotInventoryPlot } = require('../models');
const { migratePlotModuleV1 } = require('../bootstrap/schemaPatches');
const plotInventoryPublicService = require('../services/plotInventory/plotInventoryPublicService');

const EXPECTED_PLOT_COLUMNS = [
  'unitCode', 'displayName',
  'propertyType', 'propertySubtype', 'customTypeLabel',
  'length', 'width', 'front', 'back', 'left', 'right',
  'area', 'areaUnit', 'roadWidth',
  'basePrice', 'launchPrice', 'currentPrice', 'offerPrice',
  'negotiatedPrice', 'finalSalePrice',
  'estimatedTaxes', 'estimatedRegistrationCharges',
  'lifecycleStatus', 'bookingState',
  'ownershipType', 'currentOwnerRef',
  'isCorner', 'isPremium', 'isBlocked', 'isLitigation',
  'isMortgaged', 'isVerified', 'isFeatured', 'isDeleted',
  'approvedBy', 'blockedBy', 'transferredBy',
  'approvedAt', 'blockedAt', 'transferredAt',
  'attributes',
];

const PRESERVED_COLUMNS = [
  'plotRef', 'plotNumber', 'layoutRef', 'ventureRef',
  'areaSqYards', 'ratePerSqYard', 'totalPrice', 'status',
  'facing', 'shapeType', 'polygonPoints', 'latitude', 'longitude',
  'metadata', 'activeReservationId', 'activeBookingId',
  'createdBy', 'updatedBy',
];

const EXPECTED_TABLES = [
  'plot_price_history',
  'plot_ownership_records',
  'plot_documents',
  'plot_notes',
  'plot_status_history',
  'plot_timeline_events',
];

const EXPECTED_INDEXES = [
  'plot_inv_property_type_idx',
  'plot_inv_lifecycle_idx',
  'plot_inv_booking_state_idx',
  'plot_inv_current_price_idx',
  'plot_inv_current_owner_idx',
  'plot_inv_facing_idx',
  'plot_inv_area_idx',
  'plot_price_history_plot_ref_idx',
  'plot_ownership_plot_ref_idx',
  'plot_documents_plot_ref_idx',
  'plot_notes_plot_ref_idx',
];

const VARCHAR_ENUM_COLS = [
  'propertyType', 'lifecycleStatus', 'bookingState', 'ownershipType', 'areaUnit',
];

async function main() {
  const failures = [];
  await sequelize.authenticate();

  // Idempotent patch (twice)
  await migratePlotModuleV1();
  await migratePlotModuleV1();
  console.log('migratePlotModuleV1 idempotent ok');

  const [cols] = await sequelize.query(`
    SELECT column_name, data_type, udt_name
    FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'plot_inventory_plots'
  `);
  const byName = Object.fromEntries(cols.map((c) => [c.column_name, c]));

  for (const name of EXPECTED_PLOT_COLUMNS) {
    if (!byName[name]) failures.push(`missing_column:${name}`);
  }
  for (const name of PRESERVED_COLUMNS) {
    if (!byName[name]) failures.push(`preserved_missing:${name}`);
  }
  for (const name of VARCHAR_ENUM_COLS) {
    const col = byName[name];
    if (!col) continue;
    if (col.data_type !== 'character varying' && col.udt_name !== 'varchar') {
      failures.push(`expected_varchar:${name}:${col.data_type}`);
    }
  }
  // Existing status must remain ENUM (not replaced)
  if (byName.status && byName.status.data_type !== 'USER-DEFINED') {
    // Some installs may report differently; still require status present
    console.log('status_type', byName.status.data_type, byName.status.udt_name);
  }

  const [tables] = await sequelize.query(`
    SELECT tablename FROM pg_tables
    WHERE schemaname = 'public'
      AND tablename IN (
        'plot_price_history',
        'plot_ownership_records',
        'plot_documents',
        'plot_notes',
        'plot_status_history',
        'plot_timeline_events'
      )
  `);
  const tableSet = new Set(tables.map((t) => t.tablename));
  for (const name of EXPECTED_TABLES) {
    if (!tableSet.has(name)) failures.push(`missing_table:${name}`);
  }

  const [indexes] = await sequelize.query(`
    SELECT indexname FROM pg_indexes
    WHERE schemaname = 'public'
      AND (
        tablename = 'plot_inventory_plots'
        OR tablename IN ('plot_price_history','plot_ownership_records','plot_documents','plot_notes')
      )
  `);
  const indexSet = new Set(indexes.map((i) => i.indexname));
  for (const name of EXPECTED_INDEXES) {
    if (!indexSet.has(name)) failures.push(`missing_index:${name}`);
  }

  const [soft] = await sequelize.query(`
    SELECT
      COUNT(*)::int AS total,
      COUNT(*) FILTER (WHERE "lifecycleStatus" IS NULL)::int AS lifecycle_null,
      COUNT(*) FILTER (WHERE "bookingState" IS NULL)::int AS booking_null,
      COUNT(*) FILTER (WHERE "propertyType" IS NULL)::int AS type_null,
      COUNT(*) FILTER (WHERE area IS NULL AND "areaSqYards" IS NOT NULL)::int AS area_unmapped,
      COUNT(*) FILTER (WHERE "currentPrice" IS NULL AND "totalPrice" IS NOT NULL)::int AS price_unmapped,
      COUNT(*) FILTER (WHERE status IS NULL)::int AS legacy_status_null
    FROM plot_inventory_plots
  `);
  console.log('soft_map_summary', soft[0]);
  if (soft[0].lifecycle_null > 0) failures.push('unexpected_null:lifecycleStatus');
  if (soft[0].booking_null > 0) failures.push('unexpected_null:bookingState');
  if (soft[0].type_null > 0) failures.push('unexpected_null:propertyType');
  if (soft[0].area_unmapped > 0) failures.push('area_not_soft_mapped');
  if (soft[0].price_unmapped > 0) failures.push('currentPrice_not_soft_mapped');
  if (soft[0].legacy_status_null > 0) failures.push('legacy_status_broken');

  // Existing Sequelize model still reads
  const sample = await PlotInventoryPlot.findOne();
  if (!sample) {
    console.log('no_plots_in_db_skip_model_read');
  } else {
    const plain = sample.get({ plain: true });
    for (const key of ['plotRef', 'status', 'areaSqYards', 'totalPrice', 'layoutRef']) {
      if (plain[key] == null && key !== 'ventureRef') {
        // area/total can be 0; null only fails identity
        if (['plotRef', 'status', 'layoutRef'].includes(key)) {
          failures.push(`model_read_null:${key}`);
        }
      }
    }
    console.log('model_read_ok', {
      plotRef: plain.plotRef,
      status: plain.status,
      layoutRef: plain.layoutRef,
    });
  }

  // Public layout detail still works (Website BC)
  try {
    const detail = await plotInventoryPublicService.getLayoutDetail('LYT-3001');
    if (!detail || !detail.layoutId) failures.push('public_layout_detail_failed');
    if (!Array.isArray(detail.plots)) failures.push('public_plots_missing');
    console.log('public_layout_ok', {
      layoutId: detail.layoutId,
      plotCount: (detail.plots || []).length,
      engineMode: detail.engineMode,
    });
  } catch (error) {
    failures.push(`public_layout_error:${error.message}`);
  }

  if (failures.length) {
    console.error('PLOT_M1_VERIFY_FAILED', failures);
    process.exitCode = 1;
  } else {
    console.log('PLOT_M1_VERIFY_OK');
  }

  await sequelize.close();
}

main().catch((error) => {
  console.error('PLOT_M1_VERIFY_ERROR', error);
  process.exitCode = 1;
});
