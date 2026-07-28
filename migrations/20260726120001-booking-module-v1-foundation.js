'use strict';

/**
 * Phase 4 Booking Module — Milestone 1 database foundation.
 *
 * Additive only:
 * - Extends existing "Bookings" table (does not rename/replace)
 * - Extends plot_reservations for Booking Module hold metadata
 * - Creates booking_parties, booking_timeline, booking_status_history,
 *   booking_documents, booking_notes, booking_payment_projection
 *
 * Does NOT implement models, services, or runtime logic.
 * Typed commercial enums are VARCHAR (Hostinger-safe), same as Plot Module V1.
 *
 * Documented VARCHAR sets (application-enforced in later milestones):
 * - bookingStatus: DRAFT|RESERVED|BOOKED|PARTIALLY_PAID|FULLY_PAID|REGISTERED|COMPLETED|CANCELLED|EXPIRED
 *   (+ soft-map aliases from legacy Bookings.status ENUM)
 * - partyRole: PRIMARY_BUYER|JOINT_BUYER|NOMINEE|AGENT|CHANNEL_PARTNER|COMPANY
 * - documentType: AGREEMENT|KYC_COPY|IDENTITY|RECEIPT|REGISTRATION|TOKEN_RECEIPT|OTHER
 */

async function tableExists(queryInterface, tableName) {
  const tables = await queryInterface.showAllTables();
  const names = tables.map((t) => (typeof t === 'string' ? t : t.tableName || t.table_name));
  return names.includes(tableName);
}

async function extendBookings(queryInterface, Sequelize) {
  if (!(await tableExists(queryInterface, 'Bookings'))) {
    console.log('[booking-module migration] Bookings table not found; skipping extendBookings.');
    return;
  }
  const desc = await queryInterface.describeTable('Bookings');
  const add = async (column, definition) => {
    console.log(`[booking-module migration] add(${column}) called.`);
    if (desc[column]) {
      console.log(`[booking-module migration] Bookings.${column} already exists; skipping addColumn.`);
      return;
    }
    console.log(`[booking-module migration] queryInterface.addColumn(Bookings, ${column}) called.`);
    await queryInterface.addColumn('Bookings', column, definition);
    desc[column] = true;
  };

  // Canonical commercial status (legacy `status` ENUM retained for BC)
  await add('bookingStatus', { type: Sequelize.STRING(32), allowNull: true });

  // Origin + inventory snapshots (entityType/entityId retained)
  await add('reservationId', { type: Sequelize.INTEGER, allowNull: true });
  await add('plotId', { type: Sequelize.INTEGER, allowNull: true });
  await add('plotRef', { type: Sequelize.STRING(128), allowNull: true });
  await add('plotNumber', { type: Sequelize.STRING(64), allowNull: true });
  await add('layoutRef', { type: Sequelize.STRING(128), allowNull: true });
  await add('layoutName', { type: Sequelize.STRING(255), allowNull: true });
  await add('ventureRef', { type: Sequelize.STRING(128), allowNull: true });
  await add('ventureName', { type: Sequelize.STRING(255), allowNull: true });

  await add('source', { type: Sequelize.STRING(32), allowNull: true });
  await add('bookedAt', { type: Sequelize.DATE, allowNull: true });
  await add('graceEndsAt', { type: Sequelize.DATE, allowNull: true });
  await add('cancelledAt', { type: Sequelize.DATE, allowNull: true });
  await add('completedAt', { type: Sequelize.DATE, allowNull: true });
  await add('transferredAt', { type: Sequelize.DATE, allowNull: true });
  await add('transferredBy', { type: Sequelize.INTEGER, allowNull: true });

  // Registration hand-off reference (Registration BC owns the case row)
  await add('registrationId', { type: Sequelize.INTEGER, allowNull: true });
  await add('registrationRef', { type: Sequelize.STRING(128), allowNull: true });

  await add('version', {
    type: Sequelize.INTEGER,
    allowNull: false,
    defaultValue: 1,
  });
  await add('isDeleted', {
    type: Sequelize.BOOLEAN,
    allowNull: false,
    defaultValue: false,
  });
  await add('deletedAt', { type: Sequelize.DATE, allowNull: true });
  await add('createdBy', { type: Sequelize.INTEGER, allowNull: true });
  await add('updatedBy', { type: Sequelize.INTEGER, allowNull: true });
  await add('metadata', {
    type: Sequelize.JSONB,
    allowNull: false,
    defaultValue: {},
  });
  await add('attributes', {
    type: Sequelize.JSONB,
    allowNull: false,
    defaultValue: {},
  });
  await add('assigneeUserId', { type: Sequelize.INTEGER, allowNull: true });
  await add('customerUserId', { type: Sequelize.INTEGER, allowNull: true });

  console.log('[booking-module migration] Running CREATE INDEX statements for Bookings.');
  await queryInterface.sequelize.query(`
    CREATE INDEX IF NOT EXISTS bookings_booking_status_idx
      ON "Bookings" ("bookingStatus");
    CREATE INDEX IF NOT EXISTS bookings_reservation_id_idx
      ON "Bookings" ("reservationId");
    CREATE INDEX IF NOT EXISTS bookings_plot_id_idx
      ON "Bookings" ("plotId");
    CREATE INDEX IF NOT EXISTS bookings_plot_ref_idx
      ON "Bookings" ("plotRef");
    CREATE INDEX IF NOT EXISTS bookings_layout_ref_idx
      ON "Bookings" ("layoutRef");
    CREATE INDEX IF NOT EXISTS bookings_venture_ref_idx
      ON "Bookings" ("ventureRef");
    CREATE INDEX IF NOT EXISTS bookings_source_idx
      ON "Bookings" ("source");
    CREATE INDEX IF NOT EXISTS bookings_is_deleted_idx
      ON "Bookings" ("isDeleted");
    CREATE INDEX IF NOT EXISTS bookings_assignee_status_idx
      ON "Bookings" ("assigneeUserId", "bookingStatus");
    CREATE INDEX IF NOT EXISTS bookings_customer_status_idx
      ON "Bookings" ("customerUserId", "bookingStatus");
    CREATE INDEX IF NOT EXISTS bookings_expires_at_idx
      ON "Bookings" ("expiresAt");
    CREATE INDEX IF NOT EXISTS bookings_registration_id_idx
      ON "Bookings" ("registrationId");
  `);
}

async function extendPlotReservations(queryInterface, Sequelize) {
  if (!(await tableExists(queryInterface, 'plot_reservations'))) return;
  const desc = await queryInterface.describeTable('plot_reservations');
  const add = async (column, definition) => {
    if (desc[column]) return;
    await queryInterface.addColumn('plot_reservations', column, definition);
    desc[column] = true;
  };

  await add('graceEndsAt', { type: Sequelize.DATE, allowNull: true });
  await add('reservationStatus', {
    type: Sequelize.STRING(32),
    allowNull: true,
  });
  await add('cancelledAt', { type: Sequelize.DATE, allowNull: true });
  await add('expiredAt', { type: Sequelize.DATE, allowNull: true });
  await add('updatedBy', { type: Sequelize.INTEGER, allowNull: true });
  await add('version', {
    type: Sequelize.INTEGER,
    allowNull: false,
    defaultValue: 1,
  });
  await add('isDeleted', {
    type: Sequelize.BOOLEAN,
    allowNull: false,
    defaultValue: false,
  });
  await add('deletedAt', { type: Sequelize.DATE, allowNull: true });
  await add('attributes', {
    type: Sequelize.JSONB,
    allowNull: false,
    defaultValue: {},
  });

  await queryInterface.sequelize.query(`
    CREATE INDEX IF NOT EXISTS plot_reservations_grace_ends_idx
      ON plot_reservations ("graceEndsAt");
    CREATE INDEX IF NOT EXISTS plot_reservations_is_deleted_idx
      ON plot_reservations ("isDeleted");
    CREATE INDEX IF NOT EXISTS plot_reservations_expiry_status_idx
      ON plot_reservations ("expiryDate", status);
    CREATE INDEX IF NOT EXISTS plot_reservations_engine_status_idx
      ON plot_reservations ("reservationStatus");
  `);
}

async function softMapBookings(queryInterface) {
  if (!(await tableExists(queryInterface, 'Bookings'))) return;

  await queryInterface.sequelize.query(`
    UPDATE "Bookings"
    SET
      "bookingStatus" = COALESCE(
        NULLIF("bookingStatus", ''),
        CASE status::text
          WHEN 'PAYMENT_PENDING' THEN 'BOOKED'
          WHEN 'REGISTRATION_PENDING' THEN 'FULLY_PAID'
          WHEN 'SOLD' THEN 'COMPLETED'
          ELSE status::text
        END
      ),
      "bookedAt" = COALESCE("bookedAt", "createdAt"),
      "version" = COALESCE("version", 1),
      "isDeleted" = COALESCE("isDeleted", false),
      metadata = COALESCE(metadata, '{}'::jsonb),
      attributes = COALESCE(attributes, '{}'::jsonb)
  `);

  // Soft-map plot snapshots for PLOT entity bookings
  if (await tableExists(queryInterface, 'plot_inventory_plots')) {
    await queryInterface.sequelize.query(`
      UPDATE "Bookings" b
      SET
        "plotId" = COALESCE(b."plotId", p.id),
        "plotRef" = COALESCE(NULLIF(b."plotRef", ''), p."plotRef"),
        "plotNumber" = COALESCE(NULLIF(b."plotNumber", ''), p."plotNumber"),
        "layoutRef" = COALESCE(NULLIF(b."layoutRef", ''), p."layoutRef"),
        "layoutName" = COALESCE(NULLIF(b."layoutName", ''), p."layoutName"),
        "ventureRef" = COALESCE(NULLIF(b."ventureRef", ''), p."ventureRef"),
        "ventureName" = COALESCE(NULLIF(b."ventureName", ''), p."ventureName")
      FROM plot_inventory_plots p
      WHERE b."entityType" = 'PLOT'
        AND p.id = b."entityId"
    `);
  }

  // Soft-map reservationId from plot_reservations.bookingId
  if (await tableExists(queryInterface, 'plot_reservations')) {
    await queryInterface.sequelize.query(`
      UPDATE "Bookings" b
      SET "reservationId" = r.id
      FROM plot_reservations r
      WHERE r."bookingId" = b.id
        AND b."reservationId" IS NULL
    `);
  }
}

async function createBookingParties(queryInterface, Sequelize) {
  if (await tableExists(queryInterface, 'booking_parties')) return;

  await queryInterface.createTable('booking_parties', {
    id: {
      type: Sequelize.INTEGER,
      primaryKey: true,
      autoIncrement: true,
      allowNull: false,
    },
    uuid: {
      type: Sequelize.UUID,
      allowNull: false,
      unique: true,
      defaultValue: Sequelize.literal('gen_random_uuid()'),
    },
    bookingId: {
      type: Sequelize.INTEGER,
      allowNull: false,
      references: { model: 'Bookings', key: 'id' },
      onUpdate: 'CASCADE',
      onDelete: 'CASCADE',
    },
    role: {
      type: Sequelize.STRING(32),
      allowNull: false,
      defaultValue: 'PRIMARY_BUYER',
    },
    userId: { type: Sequelize.INTEGER, allowNull: true },
    displayName: { type: Sequelize.STRING(255), allowNull: true },
    mobile: { type: Sequelize.STRING(32), allowNull: true },
    email: { type: Sequelize.STRING(255), allowNull: true },
    companyRef: { type: Sequelize.STRING(128), allowNull: true },
    sharePercent: { type: Sequelize.DECIMAL(7, 4), allowNull: true },
    isPrimary: {
      type: Sequelize.BOOLEAN,
      allowNull: false,
      defaultValue: false,
    },
    startedAt: {
      type: Sequelize.DATE,
      allowNull: false,
      defaultValue: Sequelize.literal('CURRENT_TIMESTAMP'),
    },
    endedAt: { type: Sequelize.DATE, allowNull: true },
    notes: { type: Sequelize.TEXT, allowNull: true },
    createdBy: { type: Sequelize.INTEGER, allowNull: true },
    updatedBy: { type: Sequelize.INTEGER, allowNull: true },
    metadata: {
      type: Sequelize.JSONB,
      allowNull: false,
      defaultValue: {},
    },
    createdAt: {
      allowNull: false,
      type: Sequelize.DATE,
      defaultValue: Sequelize.literal('CURRENT_TIMESTAMP'),
    },
    updatedAt: {
      allowNull: false,
      type: Sequelize.DATE,
      defaultValue: Sequelize.literal('CURRENT_TIMESTAMP'),
    },
    deletedAt: { type: Sequelize.DATE, allowNull: true },
  });

  await queryInterface.sequelize.query(`
    CREATE INDEX IF NOT EXISTS booking_parties_booking_id_idx
      ON booking_parties ("bookingId");
    CREATE INDEX IF NOT EXISTS booking_parties_role_idx
      ON booking_parties (role);
    CREATE INDEX IF NOT EXISTS booking_parties_user_id_idx
      ON booking_parties ("userId");
    CREATE INDEX IF NOT EXISTS booking_parties_primary_idx
      ON booking_parties ("bookingId", "isPrimary");
  `);
}

async function createBookingTimeline(queryInterface, Sequelize) {
  if (await tableExists(queryInterface, 'booking_timeline')) return;

  await queryInterface.createTable('booking_timeline', {
    id: {
      type: Sequelize.INTEGER,
      primaryKey: true,
      autoIncrement: true,
      allowNull: false,
    },
    uuid: {
      type: Sequelize.UUID,
      allowNull: false,
      unique: true,
      defaultValue: Sequelize.literal('gen_random_uuid()'),
    },
    bookingId: {
      type: Sequelize.INTEGER,
      allowNull: false,
      references: { model: 'Bookings', key: 'id' },
      onUpdate: 'CASCADE',
      onDelete: 'CASCADE',
    },
    reservationId: { type: Sequelize.INTEGER, allowNull: true },
    eventType: { type: Sequelize.STRING(64), allowNull: false },
    title: { type: Sequelize.STRING(255), allowNull: false },
    description: { type: Sequelize.TEXT, allowNull: true },
    actorUserId: { type: Sequelize.INTEGER, allowNull: true },
    visibleToCustomer: {
      type: Sequelize.BOOLEAN,
      allowNull: false,
      defaultValue: false,
    },
    createdBy: { type: Sequelize.INTEGER, allowNull: true },
    updatedBy: { type: Sequelize.INTEGER, allowNull: true },
    metadata: {
      type: Sequelize.JSONB,
      allowNull: false,
      defaultValue: {},
    },
    createdAt: {
      allowNull: false,
      type: Sequelize.DATE,
      defaultValue: Sequelize.literal('CURRENT_TIMESTAMP'),
    },
    updatedAt: {
      allowNull: false,
      type: Sequelize.DATE,
      defaultValue: Sequelize.literal('CURRENT_TIMESTAMP'),
    },
    deletedAt: { type: Sequelize.DATE, allowNull: true },
  });

  await queryInterface.sequelize.query(`
    CREATE INDEX IF NOT EXISTS booking_timeline_booking_id_idx
      ON booking_timeline ("bookingId");
    CREATE INDEX IF NOT EXISTS booking_timeline_event_type_idx
      ON booking_timeline ("eventType");
    CREATE INDEX IF NOT EXISTS booking_timeline_created_idx
      ON booking_timeline ("createdAt");
    CREATE INDEX IF NOT EXISTS booking_timeline_reservation_id_idx
      ON booking_timeline ("reservationId");
  `);
}

async function createBookingStatusHistory(queryInterface, Sequelize) {
  if (await tableExists(queryInterface, 'booking_status_history')) return;

  await queryInterface.createTable('booking_status_history', {
    id: {
      type: Sequelize.INTEGER,
      primaryKey: true,
      autoIncrement: true,
      allowNull: false,
    },
    uuid: {
      type: Sequelize.UUID,
      allowNull: false,
      unique: true,
      defaultValue: Sequelize.literal('gen_random_uuid()'),
    },
    bookingId: {
      type: Sequelize.INTEGER,
      allowNull: false,
      references: { model: 'Bookings', key: 'id' },
      onUpdate: 'CASCADE',
      onDelete: 'CASCADE',
    },
    fromStatus: { type: Sequelize.STRING(32), allowNull: true },
    toStatus: { type: Sequelize.STRING(32), allowNull: false },
    fromLegacyStatus: { type: Sequelize.STRING(64), allowNull: true },
    toLegacyStatus: { type: Sequelize.STRING(64), allowNull: true },
    transitionType: {
      type: Sequelize.STRING(32),
      allowNull: false,
      defaultValue: 'BOOKING',
    },
    reason: { type: Sequelize.TEXT, allowNull: true },
    actorUserId: { type: Sequelize.INTEGER, allowNull: true },
    reservationId: { type: Sequelize.INTEGER, allowNull: true },
    createdBy: { type: Sequelize.INTEGER, allowNull: true },
    updatedBy: { type: Sequelize.INTEGER, allowNull: true },
    metadata: {
      type: Sequelize.JSONB,
      allowNull: false,
      defaultValue: {},
    },
    createdAt: {
      allowNull: false,
      type: Sequelize.DATE,
      defaultValue: Sequelize.literal('CURRENT_TIMESTAMP'),
    },
    updatedAt: {
      allowNull: false,
      type: Sequelize.DATE,
      defaultValue: Sequelize.literal('CURRENT_TIMESTAMP'),
    },
    deletedAt: { type: Sequelize.DATE, allowNull: true },
  });

  await queryInterface.sequelize.query(`
    CREATE INDEX IF NOT EXISTS booking_status_history_booking_id_idx
      ON booking_status_history ("bookingId");
    CREATE INDEX IF NOT EXISTS booking_status_history_to_status_idx
      ON booking_status_history ("toStatus");
    CREATE INDEX IF NOT EXISTS booking_status_history_created_idx
      ON booking_status_history ("createdAt");
  `);
}

async function createBookingDocuments(queryInterface, Sequelize) {
  if (await tableExists(queryInterface, 'booking_documents')) return;

  await queryInterface.createTable('booking_documents', {
    id: {
      type: Sequelize.INTEGER,
      primaryKey: true,
      autoIncrement: true,
      allowNull: false,
    },
    uuid: {
      type: Sequelize.UUID,
      allowNull: false,
      unique: true,
      defaultValue: Sequelize.literal('gen_random_uuid()'),
    },
    bookingId: {
      type: Sequelize.INTEGER,
      allowNull: false,
      references: { model: 'Bookings', key: 'id' },
      onUpdate: 'CASCADE',
      onDelete: 'CASCADE',
    },
    documentType: { type: Sequelize.STRING(64), allowNull: false },
    title: { type: Sequelize.STRING(255), allowNull: false },
    fileUrl: { type: Sequelize.STRING(1024), allowNull: false },
    mimeType: { type: Sequelize.STRING(128), allowNull: true },
    fileSizeBytes: { type: Sequelize.INTEGER, allowNull: true },
    version: {
      type: Sequelize.INTEGER,
      allowNull: false,
      defaultValue: 1,
    },
    isPrimary: {
      type: Sequelize.BOOLEAN,
      allowNull: false,
      defaultValue: false,
    },
    visibleToCustomer: {
      type: Sequelize.BOOLEAN,
      allowNull: false,
      defaultValue: false,
    },
    sourcePaymentId: { type: Sequelize.INTEGER, allowNull: true },
    uploadedBy: { type: Sequelize.INTEGER, allowNull: true },
    approvedBy: { type: Sequelize.INTEGER, allowNull: true },
    approvedAt: { type: Sequelize.DATE, allowNull: true },
    createdBy: { type: Sequelize.INTEGER, allowNull: true },
    updatedBy: { type: Sequelize.INTEGER, allowNull: true },
    metadata: {
      type: Sequelize.JSONB,
      allowNull: false,
      defaultValue: {},
    },
    createdAt: {
      allowNull: false,
      type: Sequelize.DATE,
      defaultValue: Sequelize.literal('CURRENT_TIMESTAMP'),
    },
    updatedAt: {
      allowNull: false,
      type: Sequelize.DATE,
      defaultValue: Sequelize.literal('CURRENT_TIMESTAMP'),
    },
    deletedAt: { type: Sequelize.DATE, allowNull: true },
  });

  await queryInterface.sequelize.query(`
    CREATE INDEX IF NOT EXISTS booking_documents_booking_id_idx
      ON booking_documents ("bookingId");
    CREATE INDEX IF NOT EXISTS booking_documents_type_idx
      ON booking_documents ("documentType");
    CREATE INDEX IF NOT EXISTS booking_documents_primary_idx
      ON booking_documents ("bookingId", "isPrimary");
  `);
}

async function createBookingNotes(queryInterface, Sequelize) {
  if (await tableExists(queryInterface, 'booking_notes')) return;

  await queryInterface.createTable('booking_notes', {
    id: {
      type: Sequelize.INTEGER,
      primaryKey: true,
      autoIncrement: true,
      allowNull: false,
    },
    uuid: {
      type: Sequelize.UUID,
      allowNull: false,
      unique: true,
      defaultValue: Sequelize.literal('gen_random_uuid()'),
    },
    bookingId: {
      type: Sequelize.INTEGER,
      allowNull: false,
      references: { model: 'Bookings', key: 'id' },
      onUpdate: 'CASCADE',
      onDelete: 'CASCADE',
    },
    noteType: {
      type: Sequelize.STRING(32),
      allowNull: false,
      defaultValue: 'INTERNAL',
    },
    title: { type: Sequelize.STRING(255), allowNull: true },
    body: { type: Sequelize.TEXT, allowNull: false },
    isPinned: {
      type: Sequelize.BOOLEAN,
      allowNull: false,
      defaultValue: false,
    },
    visibleToCustomer: {
      type: Sequelize.BOOLEAN,
      allowNull: false,
      defaultValue: false,
    },
    createdBy: { type: Sequelize.INTEGER, allowNull: true },
    updatedBy: { type: Sequelize.INTEGER, allowNull: true },
    metadata: {
      type: Sequelize.JSONB,
      allowNull: false,
      defaultValue: {},
    },
    createdAt: {
      allowNull: false,
      type: Sequelize.DATE,
      defaultValue: Sequelize.literal('CURRENT_TIMESTAMP'),
    },
    updatedAt: {
      allowNull: false,
      type: Sequelize.DATE,
      defaultValue: Sequelize.literal('CURRENT_TIMESTAMP'),
    },
    deletedAt: { type: Sequelize.DATE, allowNull: true },
  });

  await queryInterface.sequelize.query(`
    CREATE INDEX IF NOT EXISTS booking_notes_booking_id_idx
      ON booking_notes ("bookingId");
    CREATE INDEX IF NOT EXISTS booking_notes_type_idx
      ON booking_notes ("noteType");
    CREATE INDEX IF NOT EXISTS booking_notes_pinned_idx
      ON booking_notes ("bookingId", "isPinned");
  `);
}

async function createBookingPaymentProjection(queryInterface, Sequelize) {
  if (await tableExists(queryInterface, 'booking_payment_projection')) return;

  await queryInterface.createTable('booking_payment_projection', {
    id: {
      type: Sequelize.INTEGER,
      primaryKey: true,
      autoIncrement: true,
      allowNull: false,
    },
    uuid: {
      type: Sequelize.UUID,
      allowNull: false,
      unique: true,
      defaultValue: Sequelize.literal('gen_random_uuid()'),
    },
    bookingId: {
      type: Sequelize.INTEGER,
      allowNull: false,
      unique: true,
      references: { model: 'Bookings', key: 'id' },
      onUpdate: 'CASCADE',
      onDelete: 'CASCADE',
    },
    currency: {
      type: Sequelize.STRING(8),
      allowNull: false,
      defaultValue: 'INR',
    },
    agreedSaleValue: {
      type: Sequelize.DECIMAL(15, 2),
      allowNull: false,
      defaultValue: 0,
    },
    expectedTotal: {
      type: Sequelize.DECIMAL(15, 2),
      allowNull: false,
      defaultValue: 0,
    },
    totalPaidProjected: {
      type: Sequelize.DECIMAL(15, 2),
      allowNull: false,
      defaultValue: 0,
    },
    remainingBalance: {
      type: Sequelize.DECIMAL(15, 2),
      allowNull: false,
      defaultValue: 0,
    },
    progressPercent: {
      type: Sequelize.DECIMAL(7, 4),
      allowNull: false,
      defaultValue: 0,
    },
    lastPaymentAt: { type: Sequelize.DATE, allowNull: true },
    lastProjectedAt: {
      type: Sequelize.DATE,
      allowNull: false,
      defaultValue: Sequelize.literal('CURRENT_TIMESTAMP'),
    },
    projectionSource: {
      type: Sequelize.STRING(32),
      allowNull: false,
      defaultValue: 'BOOKING_SNAPSHOT',
    },
    createdBy: { type: Sequelize.INTEGER, allowNull: true },
    updatedBy: { type: Sequelize.INTEGER, allowNull: true },
    metadata: {
      type: Sequelize.JSONB,
      allowNull: false,
      defaultValue: {},
    },
    createdAt: {
      allowNull: false,
      type: Sequelize.DATE,
      defaultValue: Sequelize.literal('CURRENT_TIMESTAMP'),
    },
    updatedAt: {
      allowNull: false,
      type: Sequelize.DATE,
      defaultValue: Sequelize.literal('CURRENT_TIMESTAMP'),
    },
    deletedAt: { type: Sequelize.DATE, allowNull: true },
  });

  await queryInterface.sequelize.query(`
    CREATE INDEX IF NOT EXISTS booking_payment_projection_booking_id_idx
      ON booking_payment_projection ("bookingId");
    CREATE INDEX IF NOT EXISTS booking_payment_projection_progress_idx
      ON booking_payment_projection ("progressPercent");
  `);
}

async function softMapPaymentProjections(queryInterface) {
  if (!(await tableExists(queryInterface, 'Bookings'))) return;
  if (!(await tableExists(queryInterface, 'booking_payment_projection'))) return;

  await queryInterface.sequelize.query(`
    INSERT INTO booking_payment_projection (
      uuid,
      "bookingId",
      currency,
      "agreedSaleValue",
      "expectedTotal",
      "totalPaidProjected",
      "remainingBalance",
      "progressPercent",
      "lastPaymentAt",
      "lastProjectedAt",
      "projectionSource",
      metadata,
      "createdAt",
      "updatedAt"
    )
    SELECT
      gen_random_uuid(),
      b.id,
      'INR',
      COALESCE(b."propertyPrice", b."totalAmount", 0),
      COALESCE(b."totalAmount", b."propertyPrice", 0),
      COALESCE(b."totalPaid", 0),
      COALESCE(b."remainingBalance", 0),
      CASE
        WHEN COALESCE(b."propertyPrice", b."totalAmount", 0) <= 0 THEN 0
        ELSE LEAST(
          100,
          ROUND(
            (COALESCE(b."totalPaid", 0) / NULLIF(COALESCE(b."propertyPrice", b."totalAmount"), 0)) * 100,
            4
          )
        )
      END,
      b."paidAt",
      CURRENT_TIMESTAMP,
      'LEGACY_SOFT_MAP',
      jsonb_build_object('source', 'booking-module-v1-m1'),
      CURRENT_TIMESTAMP,
      CURRENT_TIMESTAMP
    FROM "Bookings" b
    WHERE NOT EXISTS (
      SELECT 1 FROM booking_payment_projection p WHERE p."bookingId" = b.id
    )
  `);
}

async function softMapPrimaryParties(queryInterface) {
  if (!(await tableExists(queryInterface, 'Bookings'))) return;
  if (!(await tableExists(queryInterface, 'booking_parties'))) return;

  await queryInterface.sequelize.query(`
    INSERT INTO booking_parties (
      uuid,
      "bookingId",
      role,
      "userId",
      "displayName",
      mobile,
      email,
      "isPrimary",
      "startedAt",
      metadata,
      "createdAt",
      "updatedAt"
    )
    SELECT
      gen_random_uuid(),
      b.id,
      'PRIMARY_BUYER',
      b."customerUserId",
      b."customerName",
      b.mobile,
      b.email,
      true,
      COALESCE(b."bookedAt", b."createdAt", CURRENT_TIMESTAMP),
      jsonb_build_object('source', 'booking-module-v1-m1'),
      CURRENT_TIMESTAMP,
      CURRENT_TIMESTAMP
    FROM "Bookings" b
    WHERE NOT EXISTS (
      SELECT 1
      FROM booking_parties p
      WHERE p."bookingId" = b.id
        AND p.role = 'PRIMARY_BUYER'
        AND p."deletedAt" IS NULL
    )
  `);
}

module.exports = {
  async up(queryInterface, Sequelize) {
    await extendBookings(queryInterface, Sequelize);
    await extendPlotReservations(queryInterface, Sequelize);
    await softMapBookings(queryInterface);
    await createBookingParties(queryInterface, Sequelize);
    await createBookingTimeline(queryInterface, Sequelize);
    await createBookingStatusHistory(queryInterface, Sequelize);
    await createBookingDocuments(queryInterface, Sequelize);
    await createBookingNotes(queryInterface, Sequelize);
    await createBookingPaymentProjection(queryInterface, Sequelize);
    await softMapPaymentProjections(queryInterface);
    await softMapPrimaryParties(queryInterface);
  },

  async down(queryInterface) {
    // Additive foundation — down drops only new tables; does not strip Bookings columns
    // to avoid accidental data loss on shared BC table.
    await queryInterface.dropTable('booking_payment_projection').catch(() => undefined);
    await queryInterface.dropTable('booking_notes').catch(() => undefined);
    await queryInterface.dropTable('booking_documents').catch(() => undefined);
    await queryInterface.dropTable('booking_status_history').catch(() => undefined);
    await queryInterface.dropTable('booking_timeline').catch(() => undefined);
    await queryInterface.dropTable('booking_parties').catch(() => undefined);
  },
};
