'use strict';

/**
 * Phase 6 Customer Module — Milestone 1 database foundation.
 *
 * Additive only:
 * - Creates customers + satellite tables
 * - Does NOT modify Bookings, Payments, Plots, Layouts, Ventures, Users data
 * - Does NOT rename/drop existing production objects
 *
 * Does NOT implement models, services, engines, or runtime logic.
 *
 * Documented VARCHAR sets (application-enforced in later milestones):
 * - customerType: BUYER|SELLER|INVESTOR|CHANNEL_PARTNER|CORPORATE|NRI|LEGAL_ENTITY|CUSTOM
 * - entityType: INDIVIDUAL|ORGANIZATION
 * - lifecycleStatus: CREATED|PROFILE_PENDING|KYC_PENDING|KYC_SUBMITTED|UNDER_REVIEW|
 *   VERIFIED|ACTIVE|REJECTED|SUSPENDED|BLACKLISTED|MERGED|ARCHIVED
 * - addressType: PERMANENT|CURRENT|OFFICE|COMMUNICATION|REGISTERED_OFFICE|BILLING|OTHER
 * - documentCategory: IDENTITY|ADDRESS_PROOF|PHOTOGRAPH|INCOME_PROOF|GST|AGREEMENT|LEGAL|BANK|OTHER
 * - kycIdType: PAN|AADHAAR|PASSPORT|DRIVING_LICENSE|GST|COMPANY_REGISTRATION|VOTER_ID|OTHER
 * - relationshipType: SPOUSE|PARENT|CHILD|SIBLING|NOMINEE|CO_OWNER|CO_APPLICANT|
 *   AUTHORIZED_SIGNATORY|LEGAL_GUARDIAN|EMERGENCY_CONTACT|BUSINESS_PARTNER
 * - role: same as customerType multi-role set
 */

async function tableExists(queryInterface, tableName) {
  const tables = await queryInterface.showAllTables();
  const names = tables.map((t) => (typeof t === 'string' ? t : t.tableName || t.table_name));
  return names.includes(tableName);
}

function auditColumns(Sequelize) {
  return {
    uuid: {
      type: Sequelize.UUID,
      allowNull: false,
      unique: true,
      defaultValue: Sequelize.literal('gen_random_uuid()'),
    },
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
    createdBy: { type: Sequelize.INTEGER, allowNull: true },
    updatedBy: { type: Sequelize.INTEGER, allowNull: true },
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
    deletedAt: { type: Sequelize.DATE, allowNull: true },
  };
}

function customerFk(Sequelize, { onDelete = 'CASCADE' } = {}) {
  return {
    type: Sequelize.INTEGER,
    allowNull: false,
    references: { model: 'customers', key: 'id' },
    onUpdate: 'CASCADE',
    onDelete,
  };
}

async function createCustomers(queryInterface, Sequelize) {
  if (await tableExists(queryInterface, 'customers')) return;

  await queryInterface.createTable('customers', {
    id: {
      type: Sequelize.INTEGER,
      autoIncrement: true,
      primaryKey: true,
    },
    ...auditColumns(Sequelize),
    customerRef: {
      type: Sequelize.STRING(64),
      allowNull: false,
      unique: true,
    },
    customerNumber: {
      type: Sequelize.STRING(64),
      allowNull: false,
      unique: true,
    },
    customerType: {
      type: Sequelize.STRING(32),
      allowNull: false,
      defaultValue: 'BUYER',
    },
    entityType: {
      type: Sequelize.STRING(32),
      allowNull: false,
      defaultValue: 'INDIVIDUAL',
    },
    lifecycleStatus: {
      type: Sequelize.STRING(32),
      allowNull: false,
      defaultValue: 'CREATED',
    },
    firstName: { type: Sequelize.STRING(128), allowNull: true },
    middleName: { type: Sequelize.STRING(128), allowNull: true },
    lastName: { type: Sequelize.STRING(128), allowNull: true },
    displayName: { type: Sequelize.STRING(255), allowNull: false },
    organizationName: { type: Sequelize.STRING(255), allowNull: true },
    primaryPhone: { type: Sequelize.STRING(32), allowNull: true },
    secondaryPhone: { type: Sequelize.STRING(32), allowNull: true },
    primaryEmail: { type: Sequelize.STRING(255), allowNull: true },
    secondaryEmail: { type: Sequelize.STRING(255), allowNull: true },
    dateOfBirth: { type: Sequelize.DATEONLY, allowNull: true },
    gender: { type: Sequelize.STRING(32), allowNull: true },
    nationality: { type: Sequelize.STRING(64), allowNull: true },
    profilePhoto: { type: Sequelize.STRING(512), allowNull: true },
    leadSource: { type: Sequelize.STRING(128), allowNull: true },
    priority: {
      type: Sequelize.STRING(32),
      allowNull: false,
      defaultValue: 'MEDIUM',
    },
    // Soft link to auth Users for future portal dual-read (no hard FK — module independence)
    userId: { type: Sequelize.INTEGER, allowNull: true },
    approvedBy: { type: Sequelize.INTEGER, allowNull: true },
    approvedAt: { type: Sequelize.DATE, allowNull: true },
  });

  await queryInterface.sequelize.query(`
    CREATE INDEX IF NOT EXISTS customers_customer_ref_idx ON customers ("customerRef");
    CREATE INDEX IF NOT EXISTS customers_customer_number_idx ON customers ("customerNumber");
    CREATE INDEX IF NOT EXISTS customers_display_name_idx ON customers ("displayName");
    CREATE INDEX IF NOT EXISTS customers_organization_name_idx ON customers ("organizationName");
    CREATE INDEX IF NOT EXISTS customers_primary_phone_idx ON customers ("primaryPhone");
    CREATE INDEX IF NOT EXISTS customers_primary_email_idx ON customers ("primaryEmail");
    CREATE INDEX IF NOT EXISTS customers_lifecycle_status_idx ON customers ("lifecycleStatus");
    CREATE INDEX IF NOT EXISTS customers_customer_type_idx ON customers ("customerType");
    CREATE INDEX IF NOT EXISTS customers_entity_type_idx ON customers ("entityType");
    CREATE INDEX IF NOT EXISTS customers_user_id_idx ON customers ("userId");
    CREATE INDEX IF NOT EXISTS customers_created_at_idx ON customers ("createdAt");
    CREATE INDEX IF NOT EXISTS customers_deleted_at_idx ON customers ("deletedAt");
    CREATE INDEX IF NOT EXISTS customers_priority_idx ON customers ("priority");
  `);
}

async function createCustomerAddresses(queryInterface, Sequelize) {
  if (await tableExists(queryInterface, 'customer_addresses')) return;

  await queryInterface.createTable('customer_addresses', {
    id: {
      type: Sequelize.INTEGER,
      autoIncrement: true,
      primaryKey: true,
    },
    ...auditColumns(Sequelize),
    customerId: customerFk(Sequelize),
    addressType: {
      type: Sequelize.STRING(32),
      allowNull: false,
      defaultValue: 'CURRENT',
    },
    addressLine1: { type: Sequelize.STRING(255), allowNull: true },
    addressLine2: { type: Sequelize.STRING(255), allowNull: true },
    addressLine3: { type: Sequelize.STRING(255), allowNull: true },
    city: { type: Sequelize.STRING(128), allowNull: true },
    district: { type: Sequelize.STRING(128), allowNull: true },
    state: { type: Sequelize.STRING(128), allowNull: true },
    country: {
      type: Sequelize.STRING(128),
      allowNull: false,
      defaultValue: 'India',
    },
    postalCode: { type: Sequelize.STRING(32), allowNull: true },
    latitude: { type: Sequelize.DECIMAL(10, 7), allowNull: true },
    longitude: { type: Sequelize.DECIMAL(10, 7), allowNull: true },
    isPrimary: {
      type: Sequelize.BOOLEAN,
      allowNull: false,
      defaultValue: false,
    },
  });

  await queryInterface.sequelize.query(`
    CREATE INDEX IF NOT EXISTS customer_addresses_customer_id_idx
      ON customer_addresses ("customerId");
    CREATE INDEX IF NOT EXISTS customer_addresses_type_idx
      ON customer_addresses ("addressType");
    CREATE INDEX IF NOT EXISTS customer_addresses_city_idx
      ON customer_addresses ("city");
    CREATE INDEX IF NOT EXISTS customer_addresses_state_idx
      ON customer_addresses ("state");
    CREATE INDEX IF NOT EXISTS customer_addresses_postal_code_idx
      ON customer_addresses ("postalCode");
    CREATE INDEX IF NOT EXISTS customer_addresses_deleted_at_idx
      ON customer_addresses ("deletedAt");
  `);
}

async function createCustomerDocuments(queryInterface, Sequelize) {
  if (await tableExists(queryInterface, 'customer_documents')) return;

  await queryInterface.createTable('customer_documents', {
    id: {
      type: Sequelize.INTEGER,
      autoIncrement: true,
      primaryKey: true,
    },
    ...auditColumns(Sequelize),
    customerId: customerFk(Sequelize),
    documentCategory: {
      type: Sequelize.STRING(32),
      allowNull: false,
      defaultValue: 'OTHER',
    },
    documentNumber: { type: Sequelize.STRING(128), allowNull: true },
    storageRef: { type: Sequelize.STRING(1024), allowNull: true },
    fileName: { type: Sequelize.STRING(255), allowNull: true },
    mimeType: { type: Sequelize.STRING(128), allowNull: true },
    documentVersion: {
      type: Sequelize.INTEGER,
      allowNull: false,
      defaultValue: 1,
    },
    approvalStatus: {
      type: Sequelize.STRING(32),
      allowNull: false,
      defaultValue: 'PENDING',
    },
    visibility: {
      type: Sequelize.STRING(32),
      allowNull: false,
      defaultValue: 'INTERNAL',
    },
    title: { type: Sequelize.STRING(255), allowNull: true },
    remarks: { type: Sequelize.TEXT, allowNull: true },
  });

  await queryInterface.sequelize.query(`
    CREATE INDEX IF NOT EXISTS customer_documents_customer_id_idx
      ON customer_documents ("customerId");
    CREATE INDEX IF NOT EXISTS customer_documents_category_idx
      ON customer_documents ("documentCategory");
    CREATE INDEX IF NOT EXISTS customer_documents_approval_status_idx
      ON customer_documents ("approvalStatus");
    CREATE INDEX IF NOT EXISTS customer_documents_document_number_idx
      ON customer_documents ("documentNumber");
    CREATE INDEX IF NOT EXISTS customer_documents_deleted_at_idx
      ON customer_documents ("deletedAt");
  `);
}

async function createCustomerKyc(queryInterface, Sequelize) {
  if (await tableExists(queryInterface, 'customer_kyc')) return;

  await queryInterface.createTable('customer_kyc', {
    id: {
      type: Sequelize.INTEGER,
      autoIncrement: true,
      primaryKey: true,
    },
    ...auditColumns(Sequelize),
    customerId: customerFk(Sequelize),
    idType: {
      type: Sequelize.STRING(32),
      allowNull: false,
    },
    idNumber: { type: Sequelize.STRING(128), allowNull: true },
    verificationStatus: {
      type: Sequelize.STRING(32),
      allowNull: false,
      defaultValue: 'DRAFT',
    },
    verifiedBy: { type: Sequelize.INTEGER, allowNull: true },
    verifiedAt: { type: Sequelize.DATE, allowNull: true },
    expiresAt: { type: Sequelize.DATE, allowNull: true },
    remarks: { type: Sequelize.TEXT, allowNull: true },
    // Logical ref within module (soft FK optional — avoid cascade surprises)
    documentId: { type: Sequelize.INTEGER, allowNull: true },
  });

  await queryInterface.sequelize.query(`
    CREATE INDEX IF NOT EXISTS customer_kyc_customer_id_idx
      ON customer_kyc ("customerId");
    CREATE INDEX IF NOT EXISTS customer_kyc_id_type_idx
      ON customer_kyc ("idType");
    CREATE INDEX IF NOT EXISTS customer_kyc_verification_status_idx
      ON customer_kyc ("verificationStatus");
    CREATE INDEX IF NOT EXISTS customer_kyc_id_number_idx
      ON customer_kyc ("idNumber");
    CREATE INDEX IF NOT EXISTS customer_kyc_pan_idx
      ON customer_kyc ("idNumber")
      WHERE "idType" = 'PAN' AND "deletedAt" IS NULL;
    CREATE INDEX IF NOT EXISTS customer_kyc_aadhaar_idx
      ON customer_kyc ("idNumber")
      WHERE "idType" = 'AADHAAR' AND "deletedAt" IS NULL;
    CREATE INDEX IF NOT EXISTS customer_kyc_gst_idx
      ON customer_kyc ("idNumber")
      WHERE "idType" = 'GST' AND "deletedAt" IS NULL;
    CREATE UNIQUE INDEX IF NOT EXISTS customer_kyc_customer_id_type_uidx
      ON customer_kyc ("customerId", "idType")
      WHERE "deletedAt" IS NULL;
    CREATE INDEX IF NOT EXISTS customer_kyc_deleted_at_idx
      ON customer_kyc ("deletedAt");
  `);

  // Soft FK to customer_documents (idempotent, skip on orphan/constraint issues)
  await queryInterface.sequelize.query(`
    DO $$
    BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'customer_kyc_document_id_fkey'
      ) THEN
        ALTER TABLE customer_kyc
          ADD CONSTRAINT customer_kyc_document_id_fkey
          FOREIGN KEY ("documentId") REFERENCES customer_documents(id)
          ON UPDATE CASCADE ON DELETE SET NULL;
      END IF;
    EXCEPTION WHEN others THEN
      RAISE NOTICE 'customer_kyc_document_id_fkey skipped: %', SQLERRM;
    END $$;
  `);
}

async function createCustomerRelationships(queryInterface, Sequelize) {
  if (await tableExists(queryInterface, 'customer_relationships')) return;

  await queryInterface.createTable('customer_relationships', {
    id: {
      type: Sequelize.INTEGER,
      autoIncrement: true,
      primaryKey: true,
    },
    ...auditColumns(Sequelize),
    customerId: customerFk(Sequelize),
    relatedCustomerId: {
      type: Sequelize.INTEGER,
      allowNull: true,
      references: { model: 'customers', key: 'id' },
      onUpdate: 'CASCADE',
      onDelete: 'SET NULL',
    },
    relationshipType: {
      type: Sequelize.STRING(32),
      allowNull: false,
    },
    relatedDisplayName: { type: Sequelize.STRING(255), allowNull: true },
    relatedPhone: { type: Sequelize.STRING(32), allowNull: true },
    relatedEmail: { type: Sequelize.STRING(255), allowNull: true },
    sharePercent: { type: Sequelize.DECIMAL(5, 2), allowNull: true },
    isPrimary: {
      type: Sequelize.BOOLEAN,
      allowNull: false,
      defaultValue: false,
    },
    effectiveFrom: { type: Sequelize.DATEONLY, allowNull: true },
    effectiveTo: { type: Sequelize.DATEONLY, allowNull: true },
    remarks: { type: Sequelize.TEXT, allowNull: true },
  });

  await queryInterface.sequelize.query(`
    CREATE INDEX IF NOT EXISTS customer_relationships_customer_id_idx
      ON customer_relationships ("customerId");
    CREATE INDEX IF NOT EXISTS customer_relationships_related_customer_id_idx
      ON customer_relationships ("relatedCustomerId");
    CREATE INDEX IF NOT EXISTS customer_relationships_type_idx
      ON customer_relationships ("relationshipType");
    CREATE INDEX IF NOT EXISTS customer_relationships_deleted_at_idx
      ON customer_relationships ("deletedAt");
  `);
}

async function createCustomerNotes(queryInterface, Sequelize) {
  if (await tableExists(queryInterface, 'customer_notes')) return;

  await queryInterface.createTable('customer_notes', {
    id: {
      type: Sequelize.INTEGER,
      autoIncrement: true,
      primaryKey: true,
    },
    ...auditColumns(Sequelize),
    customerId: customerFk(Sequelize),
    title: { type: Sequelize.STRING(255), allowNull: true },
    body: { type: Sequelize.TEXT, allowNull: false },
    visibility: {
      type: Sequelize.STRING(32),
      allowNull: false,
      defaultValue: 'INTERNAL',
    },
    noteType: {
      type: Sequelize.STRING(32),
      allowNull: false,
      defaultValue: 'GENERAL',
    },
    isPinned: {
      type: Sequelize.BOOLEAN,
      allowNull: false,
      defaultValue: false,
    },
  });

  await queryInterface.sequelize.query(`
    CREATE INDEX IF NOT EXISTS customer_notes_customer_id_idx
      ON customer_notes ("customerId");
    CREATE INDEX IF NOT EXISTS customer_notes_visibility_idx
      ON customer_notes ("visibility");
    CREATE INDEX IF NOT EXISTS customer_notes_created_at_idx
      ON customer_notes ("createdAt");
    CREATE INDEX IF NOT EXISTS customer_notes_deleted_at_idx
      ON customer_notes ("deletedAt");
  `);
}

async function createCustomerTimeline(queryInterface, Sequelize) {
  if (await tableExists(queryInterface, 'customer_timeline')) return;

  await queryInterface.createTable('customer_timeline', {
    id: {
      type: Sequelize.INTEGER,
      autoIncrement: true,
      primaryKey: true,
    },
    ...auditColumns(Sequelize),
    customerId: customerFk(Sequelize),
    eventType: {
      type: Sequelize.STRING(64),
      allowNull: false,
    },
    actorUserId: { type: Sequelize.INTEGER, allowNull: true },
    remarks: { type: Sequelize.TEXT, allowNull: true },
    title: { type: Sequelize.STRING(255), allowNull: true },
  });

  await queryInterface.sequelize.query(`
    CREATE INDEX IF NOT EXISTS customer_timeline_customer_id_idx
      ON customer_timeline ("customerId");
    CREATE INDEX IF NOT EXISTS customer_timeline_event_type_idx
      ON customer_timeline ("eventType");
    CREATE INDEX IF NOT EXISTS customer_timeline_created_at_idx
      ON customer_timeline ("createdAt");
    CREATE INDEX IF NOT EXISTS customer_timeline_deleted_at_idx
      ON customer_timeline ("deletedAt");
  `);
}

async function createCustomerStatusHistory(queryInterface, Sequelize) {
  if (await tableExists(queryInterface, 'customer_status_history')) return;

  await queryInterface.createTable('customer_status_history', {
    id: {
      type: Sequelize.INTEGER,
      autoIncrement: true,
      primaryKey: true,
    },
    ...auditColumns(Sequelize),
    customerId: customerFk(Sequelize),
    fromStatus: { type: Sequelize.STRING(32), allowNull: true },
    toStatus: { type: Sequelize.STRING(32), allowNull: false },
    transitionType: { type: Sequelize.STRING(32), allowNull: true },
    actorUserId: { type: Sequelize.INTEGER, allowNull: true },
    reason: { type: Sequelize.TEXT, allowNull: true },
  });

  await queryInterface.sequelize.query(`
    CREATE INDEX IF NOT EXISTS customer_status_history_customer_id_idx
      ON customer_status_history ("customerId");
    CREATE INDEX IF NOT EXISTS customer_status_history_to_status_idx
      ON customer_status_history ("toStatus");
    CREATE INDEX IF NOT EXISTS customer_status_history_created_at_idx
      ON customer_status_history ("createdAt");
    CREATE INDEX IF NOT EXISTS customer_status_history_deleted_at_idx
      ON customer_status_history ("deletedAt");
  `);
}

async function createCustomerTags(queryInterface, Sequelize) {
  if (await tableExists(queryInterface, 'customer_tags')) return;

  await queryInterface.createTable('customer_tags', {
    id: {
      type: Sequelize.INTEGER,
      autoIncrement: true,
      primaryKey: true,
    },
    ...auditColumns(Sequelize),
    customerId: customerFk(Sequelize),
    tagName: {
      type: Sequelize.STRING(128),
      allowNull: false,
    },
    color: { type: Sequelize.STRING(32), allowNull: true },
    description: { type: Sequelize.TEXT, allowNull: true },
  });

  await queryInterface.sequelize.query(`
    CREATE INDEX IF NOT EXISTS customer_tags_customer_id_idx
      ON customer_tags ("customerId");
    CREATE INDEX IF NOT EXISTS customer_tags_tag_name_idx
      ON customer_tags ("tagName");
    CREATE UNIQUE INDEX IF NOT EXISTS customer_tags_customer_tag_uidx
      ON customer_tags ("customerId", "tagName")
      WHERE "deletedAt" IS NULL;
    CREATE INDEX IF NOT EXISTS customer_tags_deleted_at_idx
      ON customer_tags ("deletedAt");
  `);
}

async function createCustomerPreferences(queryInterface, Sequelize) {
  if (await tableExists(queryInterface, 'customer_preferences')) return;

  await queryInterface.createTable('customer_preferences', {
    id: {
      type: Sequelize.INTEGER,
      autoIncrement: true,
      primaryKey: true,
    },
    ...auditColumns(Sequelize),
    customerId: customerFk(Sequelize, { onDelete: 'CASCADE' }),
    preferredLanguage: { type: Sequelize.STRING(32), allowNull: true },
    preferredLocations: {
      type: Sequelize.JSONB,
      allowNull: false,
      defaultValue: [],
    },
    budgetMin: { type: Sequelize.DECIMAL(15, 2), allowNull: true },
    budgetMax: { type: Sequelize.DECIMAL(15, 2), allowNull: true },
    preferredPropertyType: { type: Sequelize.STRING(64), allowNull: true },
    preferredPlotSizeMin: { type: Sequelize.DECIMAL(12, 2), allowNull: true },
    preferredPlotSizeMax: { type: Sequelize.DECIMAL(12, 2), allowNull: true },
    // Logical refs only — no FK to ventures/layouts
    interestedVentureRefs: {
      type: Sequelize.JSONB,
      allowNull: false,
      defaultValue: [],
    },
    interestedLayoutRefs: {
      type: Sequelize.JSONB,
      allowNull: false,
      defaultValue: [],
    },
    notificationPreferences: {
      type: Sequelize.JSONB,
      allowNull: false,
      defaultValue: {},
    },
  });

  await queryInterface.sequelize.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS customer_preferences_customer_id_uidx
      ON customer_preferences ("customerId")
      WHERE "deletedAt" IS NULL;
    CREATE INDEX IF NOT EXISTS customer_preferences_customer_id_idx
      ON customer_preferences ("customerId");
    CREATE INDEX IF NOT EXISTS customer_preferences_deleted_at_idx
      ON customer_preferences ("deletedAt");
  `);
}

async function createCustomerCommunicationPreferences(queryInterface, Sequelize) {
  if (await tableExists(queryInterface, 'customer_communication_preferences')) return;

  await queryInterface.createTable('customer_communication_preferences', {
    id: {
      type: Sequelize.INTEGER,
      autoIncrement: true,
      primaryKey: true,
    },
    ...auditColumns(Sequelize),
    customerId: customerFk(Sequelize, { onDelete: 'CASCADE' }),
    preferredCommunicationMethod: {
      type: Sequelize.STRING(32),
      allowNull: true,
    },
    preferredLanguage: { type: Sequelize.STRING(32), allowNull: true },
    doNotContact: {
      type: Sequelize.BOOLEAN,
      allowNull: false,
      defaultValue: false,
    },
    lastCallAt: { type: Sequelize.DATE, allowNull: true },
    lastSmsAt: { type: Sequelize.DATE, allowNull: true },
    lastEmailAt: { type: Sequelize.DATE, allowNull: true },
    lastWhatsAppAt: { type: Sequelize.DATE, allowNull: true },
  });

  await queryInterface.sequelize.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS customer_communication_preferences_customer_id_uidx
      ON customer_communication_preferences ("customerId")
      WHERE "deletedAt" IS NULL;
    CREATE INDEX IF NOT EXISTS customer_communication_preferences_customer_id_idx
      ON customer_communication_preferences ("customerId");
    CREATE INDEX IF NOT EXISTS customer_communication_preferences_dnc_idx
      ON customer_communication_preferences ("doNotContact");
    CREATE INDEX IF NOT EXISTS customer_communication_preferences_deleted_at_idx
      ON customer_communication_preferences ("deletedAt");
  `);
}

async function createCustomerRoleAssignments(queryInterface, Sequelize) {
  if (await tableExists(queryInterface, 'customer_role_assignments')) return;

  await queryInterface.createTable('customer_role_assignments', {
    id: {
      type: Sequelize.INTEGER,
      autoIncrement: true,
      primaryKey: true,
    },
    ...auditColumns(Sequelize),
    customerId: customerFk(Sequelize),
    role: {
      type: Sequelize.STRING(32),
      allowNull: false,
    },
    isPrimary: {
      type: Sequelize.BOOLEAN,
      allowNull: false,
      defaultValue: false,
    },
  });

  await queryInterface.sequelize.query(`
    CREATE INDEX IF NOT EXISTS customer_role_assignments_customer_id_idx
      ON customer_role_assignments ("customerId");
    CREATE INDEX IF NOT EXISTS customer_role_assignments_role_idx
      ON customer_role_assignments ("role");
    CREATE UNIQUE INDEX IF NOT EXISTS customer_role_assignments_customer_role_uidx
      ON customer_role_assignments ("customerId", "role")
      WHERE "deletedAt" IS NULL;
    CREATE INDEX IF NOT EXISTS customer_role_assignments_deleted_at_idx
      ON customer_role_assignments ("deletedAt");
  `);
}

async function createCustomerMergeHistory(queryInterface, Sequelize) {
  if (await tableExists(queryInterface, 'customer_merge_history')) return;

  await queryInterface.createTable('customer_merge_history', {
    id: {
      type: Sequelize.INTEGER,
      autoIncrement: true,
      primaryKey: true,
    },
    ...auditColumns(Sequelize),
    primaryCustomerId: {
      type: Sequelize.INTEGER,
      allowNull: false,
      references: { model: 'customers', key: 'id' },
      onUpdate: 'CASCADE',
      onDelete: 'RESTRICT',
    },
    mergedCustomerId: {
      type: Sequelize.INTEGER,
      allowNull: false,
      references: { model: 'customers', key: 'id' },
      onUpdate: 'CASCADE',
      onDelete: 'RESTRICT',
    },
    mergedBy: { type: Sequelize.INTEGER, allowNull: true },
    mergedAt: {
      type: Sequelize.DATE,
      allowNull: false,
      defaultValue: Sequelize.literal('CURRENT_TIMESTAMP'),
    },
    reason: { type: Sequelize.TEXT, allowNull: true },
  });

  await queryInterface.sequelize.query(`
    CREATE INDEX IF NOT EXISTS customer_merge_history_primary_customer_id_idx
      ON customer_merge_history ("primaryCustomerId");
    CREATE INDEX IF NOT EXISTS customer_merge_history_merged_customer_id_idx
      ON customer_merge_history ("mergedCustomerId");
    CREATE INDEX IF NOT EXISTS customer_merge_history_merged_at_idx
      ON customer_merge_history ("mergedAt");
    CREATE INDEX IF NOT EXISTS customer_merge_history_deleted_at_idx
      ON customer_merge_history ("deletedAt");
  `);
}

module.exports = {
  async up(queryInterface, Sequelize) {
    await createCustomers(queryInterface, Sequelize);
    await createCustomerAddresses(queryInterface, Sequelize);
    await createCustomerDocuments(queryInterface, Sequelize);
    await createCustomerKyc(queryInterface, Sequelize);
    await createCustomerRelationships(queryInterface, Sequelize);
    await createCustomerNotes(queryInterface, Sequelize);
    await createCustomerTimeline(queryInterface, Sequelize);
    await createCustomerStatusHistory(queryInterface, Sequelize);
    await createCustomerTags(queryInterface, Sequelize);
    await createCustomerPreferences(queryInterface, Sequelize);
    await createCustomerCommunicationPreferences(queryInterface, Sequelize);
    await createCustomerRoleAssignments(queryInterface, Sequelize);
    await createCustomerMergeHistory(queryInterface, Sequelize);
  },

  async down(queryInterface) {
    // Drop only Customer Module tables (newest dependents first).
    // Never touch Bookings, Payments, Plots, Layouts, Ventures, Users.
    const tables = [
      'customer_merge_history',
      'customer_role_assignments',
      'customer_communication_preferences',
      'customer_preferences',
      'customer_tags',
      'customer_status_history',
      'customer_timeline',
      'customer_notes',
      'customer_relationships',
      'customer_kyc',
      'customer_documents',
      'customer_addresses',
      'customers',
    ];
    for (const table of tables) {
      // eslint-disable-next-line no-await-in-loop
      await queryInterface.dropTable(table).catch(() => undefined);
    }
  },
};
