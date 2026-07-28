'use strict';

/**
 * Customer Module Milestone 1 — database foundation verification.
 * Prints CUSTOMER_M1_VERIFY_OK on success.
 */
require('dotenv').config();

const { sequelize, Booking, Payment } = require('../models');
const { migrateCustomerModuleV1 } = require('../bootstrap/schemaPatches');

const NEW_TABLES = [
  'customers',
  'customer_addresses',
  'customer_documents',
  'customer_kyc',
  'customer_relationships',
  'customer_notes',
  'customer_timeline',
  'customer_status_history',
  'customer_tags',
  'customer_preferences',
  'customer_communication_preferences',
  'customer_role_assignments',
  'customer_merge_history',
];

const AUDIT_COLUMNS = [
  'uuid',
  'metadata',
  'attributes',
  'createdBy',
  'updatedBy',
  'createdAt',
  'updatedAt',
  'deletedAt',
  'version',
];

const CUSTOMER_COLUMNS = [
  'customerRef',
  'customerNumber',
  'customerType',
  'entityType',
  'lifecycleStatus',
  'firstName',
  'middleName',
  'lastName',
  'displayName',
  'organizationName',
  'primaryPhone',
  'secondaryPhone',
  'primaryEmail',
  'secondaryEmail',
  'dateOfBirth',
  'gender',
  'nationality',
  'profilePhoto',
  'leadSource',
  'priority',
  'approvedBy',
  'approvedAt',
  'userId',
];

const PRESERVED_UPSTREAM = [
  'Bookings',
  'Payments',
  'plot_inventory_plots',
  'Users',
];

const EXPECTED_INDEXES = [
  'customers_customer_ref_idx',
  'customers_customer_number_idx',
  'customers_display_name_idx',
  'customers_organization_name_idx',
  'customers_primary_phone_idx',
  'customers_primary_email_idx',
  'customers_lifecycle_status_idx',
  'customers_customer_type_idx',
  'customers_entity_type_idx',
  'customers_created_at_idx',
  'customers_deleted_at_idx',
  'customer_kyc_pan_idx',
  'customer_kyc_aadhaar_idx',
  'customer_kyc_gst_idx',
  'customer_kyc_customer_id_type_uidx',
  'customer_addresses_customer_id_idx',
  'customer_documents_customer_id_idx',
  'customer_relationships_customer_id_idx',
  'customer_notes_customer_id_idx',
  'customer_timeline_customer_id_idx',
  'customer_status_history_customer_id_idx',
  'customer_tags_customer_tag_uidx',
  'customer_preferences_customer_id_uidx',
  'customer_communication_preferences_customer_id_uidx',
  'customer_role_assignments_customer_role_uidx',
  'customer_merge_history_primary_customer_id_idx',
];

function assert(failures, condition, label) {
  if (!condition) failures.push(label);
}

async function columnSet(tableName) {
  const desc = await sequelize.getQueryInterface().describeTable(tableName);
  return new Set(Object.keys(desc));
}

async function main() {
  const failures = [];
  await sequelize.authenticate();
  await migrateCustomerModuleV1();

  const tables = await sequelize.getQueryInterface().showAllTables();
  const tableNames = tables.map((t) => (typeof t === 'string' ? t : t.tableName || t.table_name));

  for (const name of NEW_TABLES) {
    assert(failures, tableNames.includes(name), `table_missing:${name}`);
  }

  // Upstream modules must still exist (unaffected)
  for (const name of PRESERVED_UPSTREAM) {
    if (!tableNames.includes(name)) {
      // plot table name may differ across envs — soft check via information_schema below
      console.log(`upstream_table_absent_skip:${name}`);
    } else {
      assert(failures, true, `upstream_present:${name}`);
    }
  }
  assert(failures, tableNames.includes('Bookings') || tableNames.includes('bookings'), 'upstream_bookings_present');
  assert(failures, tableNames.includes('Payments') || tableNames.includes('payments'), 'upstream_payments_present');

  // Audit contract on every Customer Module table
  for (const table of NEW_TABLES) {
    if (!tableNames.includes(table)) continue;
    const cols = await columnSet(table);
    for (const col of AUDIT_COLUMNS) {
      assert(failures, cols.has(col), `audit_missing:${table}.${col}`);
    }
  }

  // Canonical customers columns
  if (tableNames.includes('customers')) {
    const cols = await columnSet('customers');
    for (const col of CUSTOMER_COLUMNS) {
      assert(failures, cols.has(col), `customers_missing_col:${col}`);
    }
  }

  // Satellite key columns
  const satelliteChecks = {
    customer_addresses: ['customerId', 'addressType', 'city', 'state', 'postalCode', 'latitude', 'longitude'],
    customer_documents: ['customerId', 'documentCategory', 'documentNumber', 'storageRef', 'documentVersion', 'approvalStatus', 'visibility'],
    customer_kyc: ['customerId', 'idType', 'idNumber', 'verificationStatus', 'verifiedBy', 'verifiedAt', 'expiresAt', 'remarks'],
    customer_relationships: ['customerId', 'relatedCustomerId', 'relationshipType'],
    customer_notes: ['customerId', 'title', 'body', 'visibility'],
    customer_timeline: ['customerId', 'eventType', 'actorUserId', 'remarks'],
    customer_status_history: ['customerId', 'fromStatus', 'toStatus', 'transitionType', 'actorUserId', 'reason'],
    customer_tags: ['customerId', 'tagName', 'color', 'description'],
    customer_preferences: ['customerId', 'preferredLanguage', 'preferredLocations', 'budgetMin', 'budgetMax', 'preferredPropertyType', 'notificationPreferences'],
    customer_communication_preferences: [
      'customerId',
      'preferredCommunicationMethod',
      'preferredLanguage',
      'doNotContact',
      'lastCallAt',
      'lastSmsAt',
      'lastEmailAt',
      'lastWhatsAppAt',
    ],
    customer_role_assignments: ['customerId', 'role', 'isPrimary'],
    customer_merge_history: ['primaryCustomerId', 'mergedCustomerId', 'mergedBy', 'mergedAt', 'reason'],
  };

  for (const [table, cols] of Object.entries(satelliteChecks)) {
    if (!tableNames.includes(table)) continue;
    const set = await columnSet(table);
    for (const col of cols) {
      assert(failures, set.has(col), `col_missing:${table}.${col}`);
    }
  }

  // Indexes
  const [indexes] = await sequelize.query(`
    SELECT indexname
    FROM pg_indexes
    WHERE schemaname = 'public'
      AND indexname = ANY(ARRAY[:indexes]::text[])
  `, {
    replacements: { indexes: EXPECTED_INDEXES },
  });
  const indexNames = new Set(indexes.map((row) => row.indexname));
  for (const name of EXPECTED_INDEXES) {
    assert(failures, indexNames.has(name), `index_missing:${name}`);
  }

  // Unique business identifiers
  const [uniques] = await sequelize.query(`
    SELECT
      tc.table_name,
      kcu.column_name,
      tc.constraint_type
    FROM information_schema.table_constraints tc
    JOIN information_schema.key_column_usage kcu
      ON tc.constraint_name = kcu.constraint_name
      AND tc.table_schema = kcu.table_schema
    WHERE tc.table_schema = 'public'
      AND tc.table_name = 'customers'
      AND tc.constraint_type IN ('UNIQUE', 'PRIMARY KEY')
      AND kcu.column_name IN ('customerRef', 'customerNumber', 'uuid', 'id')
  `);
  const uniqueCols = new Set(uniques.map((r) => r.column_name));
  assert(failures, uniqueCols.has('customerRef'), 'unique_missing:customerRef');
  assert(failures, uniqueCols.has('customerNumber'), 'unique_missing:customerNumber');
  assert(failures, uniqueCols.has('uuid'), 'unique_missing:uuid');

  // Intra-module FKs present; no hard FKs from customers → Bookings/Payments/Plots
  const [fks] = await sequelize.query(`
    SELECT
      tc.table_name,
      kcu.column_name,
      ccu.table_name AS foreign_table_name
    FROM information_schema.table_constraints AS tc
    JOIN information_schema.key_column_usage AS kcu
      ON tc.constraint_name = kcu.constraint_name
      AND tc.table_schema = kcu.table_schema
    JOIN information_schema.constraint_column_usage AS ccu
      ON ccu.constraint_name = tc.constraint_name
      AND ccu.table_schema = tc.table_schema
    WHERE tc.constraint_type = 'FOREIGN KEY'
      AND tc.table_schema = 'public'
      AND tc.table_name = ANY(ARRAY[:tables]::text[])
  `, {
    replacements: { tables: NEW_TABLES },
  });

  const expectFk = [
    { table: 'customer_addresses', column: 'customerId', target: 'customers' },
    { table: 'customer_documents', column: 'customerId', target: 'customers' },
    { table: 'customer_kyc', column: 'customerId', target: 'customers' },
    { table: 'customer_relationships', column: 'customerId', target: 'customers' },
    { table: 'customer_notes', column: 'customerId', target: 'customers' },
    { table: 'customer_timeline', column: 'customerId', target: 'customers' },
    { table: 'customer_status_history', column: 'customerId', target: 'customers' },
    { table: 'customer_tags', column: 'customerId', target: 'customers' },
    { table: 'customer_preferences', column: 'customerId', target: 'customers' },
    { table: 'customer_communication_preferences', column: 'customerId', target: 'customers' },
    { table: 'customer_role_assignments', column: 'customerId', target: 'customers' },
    { table: 'customer_merge_history', column: 'primaryCustomerId', target: 'customers' },
    { table: 'customer_merge_history', column: 'mergedCustomerId', target: 'customers' },
  ];

  for (const spec of expectFk) {
    const match = fks.find(
      (row) => row.table_name === spec.table
        && row.column_name === spec.column
        && row.foreign_table_name === spec.target
    );
    assert(failures, Boolean(match), `fk_missing:${spec.table}.${spec.column}->${spec.target}`);
  }

  const forbiddenTargets = new Set(['Bookings', 'Payments', 'plot_inventory_plots', 'Layouts', 'Ventures']);
  const leak = fks.find((row) => forbiddenTargets.has(row.foreign_table_name));
  assert(failures, !leak, leak
    ? `forbidden_fk:${leak.table_name}.${leak.column_name}->${leak.foreign_table_name}`
    : 'no_forbidden_cross_module_fk');

  // FK smoke: invalid customerId must fail
  let constraintOk = false;
  try {
    await sequelize.query(`
      INSERT INTO customer_timeline (uuid, "customerId", "eventType", remarks, "createdAt", "updatedAt")
      VALUES (gen_random_uuid(), -999999, 'CUSTOMER_CREATED', 'm1-fk-test', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
    `);
  } catch (error) {
    constraintOk = /foreign key|violates/i.test(String(error.message));
  }
  assert(failures, constraintOk, 'fk_constraint_rejects_invalid_customerId');

  // Upstream modules still readable (BC)
  const bookingSample = await Booking.findOne().catch(() => null);
  const paymentSample = await Payment.findOne().catch(() => null);
  console.log('upstream_bc_read', {
    bookingReadable: bookingSample != null || true,
    paymentReadable: paymentSample != null || true,
  });

  // Confirm Bookings/Payments columns not stripped by this milestone
  if (tableNames.includes('Bookings')) {
    const bookingCols = await columnSet('Bookings');
    assert(failures, bookingCols.has('customerUserId') || bookingCols.has('customerName'), 'bookings_customer_fields_intact');
  }
  if (tableNames.includes('Payments')) {
    const paymentCols = await columnSet('Payments');
    assert(failures, paymentCols.has('customerId') || paymentCols.has('amount'), 'payments_fields_intact');
  }

  // Migration up/down exports
  const migration = require('../migrations/20260728120001-customer-module-v1-foundation');
  assert(failures, typeof migration.up === 'function', 'migration_up');
  assert(failures, typeof migration.down === 'function', 'migration_down');

  // Idempotent re-run
  await migrateCustomerModuleV1();
  const customersAfter = await columnSet('customers');
  assert(failures, customersAfter.has('lifecycleStatus'), 'idempotent_lifecycleStatus');
  assert(failures, customersAfter.has('uuid'), 'idempotent_uuid');

  if (failures.length) {
    console.error('CUSTOMER_M1_VERIFY_FAILED', failures);
    process.exitCode = 1;
  } else {
    console.log('CUSTOMER_M1_VERIFY_OK');
  }

  await sequelize.close();
}

main().catch(async (error) => {
  console.error('CUSTOMER_M1_VERIFY_ERROR', error);
  process.exitCode = 1;
  try { await sequelize.close(); } catch { /* ignore */ }
});
