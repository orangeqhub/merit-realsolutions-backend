'use strict';

/**
 * Wipe venture / layout / plot inventory data so Admin + Website can be tested from scratch.
 *
 * Usage: node scripts/clear-venture-inventory.js
 */
require('dotenv').config();
const { Client } = require('pg');

async function tableExists(client, table) {
  const r = await client.query(
    `SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = $1 LIMIT 1`,
    [table]
  );
  return r.rowCount > 0;
}

async function columnExists(client, table, column) {
  const r = await client.query(
    `SELECT 1 FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = $1 AND column_name = $2 LIMIT 1`,
    [table, column]
  );
  return r.rowCount > 0;
}

async function deleteAll(client, table) {
  if (!(await tableExists(client, table))) {
    console.log(`[clear] Skip missing table: ${table}`);
    return 0;
  }
  const before = await client.query(`SELECT COUNT(*)::int AS n FROM "${table}"`);
  const count = before.rows[0].n;
  await client.query(`DELETE FROM "${table}"`);
  console.log(`[clear] Cleared ${table} (${count} rows)`);
  return count;
}

async function safeQuery(client, label, sql) {
  try {
    const r = await client.query(sql);
    console.log(`[clear] ${label} (${r.rowCount} rows)`);
    return r.rowCount;
  } catch (error) {
    console.warn(`[clear] ${label} skipped: ${error.message}`);
    return 0;
  }
}

async function main() {
  const client = new Client({
    host: process.env.DB_HOST || 'localhost',
    port: parseInt(process.env.DB_PORT || '5432', 10),
    user: process.env.DB_USER || 'postgres',
    password: process.env.DB_PASSWORD || 'root',
    database: process.env.DB_NAME || 'meritrealsolutions_test',
  });

  await client.connect();
  console.log(`[clear] Connected to ${process.env.DB_NAME}`);

  try {
    // Plot sales dependents
    await deleteAll(client, 'booking_installments');
    await deleteAll(client, 'plot_registrations');
    await deleteAll(client, 'sale_legal_documents');
    await deleteAll(client, 'plot_status_history');
    await deleteAll(client, 'plot_timeline_events');
    await deleteAll(client, 'plot_reservations');

    // Bookings / payments linked to plot inventory (column-aware)
    if (await tableExists(client, 'Bookings')) {
      const hasPlotId = await columnExists(client, 'Bookings', 'plotInventoryPlotId');
      const hasLayoutRef = await columnExists(client, 'Bookings', 'layoutRef');
      const hasVentureRef = await columnExists(client, 'Bookings', 'ventureRef');
      const hasPlotRef = await columnExists(client, 'Bookings', 'plotRef');

      const conditions = [];
      if (hasPlotId) conditions.push('"plotInventoryPlotId" IS NOT NULL');
      if (hasLayoutRef) conditions.push('"layoutRef" IS NOT NULL');
      if (hasVentureRef) conditions.push('"ventureRef" IS NOT NULL');
      if (hasPlotRef) conditions.push('"plotRef" IS NOT NULL');

      if (conditions.length && (await tableExists(client, 'Payments'))) {
        await safeQuery(
          client,
          'Cleared Payments linked to inventory bookings',
          `DELETE FROM "Payments" WHERE "bookingId" IN (SELECT id FROM "Bookings" WHERE ${conditions.join(' OR ')})`
        );
      }

      if (conditions.length) {
        await safeQuery(
          client,
          'Cleared inventory Bookings',
          `DELETE FROM "Bookings" WHERE ${conditions.join(' OR ')}`
        );
      }
    }

    // Core inventory
    await deleteAll(client, 'plot_layout_amenities');
    await deleteAll(client, 'plot_layout_roads');
    await deleteAll(client, 'plot_layout_blocks');
    await deleteAll(client, 'plot_inventory_plots');
    await deleteAll(client, 'plot_layout_configurations');
    await deleteAll(client, 'sales_venture_assignments');
    await deleteAll(client, 'partner_venture_assignments');
    await deleteAll(client, 'company_ventures');

    if (await tableExists(client, 'partner_leads')) {
      const sets = [];
      if (await columnExists(client, 'partner_leads', 'ventureRef')) sets.push('"ventureRef" = NULL');
      if (await columnExists(client, 'partner_leads', 'ventureName')) sets.push('"ventureName" = NULL');
      if (await columnExists(client, 'partner_leads', 'layoutRef')) sets.push('"layoutRef" = NULL');
      if (await columnExists(client, 'partner_leads', 'layoutName')) sets.push('"layoutName" = NULL');
      if (await columnExists(client, 'partner_leads', 'plotRef')) sets.push('"plotRef" = NULL');
      if (await columnExists(client, 'partner_leads', 'plotNumber')) sets.push('"plotNumber" = NULL');
      if (sets.length) {
        await safeQuery(client, 'Cleared partner_leads venture/layout/plot refs', `UPDATE partner_leads SET ${sets.join(', ')}`);
      }
    }

    console.log('[clear] PostgreSQL venture/layout/plot data wiped successfully.');
  } catch (error) {
    console.error('[clear] Failed:', error.message);
    process.exitCode = 1;
  } finally {
    await client.end();
  }
}

main();
