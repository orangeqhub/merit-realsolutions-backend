'use strict';

/**
 * Booking Module Milestone 1 — database foundation verification.
 * Prints BOOKING_M1_VERIFY_OK on success.
 */
require('dotenv').config();

const { sequelize, Booking, PlotReservation } = require('../models');
const { migrateBookingModuleV1 } = require('../bootstrap/schemaPatches');

const EXPECTED_BOOKING_COLUMNS = [
  'bookingStatus',
  'reservationId',
  'plotId',
  'plotRef',
  'plotNumber',
  'layoutRef',
  'layoutName',
  'ventureRef',
  'ventureName',
  'source',
  'bookedAt',
  'graceEndsAt',
  'cancelledAt',
  'completedAt',
  'transferredAt',
  'transferredBy',
  'registrationId',
  'registrationRef',
  'version',
  'isDeleted',
  'deletedAt',
  'createdBy',
  'updatedBy',
  'metadata',
  'attributes',
];

const PRESERVED_BOOKING_COLUMNS = [
  'uuid',
  'bookingNumber',
  'bookingReference',
  'entityType',
  'entityId',
  'customerName',
  'mobile',
  'status',
  'propertyPrice',
  'totalPaid',
  'remainingBalance',
  'assigneeUserId',
  'customerUserId',
  'expiresAt',
  'reservationExpiresAt',
];

const EXPECTED_RESERVATION_COLUMNS = [
  'graceEndsAt',
  'cancelledAt',
  'expiredAt',
  'updatedBy',
  'version',
  'isDeleted',
  'deletedAt',
  'attributes',
];

const PRESERVED_RESERVATION_COLUMNS = [
  'uuid',
  'reservationNumber',
  'plotId',
  'plotRef',
  'status',
  'expiryDate',
  'bookingId',
  'tokenAmount',
  'source',
];

const EXPECTED_TABLES = [
  'booking_parties',
  'booking_timeline',
  'booking_status_history',
  'booking_documents',
  'booking_notes',
  'booking_payment_projection',
];

const EXPECTED_INDEXES = [
  'bookings_booking_status_idx',
  'bookings_plot_ref_idx',
  'bookings_is_deleted_idx',
  'bookings_assignee_status_idx',
  'booking_parties_booking_id_idx',
  'booking_timeline_booking_id_idx',
  'booking_status_history_booking_id_idx',
  'booking_documents_booking_id_idx',
  'booking_notes_booking_id_idx',
  'booking_payment_projection_booking_id_idx',
  'plot_reservations_is_deleted_idx',
];

const EXPECTED_FK_TABLES = [
  'booking_parties',
  'booking_timeline',
  'booking_status_history',
  'booking_documents',
  'booking_notes',
  'booking_payment_projection',
];

function assert(failures, condition, label) {
  if (!condition) failures.push(label);
}

async function main() {
  const failures = [];
  await sequelize.authenticate();

  await migrateBookingModuleV1();
  await migrateBookingModuleV1();
  console.log('migrateBookingModuleV1 idempotent ok');

  const [bookingCols] = await sequelize.query(`
    SELECT column_name, data_type, udt_name
    FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'Bookings'
  `);
  const bookingByName = Object.fromEntries(bookingCols.map((c) => [c.column_name, c]));

  for (const name of EXPECTED_BOOKING_COLUMNS) {
    if (!bookingByName[name]) failures.push(`missing_booking_column:${name}`);
  }
  for (const name of PRESERVED_BOOKING_COLUMNS) {
    if (!bookingByName[name]) failures.push(`preserved_booking_missing:${name}`);
  }
  if (bookingByName.bookingStatus) {
    const t = bookingByName.bookingStatus.data_type;
    if (t !== 'character varying' && bookingByName.bookingStatus.udt_name !== 'varchar') {
      failures.push(`expected_varchar:bookingStatus:${t}`);
    }
  }
  // Legacy status must remain present (ENUM / user-defined)
  assert(failures, Boolean(bookingByName.status), 'legacy_status_present');

  const [resCols] = await sequelize.query(`
    SELECT column_name
    FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'plot_reservations'
  `);
  const resSet = new Set(resCols.map((c) => c.column_name));
  for (const name of EXPECTED_RESERVATION_COLUMNS) {
    if (!resSet.has(name)) failures.push(`missing_reservation_column:${name}`);
  }
  for (const name of PRESERVED_RESERVATION_COLUMNS) {
    if (!resSet.has(name)) failures.push(`preserved_reservation_missing:${name}`);
  }

  const [tables] = await sequelize.query(`
    SELECT tablename FROM pg_tables
    WHERE schemaname = 'public'
      AND tablename IN (
        'booking_parties',
        'booking_timeline',
        'booking_status_history',
        'booking_documents',
        'booking_notes',
        'booking_payment_projection'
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
        tablename = 'Bookings'
        OR tablename = 'plot_reservations'
        OR tablename IN (
          'booking_parties',
          'booking_timeline',
          'booking_status_history',
          'booking_documents',
          'booking_notes',
          'booking_payment_projection'
        )
      )
  `);
  const indexSet = new Set(indexes.map((i) => i.indexname));
  for (const name of EXPECTED_INDEXES) {
    if (!indexSet.has(name)) failures.push(`missing_index:${name}`);
  }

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
        'booking_parties',
        'booking_timeline',
        'booking_status_history',
        'booking_documents',
        'booking_notes',
        'booking_payment_projection'
      )
  `);
  const fkByTable = {};
  for (const row of fks) {
    fkByTable[row.table_name] = row;
  }
  for (const name of EXPECTED_FK_TABLES) {
    const fk = fkByTable[name];
    if (!fk) {
      failures.push(`missing_fk:${name}`);
      continue;
    }
    if (fk.column_name !== 'bookingId') failures.push(`fk_column:${name}:${fk.column_name}`);
    if (fk.foreign_table_name !== 'Bookings') {
      failures.push(`fk_target:${name}:${fk.foreign_table_name}`);
    }
  }

  // Unique constraint on payment projection bookingId
  const [uniq] = await sequelize.query(`
    SELECT 1
    FROM pg_constraint c
    JOIN pg_class t ON c.conrelid = t.oid
    WHERE t.relname = 'booking_payment_projection'
      AND c.contype = 'u'
    LIMIT 1
  `);
  assert(failures, uniq.length >= 1, 'payment_projection_unique_bookingId');

  const [soft] = await sequelize.query(`
    SELECT
      COUNT(*)::int AS total,
      COUNT(*) FILTER (WHERE "bookingStatus" IS NULL)::int AS status_null,
      COUNT(*) FILTER (WHERE "version" IS NULL)::int AS version_null,
      COUNT(*) FILTER (WHERE "isDeleted" IS NULL)::int AS deleted_null
    FROM "Bookings"
  `);
  console.log('booking_soft_map_summary', soft[0]);
  if (soft[0].status_null > 0) failures.push('unexpected_null:bookingStatus');
  if (soft[0].version_null > 0) failures.push('unexpected_null:version');
  if (soft[0].deleted_null > 0) failures.push('unexpected_null:isDeleted');

  const [projCoverage] = await sequelize.query(`
    SELECT
      (SELECT COUNT(*)::int FROM "Bookings") AS bookings,
      (SELECT COUNT(*)::int FROM booking_payment_projection) AS projections
  `);
  console.log('payment_projection_coverage', projCoverage[0]);
  if (projCoverage[0].bookings > 0 && projCoverage[0].projections < projCoverage[0].bookings) {
    failures.push(
      `projection_under_coverage:${projCoverage[0].projections}/${projCoverage[0].bookings}`
    );
  }

  // Existing Sequelize models still read (BC — no model changes required for new cols)
  const bookingSample = await Booking.findOne();
  if (bookingSample) {
    const plain = bookingSample.get({ plain: true });
    for (const key of ['bookingNumber', 'entityType', 'entityId', 'status', 'customerName']) {
      if (plain[key] == null) failures.push(`booking_model_read_null:${key}`);
    }
    console.log('booking_model_read_ok', {
      id: plain.id,
      bookingNumber: plain.bookingNumber,
      status: plain.status,
      entityType: plain.entityType,
    });
  } else {
    console.log('no_bookings_in_db_skip_model_read');
  }

  const reservationSample = await PlotReservation.findOne();
  if (reservationSample) {
    const plain = reservationSample.get({ plain: true });
    for (const key of ['reservationNumber', 'plotRef', 'status', 'expiryDate']) {
      if (plain[key] == null) failures.push(`reservation_model_read_null:${key}`);
    }
    console.log('reservation_model_read_ok', {
      id: plain.id,
      reservationNumber: plain.reservationNumber,
      status: plain.status,
      plotRef: plain.plotRef,
    });
  } else {
    console.log('no_reservations_in_db_skip_model_read');
  }

  // Constraint smoke: child insert with invalid bookingId must fail
  let constraintOk = false;
  try {
    await sequelize.query(`
      INSERT INTO booking_notes (uuid, "bookingId", body, "createdAt", "updatedAt")
      VALUES (gen_random_uuid(), -999999, 'm1-fk-test', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
    `);
  } catch (error) {
    constraintOk = /foreign key|violates/i.test(String(error.message));
  }
  assert(failures, constraintOk, 'fk_constraint_rejects_invalid_bookingId');

  if (failures.length) {
    console.error('BOOKING_M1_VERIFY_FAILED', failures);
    process.exitCode = 1;
  } else {
    console.log('BOOKING_M1_VERIFY_OK');
  }

  await sequelize.close();
}

main().catch(async (error) => {
  console.error('BOOKING_M1_VERIFY_ERROR', error);
  process.exitCode = 1;
  try { await sequelize.close(); } catch { /* ignore */ }
});
