'use strict';

/**
 * Phase 5 Payment Module — Milestone 1 database foundation.
 *
 * Additive only:
 * - Extends existing "Payments" table (does not rename/replace/drop legacy columns)
 * - Creates payment_receipts, installment_schedules, installments,
 *   payment_allocations, payment_adjustments, payment_timeline,
 *   payment_status_history
 *
 * Does NOT implement models, services, engines, or runtime logic.
 * Canonical paymentStatus values are VARCHAR (application-enforced later):
 *   CREATED|PENDING_VERIFICATION|VERIFIED|APPROVED|POSTED|REJECTED|VOID|REVERSED
 *
 * Legacy Payments.status ENUM retained for BC (dual-write in later milestones).
 */

async function tableExists(queryInterface, tableName) {
  const tables = await queryInterface.showAllTables();
  const names = tables.map((t) => (typeof t === 'string' ? t : t.tableName || t.table_name));
  return names.includes(tableName);
}

async function extendPayments(queryInterface, Sequelize) {
  if (!(await tableExists(queryInterface, 'Payments'))) return;
  const desc = await queryInterface.describeTable('Payments');
  const add = async (column, definition) => {
    if (desc[column]) return;
    await queryInterface.addColumn('Payments', column, definition);
    desc[column] = true;
  };

  // Canonical payment lifecycle status (legacy `status` ENUM retained)
  await add('paymentStatus', { type: Sequelize.STRING(32), allowNull: true });

  await add('customerId', { type: Sequelize.INTEGER, allowNull: true });
  await add('paymentNumber', {
    type: Sequelize.STRING(64),
    allowNull: true,
  });

  await add('expectedAmount', { type: Sequelize.DECIMAL(15, 2), allowNull: true });
  await add('receivedAmount', { type: Sequelize.DECIMAL(15, 2), allowNull: true });
  await add('verifiedAmount', { type: Sequelize.DECIMAL(15, 2), allowNull: true });

  await add('referenceNumber', { type: Sequelize.STRING(128), allowNull: true });
  await add('remarks', { type: Sequelize.TEXT, allowNull: true });
  await add('verificationNotes', { type: Sequelize.TEXT, allowNull: true });

  await add('verifiedBy', { type: Sequelize.INTEGER, allowNull: true });
  await add('verifiedAt', { type: Sequelize.DATE, allowNull: true });
  await add('approvedBy', { type: Sequelize.INTEGER, allowNull: true });
  // approvedAt already exists on many deployments
  await add('approvedAt', { type: Sequelize.DATE, allowNull: true });
  await add('postedBy', { type: Sequelize.INTEGER, allowNull: true });
  await add('postedAt', { type: Sequelize.DATE, allowNull: true });
  await add('receivedBy', { type: Sequelize.INTEGER, allowNull: true });
  await add('rejectedBy', { type: Sequelize.INTEGER, allowNull: true });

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
  // deletedAt may already exist (paranoid)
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

  await queryInterface.sequelize.query(`
    CREATE INDEX IF NOT EXISTS payments_payment_status_idx
      ON "Payments" ("paymentStatus");
    CREATE INDEX IF NOT EXISTS payments_booking_id_idx
      ON "Payments" ("bookingId");
    CREATE INDEX IF NOT EXISTS payments_customer_id_idx
      ON "Payments" ("customerId");
    CREATE INDEX IF NOT EXISTS payments_payment_number_idx
      ON "Payments" ("paymentNumber");
    CREATE INDEX IF NOT EXISTS payments_reference_number_idx
      ON "Payments" ("referenceNumber");
    CREATE INDEX IF NOT EXISTS payments_approved_at_idx
      ON "Payments" ("approvedAt");
    CREATE INDEX IF NOT EXISTS payments_posted_at_idx
      ON "Payments" ("postedAt");
    CREATE INDEX IF NOT EXISTS payments_is_deleted_idx
      ON "Payments" ("isDeleted");
    CREATE INDEX IF NOT EXISTS payments_created_at_idx
      ON "Payments" ("createdAt");
  `);
}

async function softMapPayments(queryInterface) {
  if (!(await tableExists(queryInterface, 'Payments'))) return;

  await queryInterface.sequelize.query(`
    UPDATE "Payments"
    SET
      "paymentStatus" = COALESCE(
        NULLIF("paymentStatus", ''),
        CASE status::text
          WHEN 'INITIATED' THEN 'CREATED'
          WHEN 'PENDING_APPROVAL' THEN 'PENDING_VERIFICATION'
          WHEN 'APPROVED' THEN 'APPROVED'
          WHEN 'SUCCESS' THEN 'POSTED'
          WHEN 'REJECTED' THEN 'REJECTED'
          WHEN 'FAILED' THEN 'VOID'
          ELSE 'CREATED'
        END
      ),
      "expectedAmount" = COALESCE("expectedAmount", amount),
      "receivedAmount" = COALESCE("receivedAmount", amount),
      "verifiedAmount" = COALESCE(
        "verifiedAmount",
        CASE
          WHEN status::text IN ('APPROVED', 'SUCCESS') THEN amount
          ELSE NULL
        END
      ),
      "referenceNumber" = COALESCE(
        NULLIF("referenceNumber", ''),
        NULLIF("paymentReference", ''),
        NULLIF("transactionReference", ''),
        NULLIF("transactionId", '')
      ),
      remarks = COALESCE(remarks, "adminRemarks"),
      "approvedBy" = COALESCE("approvedBy", "approvedByUserId"),
      "rejectedBy" = COALESCE("rejectedBy", "rejectedByUserId"),
      "receivedBy" = COALESCE("receivedBy", "submittedByUserId"),
      "postedAt" = COALESCE(
        "postedAt",
        CASE WHEN status::text = 'SUCCESS' THEN COALESCE("paidAt", "approvedAt", "updatedAt") ELSE NULL END
      ),
      "version" = COALESCE("version", 1),
      "isDeleted" = COALESCE("isDeleted", ("deletedAt" IS NOT NULL)),
      metadata = COALESCE(metadata, '{}'::jsonb),
      attributes = COALESCE(attributes, '{}'::jsonb)
  `);
}

async function createPaymentReceipts(queryInterface, Sequelize) {
  if (await tableExists(queryInterface, 'payment_receipts')) return;

  await queryInterface.createTable('payment_receipts', {
    id: {
      type: Sequelize.INTEGER,
      autoIncrement: true,
      primaryKey: true,
    },
    uuid: {
      type: Sequelize.UUID,
      allowNull: false,
      unique: true,
      defaultValue: Sequelize.literal('gen_random_uuid()'),
    },
    paymentId: {
      type: Sequelize.INTEGER,
      allowNull: false,
      references: { model: 'Payments', key: 'id' },
      onUpdate: 'CASCADE',
      onDelete: 'RESTRICT',
    },
    receiptNumber: {
      type: Sequelize.STRING(64),
      allowNull: false,
      unique: true,
    },
    receiptStatus: {
      type: Sequelize.STRING(32),
      allowNull: false,
      defaultValue: 'ISSUED',
    },
    receiptDate: {
      type: Sequelize.DATE,
      allowNull: false,
      defaultValue: Sequelize.literal('CURRENT_TIMESTAMP'),
    },
    bookingSnapshot: {
      type: Sequelize.JSONB,
      allowNull: false,
      defaultValue: {},
    },
    customerSnapshot: {
      type: Sequelize.JSONB,
      allowNull: false,
      defaultValue: {},
    },
    paymentSnapshot: {
      type: Sequelize.JSONB,
      allowNull: false,
      defaultValue: {},
    },
    issuedBy: { type: Sequelize.INTEGER, allowNull: true },
    voidedBy: { type: Sequelize.INTEGER, allowNull: true },
    voidedAt: { type: Sequelize.DATE, allowNull: true },
    voidReason: { type: Sequelize.TEXT, allowNull: true },
    version: {
      type: Sequelize.INTEGER,
      allowNull: false,
      defaultValue: 1,
    },
    metadata: {
      type: Sequelize.JSONB,
      allowNull: false,
      defaultValue: {},
    },
    attributes: {
      type: Sequelize.JSONB,
      allowNull: false,
      defaultValue: {},
    },
    createdAt: {
      type: Sequelize.DATE,
      allowNull: false,
      defaultValue: Sequelize.literal('CURRENT_TIMESTAMP'),
    },
    updatedAt: {
      type: Sequelize.DATE,
      allowNull: false,
      defaultValue: Sequelize.literal('CURRENT_TIMESTAMP'),
    },
  });

  await queryInterface.sequelize.query(`
    CREATE INDEX IF NOT EXISTS payment_receipts_payment_id_idx
      ON payment_receipts ("paymentId");
    CREATE INDEX IF NOT EXISTS payment_receipts_receipt_number_idx
      ON payment_receipts ("receiptNumber");
    CREATE INDEX IF NOT EXISTS payment_receipts_status_idx
      ON payment_receipts ("receiptStatus");
    CREATE INDEX IF NOT EXISTS payment_receipts_receipt_date_idx
      ON payment_receipts ("receiptDate");
  `);
}

async function createInstallmentSchedules(queryInterface, Sequelize) {
  if (await tableExists(queryInterface, 'installment_schedules')) return;

  await queryInterface.createTable('installment_schedules', {
    id: {
      type: Sequelize.INTEGER,
      autoIncrement: true,
      primaryKey: true,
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
      onDelete: 'RESTRICT',
    },
    scheduleNumber: {
      type: Sequelize.STRING(64),
      allowNull: false,
      unique: true,
    },
    totalAmount: {
      type: Sequelize.DECIMAL(15, 2),
      allowNull: false,
      defaultValue: 0,
    },
    outstandingAmount: {
      type: Sequelize.DECIMAL(15, 2),
      allowNull: false,
      defaultValue: 0,
    },
    currency: {
      type: Sequelize.STRING(8),
      allowNull: false,
      defaultValue: 'INR',
    },
    scheduleStatus: {
      type: Sequelize.STRING(32),
      allowNull: false,
      defaultValue: 'ACTIVE',
    },
    version: {
      type: Sequelize.INTEGER,
      allowNull: false,
      defaultValue: 1,
    },
    isDeleted: {
      type: Sequelize.BOOLEAN,
      allowNull: false,
      defaultValue: false,
    },
    deletedAt: { type: Sequelize.DATE, allowNull: true },
    createdBy: { type: Sequelize.INTEGER, allowNull: true },
    updatedBy: { type: Sequelize.INTEGER, allowNull: true },
    metadata: {
      type: Sequelize.JSONB,
      allowNull: false,
      defaultValue: {},
    },
    attributes: {
      type: Sequelize.JSONB,
      allowNull: false,
      defaultValue: {},
    },
    createdAt: {
      type: Sequelize.DATE,
      allowNull: false,
      defaultValue: Sequelize.literal('CURRENT_TIMESTAMP'),
    },
    updatedAt: {
      type: Sequelize.DATE,
      allowNull: false,
      defaultValue: Sequelize.literal('CURRENT_TIMESTAMP'),
    },
  });

  await queryInterface.sequelize.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS installment_schedules_booking_id_uidx
      ON installment_schedules ("bookingId")
      WHERE "isDeleted" = false;
    CREATE INDEX IF NOT EXISTS installment_schedules_booking_id_idx
      ON installment_schedules ("bookingId");
    CREATE INDEX IF NOT EXISTS installment_schedules_status_idx
      ON installment_schedules ("scheduleStatus");
    CREATE INDEX IF NOT EXISTS installment_schedules_created_at_idx
      ON installment_schedules ("createdAt");
  `);
}

async function createInstallments(queryInterface, Sequelize) {
  if (await tableExists(queryInterface, 'installments')) return;

  await queryInterface.createTable('installments', {
    id: {
      type: Sequelize.INTEGER,
      autoIncrement: true,
      primaryKey: true,
    },
    uuid: {
      type: Sequelize.UUID,
      allowNull: false,
      unique: true,
      defaultValue: Sequelize.literal('gen_random_uuid()'),
    },
    scheduleId: {
      type: Sequelize.INTEGER,
      allowNull: false,
      references: { model: 'installment_schedules', key: 'id' },
      onUpdate: 'CASCADE',
      onDelete: 'CASCADE',
    },
    installmentNumber: {
      type: Sequelize.INTEGER,
      allowNull: false,
    },
    dueDate: {
      type: Sequelize.DATEONLY,
      allowNull: true,
    },
    expectedAmount: {
      type: Sequelize.DECIMAL(15, 2),
      allowNull: false,
      defaultValue: 0,
    },
    allocatedAmount: {
      type: Sequelize.DECIMAL(15, 2),
      allowNull: false,
      defaultValue: 0,
    },
    outstandingAmount: {
      type: Sequelize.DECIMAL(15, 2),
      allowNull: false,
      defaultValue: 0,
    },
    installmentStatus: {
      type: Sequelize.STRING(32),
      allowNull: false,
      defaultValue: 'PENDING',
    },
    allocationType: {
      type: Sequelize.STRING(32),
      allowNull: true,
    },
    version: {
      type: Sequelize.INTEGER,
      allowNull: false,
      defaultValue: 1,
    },
    isDeleted: {
      type: Sequelize.BOOLEAN,
      allowNull: false,
      defaultValue: false,
    },
    deletedAt: { type: Sequelize.DATE, allowNull: true },
    createdBy: { type: Sequelize.INTEGER, allowNull: true },
    updatedBy: { type: Sequelize.INTEGER, allowNull: true },
    metadata: {
      type: Sequelize.JSONB,
      allowNull: false,
      defaultValue: {},
    },
    attributes: {
      type: Sequelize.JSONB,
      allowNull: false,
      defaultValue: {},
    },
    createdAt: {
      type: Sequelize.DATE,
      allowNull: false,
      defaultValue: Sequelize.literal('CURRENT_TIMESTAMP'),
    },
    updatedAt: {
      type: Sequelize.DATE,
      allowNull: false,
      defaultValue: Sequelize.literal('CURRENT_TIMESTAMP'),
    },
  });

  await queryInterface.sequelize.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS installments_schedule_number_uidx
      ON installments ("scheduleId", "installmentNumber")
      WHERE "isDeleted" = false;
    CREATE INDEX IF NOT EXISTS installments_schedule_id_idx
      ON installments ("scheduleId");
    CREATE INDEX IF NOT EXISTS installments_status_idx
      ON installments ("installmentStatus");
    CREATE INDEX IF NOT EXISTS installments_due_date_idx
      ON installments ("dueDate");
  `);
}

async function createPaymentAllocations(queryInterface, Sequelize) {
  if (await tableExists(queryInterface, 'payment_allocations')) return;

  await queryInterface.createTable('payment_allocations', {
    id: {
      type: Sequelize.INTEGER,
      autoIncrement: true,
      primaryKey: true,
    },
    uuid: {
      type: Sequelize.UUID,
      allowNull: false,
      unique: true,
      defaultValue: Sequelize.literal('gen_random_uuid()'),
    },
    paymentId: {
      type: Sequelize.INTEGER,
      allowNull: false,
      references: { model: 'Payments', key: 'id' },
      onUpdate: 'CASCADE',
      onDelete: 'RESTRICT',
    },
    installmentId: {
      type: Sequelize.INTEGER,
      allowNull: true,
      references: { model: 'installments', key: 'id' },
      onUpdate: 'CASCADE',
      onDelete: 'SET NULL',
    },
    allocatedAmount: {
      type: Sequelize.DECIMAL(15, 2),
      allowNull: false,
      defaultValue: 0,
    },
    allocationOrder: {
      type: Sequelize.INTEGER,
      allowNull: false,
      defaultValue: 1,
    },
    allocationType: {
      type: Sequelize.STRING(32),
      allowNull: false,
      defaultValue: 'INSTALLMENT',
    },
    createdBy: { type: Sequelize.INTEGER, allowNull: true },
    updatedBy: { type: Sequelize.INTEGER, allowNull: true },
    metadata: {
      type: Sequelize.JSONB,
      allowNull: false,
      defaultValue: {},
    },
    createdAt: {
      type: Sequelize.DATE,
      allowNull: false,
      defaultValue: Sequelize.literal('CURRENT_TIMESTAMP'),
    },
    updatedAt: {
      type: Sequelize.DATE,
      allowNull: false,
      defaultValue: Sequelize.literal('CURRENT_TIMESTAMP'),
    },
  });

  await queryInterface.sequelize.query(`
    CREATE INDEX IF NOT EXISTS payment_allocations_payment_id_idx
      ON payment_allocations ("paymentId");
    CREATE INDEX IF NOT EXISTS payment_allocations_installment_id_idx
      ON payment_allocations ("installmentId");
    CREATE INDEX IF NOT EXISTS payment_allocations_type_idx
      ON payment_allocations ("allocationType");
  `);
}

async function createPaymentAdjustments(queryInterface, Sequelize) {
  if (await tableExists(queryInterface, 'payment_adjustments')) return;

  await queryInterface.createTable('payment_adjustments', {
    id: {
      type: Sequelize.INTEGER,
      autoIncrement: true,
      primaryKey: true,
    },
    uuid: {
      type: Sequelize.UUID,
      allowNull: false,
      unique: true,
      defaultValue: Sequelize.literal('gen_random_uuid()'),
    },
    paymentId: {
      type: Sequelize.INTEGER,
      allowNull: false,
      references: { model: 'Payments', key: 'id' },
      onUpdate: 'CASCADE',
      onDelete: 'RESTRICT',
    },
    adjustmentType: {
      type: Sequelize.STRING(32),
      allowNull: false,
    },
    amount: {
      type: Sequelize.DECIMAL(15, 2),
      allowNull: false,
      defaultValue: 0,
    },
    reason: {
      type: Sequelize.TEXT,
      allowNull: false,
    },
    approvedBy: { type: Sequelize.INTEGER, allowNull: true },
    approvedAt: { type: Sequelize.DATE, allowNull: true },
    createdBy: { type: Sequelize.INTEGER, allowNull: true },
    updatedBy: { type: Sequelize.INTEGER, allowNull: true },
    metadata: {
      type: Sequelize.JSONB,
      allowNull: false,
      defaultValue: {},
    },
    attributes: {
      type: Sequelize.JSONB,
      allowNull: false,
      defaultValue: {},
    },
    createdAt: {
      type: Sequelize.DATE,
      allowNull: false,
      defaultValue: Sequelize.literal('CURRENT_TIMESTAMP'),
    },
    updatedAt: {
      type: Sequelize.DATE,
      allowNull: false,
      defaultValue: Sequelize.literal('CURRENT_TIMESTAMP'),
    },
  });

  await queryInterface.sequelize.query(`
    CREATE INDEX IF NOT EXISTS payment_adjustments_payment_id_idx
      ON payment_adjustments ("paymentId");
    CREATE INDEX IF NOT EXISTS payment_adjustments_type_idx
      ON payment_adjustments ("adjustmentType");
    CREATE INDEX IF NOT EXISTS payment_adjustments_created_at_idx
      ON payment_adjustments ("createdAt");
  `);
}

async function createPaymentTimeline(queryInterface, Sequelize) {
  if (await tableExists(queryInterface, 'payment_timeline')) return;

  await queryInterface.createTable('payment_timeline', {
    id: {
      type: Sequelize.INTEGER,
      autoIncrement: true,
      primaryKey: true,
    },
    uuid: {
      type: Sequelize.UUID,
      allowNull: false,
      unique: true,
      defaultValue: Sequelize.literal('gen_random_uuid()'),
    },
    paymentId: {
      type: Sequelize.INTEGER,
      allowNull: false,
      references: { model: 'Payments', key: 'id' },
      onUpdate: 'CASCADE',
      onDelete: 'CASCADE',
    },
    eventType: {
      type: Sequelize.STRING(64),
      allowNull: false,
    },
    title: {
      type: Sequelize.STRING(255),
      allowNull: true,
    },
    description: {
      type: Sequelize.TEXT,
      allowNull: true,
    },
    actorUserId: { type: Sequelize.INTEGER, allowNull: true },
    createdBy: { type: Sequelize.INTEGER, allowNull: true },
    metadata: {
      type: Sequelize.JSONB,
      allowNull: false,
      defaultValue: {},
    },
    createdAt: {
      type: Sequelize.DATE,
      allowNull: false,
      defaultValue: Sequelize.literal('CURRENT_TIMESTAMP'),
    },
    updatedAt: {
      type: Sequelize.DATE,
      allowNull: false,
      defaultValue: Sequelize.literal('CURRENT_TIMESTAMP'),
    },
  });

  await queryInterface.sequelize.query(`
    CREATE INDEX IF NOT EXISTS payment_timeline_payment_id_idx
      ON payment_timeline ("paymentId");
    CREATE INDEX IF NOT EXISTS payment_timeline_event_type_idx
      ON payment_timeline ("eventType");
    CREATE INDEX IF NOT EXISTS payment_timeline_created_at_idx
      ON payment_timeline ("createdAt");
  `);
}

async function createPaymentStatusHistory(queryInterface, Sequelize) {
  if (await tableExists(queryInterface, 'payment_status_history')) return;

  await queryInterface.createTable('payment_status_history', {
    id: {
      type: Sequelize.INTEGER,
      autoIncrement: true,
      primaryKey: true,
    },
    uuid: {
      type: Sequelize.UUID,
      allowNull: false,
      unique: true,
      defaultValue: Sequelize.literal('gen_random_uuid()'),
    },
    paymentId: {
      type: Sequelize.INTEGER,
      allowNull: false,
      references: { model: 'Payments', key: 'id' },
      onUpdate: 'CASCADE',
      onDelete: 'CASCADE',
    },
    fromStatus: {
      type: Sequelize.STRING(32),
      allowNull: true,
    },
    toStatus: {
      type: Sequelize.STRING(32),
      allowNull: false,
    },
    fromLegacyStatus: {
      type: Sequelize.STRING(32),
      allowNull: true,
    },
    toLegacyStatus: {
      type: Sequelize.STRING(32),
      allowNull: true,
    },
    transitionType: {
      type: Sequelize.STRING(32),
      allowNull: true,
    },
    reason: {
      type: Sequelize.TEXT,
      allowNull: true,
    },
    actorUserId: { type: Sequelize.INTEGER, allowNull: true },
    createdBy: { type: Sequelize.INTEGER, allowNull: true },
    metadata: {
      type: Sequelize.JSONB,
      allowNull: false,
      defaultValue: {},
    },
    createdAt: {
      type: Sequelize.DATE,
      allowNull: false,
      defaultValue: Sequelize.literal('CURRENT_TIMESTAMP'),
    },
    updatedAt: {
      type: Sequelize.DATE,
      allowNull: false,
      defaultValue: Sequelize.literal('CURRENT_TIMESTAMP'),
    },
  });

  await queryInterface.sequelize.query(`
    CREATE INDEX IF NOT EXISTS payment_status_history_payment_id_idx
      ON payment_status_history ("paymentId");
    CREATE INDEX IF NOT EXISTS payment_status_history_to_status_idx
      ON payment_status_history ("toStatus");
    CREATE INDEX IF NOT EXISTS payment_status_history_created_at_idx
      ON payment_status_history ("createdAt");
  `);
}

async function addOptionalCustomerFk(queryInterface) {
  if (!(await tableExists(queryInterface, 'Payments'))) return;
  if (!(await tableExists(queryInterface, 'Users'))) return;

  // Best-effort FK — skip if already present or incompatible orphan rows exist
  await queryInterface.sequelize.query(`
    DO $$
    BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'payments_customer_id_fkey'
      ) THEN
        ALTER TABLE "Payments"
          ADD CONSTRAINT payments_customer_id_fkey
          FOREIGN KEY ("customerId") REFERENCES "Users"(id)
          ON UPDATE CASCADE ON DELETE SET NULL;
      END IF;
    EXCEPTION WHEN others THEN
      RAISE NOTICE 'payments_customer_id_fkey skipped: %', SQLERRM;
    END $$;
  `);
}

module.exports = {
  async up(queryInterface, Sequelize) {
    await extendPayments(queryInterface, Sequelize);
    await softMapPayments(queryInterface);
    await addOptionalCustomerFk(queryInterface);

    await createPaymentReceipts(queryInterface, Sequelize);
    await createInstallmentSchedules(queryInterface, Sequelize);
    await createInstallments(queryInterface, Sequelize);
    await createPaymentAllocations(queryInterface, Sequelize);
    await createPaymentAdjustments(queryInterface, Sequelize);
    await createPaymentTimeline(queryInterface, Sequelize);
    await createPaymentStatusHistory(queryInterface, Sequelize);
  },

  async down(queryInterface) {
    await queryInterface.dropTable('payment_status_history').catch(() => undefined);
    await queryInterface.dropTable('payment_timeline').catch(() => undefined);
    await queryInterface.dropTable('payment_adjustments').catch(() => undefined);
    await queryInterface.dropTable('payment_allocations').catch(() => undefined);
    await queryInterface.dropTable('installments').catch(() => undefined);
    await queryInterface.dropTable('installment_schedules').catch(() => undefined);
    await queryInterface.dropTable('payment_receipts').catch(() => undefined);

    if (await tableExists(queryInterface, 'Payments')) {
      const desc = await queryInterface.describeTable('Payments');
      const dropCols = [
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
        'attributes',
      ];
      for (const col of dropCols) {
        if (desc[col]) {
          // eslint-disable-next-line no-await-in-loop
          await queryInterface.removeColumn('Payments', col).catch(() => undefined);
        }
      }
    }
  },
};
