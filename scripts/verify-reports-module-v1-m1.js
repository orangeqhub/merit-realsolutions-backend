'use strict';

/**
 * Reports Module Milestone 1 — database foundation verification.
 * Prints REPORTS_M1_VERIFY_OK on success.
 */
require('dotenv').config();

const fs = require('fs');
const path = require('path');
const { sequelize, Booking, Payment, Customer } = require('../models');
const { migrateReportsModuleV1 } = require('../bootstrap/schemaPatches');

const NEW_TABLES = [
  'report_definitions',
  'dashboard_summaries',
  'saved_report_filters',
  'report_executions',
  'report_exports',
];

const AUDIT_COLUMNS = [
  'metadata',
  'attributes',
  'createdBy',
  'updatedBy',
  'createdAt',
  'updatedAt',
  'deletedAt',
  'version',
];

const EXPECTED_ENUMS = [
  'enum_reports_report_category',
  'enum_reports_report_type',
  'enum_reports_execution_status',
  'enum_reports_export_status',
  'enum_reports_export_format',
];

const EXPECTED_INDEXES = [
  'report_definitions_report_ref_idx',
  'report_definitions_report_code_idx',
  'report_definitions_category_idx',
  'dashboard_summaries_dashboard_ref_idx',
  'saved_report_filters_filter_ref_idx',
  'saved_report_filters_owner_user_id_idx',
  'report_executions_execution_ref_idx',
  'report_executions_execution_status_idx',
  'report_executions_request_id_idx',
  'report_exports_export_ref_idx',
  'report_exports_export_status_idx',
];

const FORBIDDEN_BUSINESS_TABLES = [
  'report_bookings',
  'report_payments',
  'report_customers',
  'report_plots',
  'report_cache',
  'report_aggregates',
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
  await migrateReportsModuleV1();

  const migrationPath = path.join(
    __dirname,
    '../migrations/20260729120001-reports-module-v1-foundation.js'
  );
  assert(failures, fs.existsSync(migrationPath), 'migration_file_present');

  const tables = await sequelize.getQueryInterface().showAllTables();
  const tableNames = tables.map((t) => (typeof t === 'string' ? t : t.tableName || t.table_name));

  for (const name of NEW_TABLES) {
    assert(failures, tableNames.includes(name), `table_missing:${name}`);
  }

  for (const name of FORBIDDEN_BUSINESS_TABLES) {
    assert(failures, !tableNames.includes(name), `forbidden_table_present:${name}`);
  }

  // Upstream modules unaffected
  assert(
    failures,
    tableNames.includes('Bookings') || tableNames.includes('bookings'),
    'upstream_bookings_present'
  );
  assert(
    failures,
    tableNames.includes('Payments') || tableNames.includes('payments'),
    'upstream_payments_present'
  );
  assert(failures, tableNames.includes('customers'), 'upstream_customers_present');
  assert(failures, Boolean(Booking) && typeof Booking.findOne === 'function', 'upstream_booking_model');
  assert(failures, Boolean(Payment) && typeof Payment.findOne === 'function', 'upstream_payment_model');
  assert(failures, Boolean(Customer) && typeof Customer.findOne === 'function', 'upstream_customer_model');

  // Audit contract
  for (const table of NEW_TABLES) {
    if (!tableNames.includes(table)) continue;
    const cols = await columnSet(table);
    for (const col of AUDIT_COLUMNS) {
      assert(failures, cols.has(col), `audit_missing:${table}.${col}`);
    }
    assert(failures, cols.has('id'), `pk_missing:${table}.id`);
  }

  // Key columns
  const columnChecks = {
    report_definitions: [
      'reportRef', 'reportCode', 'reportName', 'category', 'description', 'reportType',
      'supportedFilters', 'supportedColumns', 'defaultSort', 'cacheTtlSeconds',
      'isExportable', 'isSchedulable', 'isActive',
    ],
    dashboard_summaries: [
      'dashboardRef', 'dashboardName', 'widgetDefinitions', 'layoutConfig',
    ],
    saved_report_filters: [
      'filterRef', 'reportDefinitionId', 'filterName', 'filterConfig', 'isDefault', 'ownerUserId',
    ],
    report_executions: [
      'executionRef', 'reportDefinitionId', 'requestedBy', 'executionStatus',
      'startedAt', 'completedAt', 'durationMs', 'filtersApplied', 'resultSummary', 'requestId',
    ],
    report_exports: [
      'exportRef', 'executionId', 'exportFormat', 'exportStatus', 'fileName', 'requestedBy', 'expiresAt',
    ],
  };

  for (const [table, cols] of Object.entries(columnChecks)) {
    if (!tableNames.includes(table)) continue;
    const set = await columnSet(table);
    for (const col of cols) {
      assert(failures, set.has(col), `col_missing:${table}.${col}`);
    }
  }

  // Enums
  const [enums] = await sequelize.query(`
    SELECT t.typname AS name
    FROM pg_type t
    JOIN pg_namespace n ON n.oid = t.typnamespace
    WHERE n.nspname = 'public'
      AND t.typname = ANY(ARRAY[:enums]::text[])
  `, {
    replacements: { enums: EXPECTED_ENUMS },
  });
  const enumNames = new Set(enums.map((row) => row.name));
  for (const name of EXPECTED_ENUMS) {
    assert(failures, enumNames.has(name), `enum_missing:${name}`);
  }

  // Sample enum labels
  const [categoryLabels] = await sequelize.query(`
    SELECT e.enumlabel
    FROM pg_enum e
    JOIN pg_type t ON e.enumtypid = t.oid
    WHERE t.typname = 'enum_reports_report_category'
  `);
  const cats = new Set(categoryLabels.map((r) => r.enumlabel));
  assert(failures, cats.has('SALES') && cats.has('CUSTOM'), 'enum_category_values');

  const [execLabels] = await sequelize.query(`
    SELECT e.enumlabel
    FROM pg_enum e
    JOIN pg_type t ON e.enumtypid = t.oid
    WHERE t.typname = 'enum_reports_execution_status'
  `);
  const execs = new Set(execLabels.map((r) => r.enumlabel));
  assert(failures, execs.has('QUEUED') && execs.has('SUCCEEDED'), 'enum_execution_values');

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

  // Metadata FKs only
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
    { table: 'saved_report_filters', column: 'reportDefinitionId', target: 'report_definitions' },
    { table: 'report_executions', column: 'reportDefinitionId', target: 'report_definitions' },
    { table: 'report_exports', column: 'executionId', target: 'report_executions' },
  ];

  for (const expect of expectFk) {
    const found = fks.some(
      (row) => row.table_name === expect.table
        && row.column_name === expect.column
        && row.foreign_table_name === expect.target
    );
    assert(failures, found, `fk_missing:${expect.table}.${expect.column}->${expect.target}`);
  }

  const forbiddenTargets = new Set([
    'customers',
    'Bookings',
    'bookings',
    'Payments',
    'payments',
    'plot_inventory_plots',
    'Users',
    'ventures',
    'layouts',
  ]);
  for (const row of fks) {
    assert(
      failures,
      !forbiddenTargets.has(row.foreign_table_name),
      `forbidden_fk:${row.table_name}.${row.column_name}->${row.foreign_table_name}`
    );
  }

  // UUID PK type check on report_definitions
  const [pkType] = await sequelize.query(`
    SELECT data_type
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'report_definitions'
      AND column_name = 'id'
  `);
  assert(
    failures,
    pkType[0] && String(pkType[0].data_type).toLowerCase() === 'uuid',
    `pk_type:${pkType[0]?.data_type}`
  );

  // Idempotent re-run
  await migrateReportsModuleV1();
  assert(failures, true, 'idempotent_rerun');

  if (failures.length) {
    console.error('REPORTS_M1_VERIFY_FAILED', failures);
    process.exitCode = 1;
  } else {
    console.log('REPORTS_M1_VERIFY_OK');
  }

  await sequelize.close();
}

main().catch(async (error) => {
  console.error('REPORTS_M1_VERIFY_ERROR', error);
  process.exitCode = 1;
  try { await sequelize.close(); } catch { /* ignore */ }
});
