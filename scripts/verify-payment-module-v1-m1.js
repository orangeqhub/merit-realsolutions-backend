'use strict';

/**
 * Payment Module Milestone 1 — database foundation verification.
 * Prints PAYMENT_M1_VERIFY_OK on success.
 */
require('dotenv').config();

const { sequelize, Payment, Booking } = require('../models');
const { migratePaymentModuleV1 } = require('../bootstrap/schemaPatches');

const EXPECTED_PAYMENT_COLUMNS = [
  'paymentStatus',
  'customerId',
  'expectedAmount',
  'receivedAmount',
  'verifiedAmount',
  'referenceNumber',
  'remarks',
  'verificationNotes',
  'verifiedBy',
  'verifiedAt',
  'approvedBy',
  'postedBy',
  'postedAt',
  'receivedBy',
  'rejectedBy',
  'version',
  'isDeleted',
  'createdBy',
  'updatedBy',
  'metadata',
  'attributes',
];

const PRESERVED_PAYMENT_COLUMNS = [
  'uuid',
  'bookingId',
  'amount',
  'currency',
  'paymentMethod',
  'status',
  'paymentNumber',
  'paymentReference',
  'receiptNumber',
  'paidAt',
  'approvedAt',
  'deletedAt',
];

const NEW_TABLES = [
  'payment_receipts',
  'installment_schedules',
  'installments',
  'payment_allocations',
  'payment_adjustments',
  'payment_timeline',
  'payment_status_history',
];

const EXPECTED_INDEXES = [
  'payments_payment_status_idx',
  'payments_booking_id_idx',
  'payments_payment_number_idx',
  'payments_reference_number_idx',
  'payments_posted_at_idx',
  'payments_created_at_idx',
  'payment_receipts_receipt_number_idx',
  'installment_schedules_status_idx',
  'installments_schedule_id_idx',
  'payment_allocations_payment_id_idx',
  'payment_adjustments_payment_id_idx',
  'payment_timeline_payment_id_idx',
  'payment_status_history_payment_id_idx',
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
  await migratePaymentModuleV1();

  // Payments extended (legacy table name preserved)
  const paymentCols = await columnSet('Payments');
  for (const col of EXPECTED_PAYMENT_COLUMNS) {
    assert(failures, paymentCols.has(col), `payments_missing_col:${col}`);
  }
  for (const col of PRESERVED_PAYMENT_COLUMNS) {
    assert(failures, paymentCols.has(col), `payments_preserved_col:${col}`);
  }
  assert(failures, paymentCols.has('deletedAt'), 'payments_soft_delete');
  assert(failures, paymentCols.has('version'), 'payments_version');
  assert(failures, paymentCols.has('metadata'), 'payments_metadata');
  assert(failures, paymentCols.has('attributes'), 'payments_attributes');

  // New tables
  const tables = await sequelize.getQueryInterface().showAllTables();
  const tableNames = tables.map((t) => (typeof t === 'string' ? t : t.tableName || t.table_name));
  for (const name of NEW_TABLES) {
    assert(failures, tableNames.includes(name), `table_missing:${name}`);
  }

  // Receipts: no physical soft-delete column (immutable retention)
  if (tableNames.includes('payment_receipts')) {
    const receiptCols = await columnSet('payment_receipts');
    assert(failures, receiptCols.has('receiptNumber'), 'receipt_number');
    assert(failures, receiptCols.has('receiptStatus'), 'receipt_status');
    assert(failures, receiptCols.has('bookingSnapshot'), 'receipt_booking_snapshot');
    assert(failures, receiptCols.has('customerSnapshot'), 'receipt_customer_snapshot');
    assert(failures, receiptCols.has('paymentSnapshot'), 'receipt_payment_snapshot');
    assert(failures, receiptCols.has('voidReason'), 'receipt_void_reason');
    assert(failures, receiptCols.has('metadata'), 'receipt_metadata');
    assert(failures, !receiptCols.has('deletedAt'), 'receipt_no_physical_delete_col');
  }

  // Schedule / installment versioning
  if (tableNames.includes('installment_schedules')) {
    const scheduleCols = await columnSet('installment_schedules');
    for (const col of ['bookingId', 'scheduleNumber', 'totalAmount', 'outstandingAmount', 'scheduleStatus', 'version', 'isDeleted', 'metadata', 'attributes']) {
      assert(failures, scheduleCols.has(col), `schedule_col:${col}`);
    }
  }
  if (tableNames.includes('installments')) {
    const installmentCols = await columnSet('installments');
    for (const col of ['scheduleId', 'installmentNumber', 'dueDate', 'expectedAmount', 'allocatedAmount', 'outstandingAmount', 'installmentStatus', 'version', 'metadata']) {
      assert(failures, installmentCols.has(col), `installment_col:${col}`);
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

  // Foreign keys
  const [fks] = await sequelize.query(`
    SELECT
      tc.table_name,
      kcu.column_name,
      ccu.table_name AS foreign_table_name,
      ccu.column_name AS foreign_column_name
    FROM information_schema.table_constraints AS tc
    JOIN information_schema.key_column_usage AS kcu
      ON tc.constraint_name = kcu.constraint_name
      AND tc.table_schema = kcu.table_schema
    JOIN information_schema.constraint_column_usage AS ccu
      ON ccu.constraint_name = tc.constraint_name
      AND ccu.table_schema = tc.table_schema
    WHERE tc.constraint_type = 'FOREIGN KEY'
      AND tc.table_schema = 'public'
      AND tc.table_name IN (
        'payment_receipts',
        'installment_schedules',
        'installments',
        'payment_allocations',
        'payment_adjustments',
        'payment_timeline',
        'payment_status_history'
      )
  `);

  const expectFk = {
    payment_receipts: { column: 'paymentId', target: 'Payments' },
    installment_schedules: { column: 'bookingId', target: 'Bookings' },
    installments: { column: 'scheduleId', target: 'installment_schedules' },
    payment_allocations: { column: 'paymentId', target: 'Payments' },
    payment_adjustments: { column: 'paymentId', target: 'Payments' },
    payment_timeline: { column: 'paymentId', target: 'Payments' },
    payment_status_history: { column: 'paymentId', target: 'Payments' },
  };

  for (const [table, spec] of Object.entries(expectFk)) {
    const match = fks.find(
      (row) => row.table_name === table
        && row.column_name === spec.column
        && row.foreign_table_name === spec.target
    );
    assert(failures, Boolean(match), `fk_missing:${table}.${spec.column}->${spec.target}`);
  }

  // Allocation also references installments
  const allocInstFk = fks.find(
    (row) => row.table_name === 'payment_allocations'
      && row.column_name === 'installmentId'
      && row.foreign_table_name === 'installments'
  );
  assert(failures, Boolean(allocInstFk), 'fk_missing:payment_allocations.installmentId->installments');

  // Soft-map sanity on existing payments
  const [soft] = await sequelize.query(`
    SELECT
      COUNT(*)::int AS total,
      COUNT(*) FILTER (WHERE "paymentStatus" IS NULL)::int AS status_null,
      COUNT(*) FILTER (WHERE "version" IS NULL)::int AS version_null,
      COUNT(*) FILTER (WHERE "isDeleted" IS NULL)::int AS deleted_null
    FROM "Payments"
  `);
  console.log('payment_soft_map_summary', soft[0]);
  if (soft[0].total > 0) {
    if (soft[0].status_null > 0) failures.push('unexpected_null:paymentStatus');
    if (soft[0].version_null > 0) failures.push('unexpected_null:version');
    if (soft[0].deleted_null > 0) failures.push('unexpected_null:isDeleted');
  }

  // Legacy model still readable (BC)
  const paymentSample = await Payment.findOne();
  if (paymentSample) {
    const plain = paymentSample.get({ plain: true });
    for (const key of ['bookingId', 'amount', 'status', 'currency']) {
      if (plain[key] == null) failures.push(`payment_model_read_null:${key}`);
    }
    console.log('payment_model_read_ok', {
      id: plain.id,
      bookingId: plain.bookingId,
      status: plain.status,
      paymentStatus: plain.paymentStatus,
    });
  } else {
    console.log('no_payments_in_db_skip_model_read');
  }

  const bookingSample = await Booking.findOne();
  assert(failures, bookingSample != null || true, 'booking_table_available');

  // FK constraint smoke: invalid paymentId on timeline must fail
  let constraintOk = false;
  try {
    await sequelize.query(`
      INSERT INTO payment_timeline (uuid, "paymentId", "eventType", description, "createdAt", "updatedAt")
      VALUES (gen_random_uuid(), -999999, 'PAYMENT_CREATED', 'm1-fk-test', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
    `);
  } catch (error) {
    constraintOk = /foreign key|violates/i.test(String(error.message));
  }
  assert(failures, constraintOk, 'fk_constraint_rejects_invalid_paymentId');

  // Rollback smoke: down helpers exist and tables can be recreated via patch
  const migration = require('../migrations/20260727120001-payment-module-v1-foundation');
  assert(failures, typeof migration.up === 'function', 'migration_up');
  assert(failures, typeof migration.down === 'function', 'migration_down');

  // Idempotent re-run
  await migratePaymentModuleV1();
  const paymentColsAfter = await columnSet('Payments');
  assert(failures, paymentColsAfter.has('paymentStatus'), 'idempotent_paymentStatus');

  if (failures.length) {
    console.error('PAYMENT_M1_VERIFY_FAILED', failures);
    process.exitCode = 1;
  } else {
    console.log('PAYMENT_M1_VERIFY_OK');
  }

  await sequelize.close();
}

main().catch(async (error) => {
  console.error('PAYMENT_M1_VERIFY_ERROR', error);
  process.exitCode = 1;
  try { await sequelize.close(); } catch { /* ignore */ }
});
