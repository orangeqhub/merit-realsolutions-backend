'use strict';

const { sequelize, User } = require('../models');
const { ROLES } = require('../constants/hierarchy');
const {
  tableExists,
  columnExists,
  enumTypeExists,
  getColumnMeta,
  isTextualColumn,
  addEnumValueIfExists,
  alterTableIfExists,
} = require('./schemaGuard');

/**
 * Extend Users role/status enums when they exist as PostgreSQL ENUM types.
 * Skip safely when the type is missing or the column is VARCHAR/TEXT.
 */
async function ensureUserHierarchyEnums() {
  const roleMeta = await getColumnMeta('Users', 'role');
  const statusMeta = await getColumnMeta('Users', 'status');

  if (!roleMeta && !statusMeta) {
    console.warn('[startup] Users.role/status columns not found; skipping enum patches.');
    return;
  }

  if (isTextualColumn(roleMeta)) {
    console.log('[startup] Users.role is textual; skipping enum_Users_role alterations.');
  } else if (await enumTypeExists('enum_Users_role')) {
    const roleValues = [
      'AREA_BUSINESS_PARTNER',
      'AREA_BUSINESS_COORDINATOR',
      'AREA_BUSINESS_EXECUTIVE',
      'CHANNEL_AGENT',
    ];
    for (const value of roleValues) {
      await addEnumValueIfExists('enum_Users_role', value);
    }
  } else {
    console.warn('[startup] enum_Users_role does not exist; skipping role enum patches.');
  }

  if (isTextualColumn(statusMeta)) {
    console.log('[startup] Users.status is textual; skipping enum_Users_status alterations.');
  } else if (await enumTypeExists('enum_Users_status')) {
    await addEnumValueIfExists('enum_Users_status', 'LOCKED');
    await addEnumValueIfExists('enum_Users_status', 'PENDING');
  } else {
    console.warn('[startup] enum_Users_status does not exist; skipping status enum patches.');
  }
}

async function migrateUsersTable() {
  if (!(await tableExists('Users'))) {
    console.warn('[startup] Users table missing; skipping migrateUsersTable.');
    return;
  }

  await sequelize.query(`
    ALTER TABLE "Users" ADD COLUMN IF NOT EXISTS "username" VARCHAR(255);
    ALTER TABLE "Users" ADD COLUMN IF NOT EXISTS "employeeCode" VARCHAR(255);
    ALTER TABLE "Users" ADD COLUMN IF NOT EXISTS "managerId" INTEGER;
    ALTER TABLE "Users" ADD COLUMN IF NOT EXISTS "createdBy" INTEGER;
    ALTER TABLE "Users" ADD COLUMN IF NOT EXISTS "areaId" INTEGER;
    ALTER TABLE "Users" ADD COLUMN IF NOT EXISTS "mustChangePassword" BOOLEAN DEFAULT false;
    ALTER TABLE "Users" ADD COLUMN IF NOT EXISTS "profilePhoto" VARCHAR(255);
    ALTER TABLE "Users" ADD COLUMN IF NOT EXISTS "address" TEXT;
    ALTER TABLE "Users" ADD COLUMN IF NOT EXISTS "city" VARCHAR(255);
    ALTER TABLE "Users" ADD COLUMN IF NOT EXISTS "state" VARCHAR(255);
  `);

  await sequelize.query(`
    UPDATE "Users"
    SET "username" = LOWER(REGEXP_REPLACE(COALESCE(NULLIF(email, ''), 'user' || id::text), '[^a-zA-Z0-9]', '', 'g'))
    WHERE "username" IS NULL OR "username" = '';
  `);

  await sequelize.query(`
    UPDATE "Users" u
    SET "username" = 'user' || u.id::text
    WHERE EXISTS (
      SELECT 1 FROM "Users" dup
      WHERE dup."username" = u."username" AND dup.id <> u.id
    );
  `);

  await sequelize.query(`
    UPDATE "Users" SET role = 'AREA_BUSINESS_PARTNER' WHERE role::text = 'CHANNEL_PARTNER';
    UPDATE "Users" SET role = 'AREA_BUSINESS_COORDINATOR' WHERE role::text = 'SUB_AGENT';
  `);

  await sequelize.query(`
    ALTER TABLE "Users" ALTER COLUMN "username" SET NOT NULL;
    CREATE UNIQUE INDEX IF NOT EXISTS users_username_unique ON "Users"("username");
    CREATE UNIQUE INDEX IF NOT EXISTS users_employee_code_unique ON "Users"("employeeCode") WHERE "employeeCode" IS NOT NULL;
  `);

  await sequelize.query(`
    ALTER TABLE "Users" ADD COLUMN IF NOT EXISTS "pincode" VARCHAR(20);
    ALTER TABLE "Users" ADD COLUMN IF NOT EXISTS "alternateMobile" VARCHAR(20);
    ALTER TABLE "Users" ADD COLUMN IF NOT EXISTS "gender" VARCHAR(32);
    ALTER TABLE "Users" ADD COLUMN IF NOT EXISTS "dateOfBirth" DATE;
    ALTER TABLE "Users" ADD COLUMN IF NOT EXISTS "occupation" VARCHAR(255);
    ALTER TABLE "Users" ADD COLUMN IF NOT EXISTS "aadhaarNumber" VARCHAR(20);
    ALTER TABLE "Users" ADD COLUMN IF NOT EXISTS "panNumber" VARCHAR(20);
    ALTER TABLE "Users" ADD COLUMN IF NOT EXISTS "customerType" VARCHAR(64);
    ALTER TABLE "Users" ADD COLUMN IF NOT EXISTS "customerNotes" TEXT;
    ALTER TABLE "Users" ADD COLUMN IF NOT EXISTS "createdByRole" VARCHAR(64);
    ALTER TABLE "Users" ADD COLUMN IF NOT EXISTS "documents" JSONB DEFAULT '[]'::jsonb;
    ALTER TABLE "Users" ADD COLUMN IF NOT EXISTS "isFirstLogin" BOOLEAN DEFAULT true;
    ALTER TABLE "Users" ADD COLUMN IF NOT EXISTS "passwordChangedAt" TIMESTAMP WITH TIME ZONE;
    ALTER TABLE "Users" ADD COLUMN IF NOT EXISTS "lastLoginAt" TIMESTAMP WITH TIME ZONE;
    ALTER TABLE "Users" ADD COLUMN IF NOT EXISTS "failedLoginAttempts" INTEGER DEFAULT 0;
    ALTER TABLE "Users" ADD COLUMN IF NOT EXISTS "accountLockedUntil" TIMESTAMP WITH TIME ZONE;
    ALTER TABLE "Users" ADD COLUMN IF NOT EXISTS "houseNumber" VARCHAR(64);
    ALTER TABLE "Users" ADD COLUMN IF NOT EXISTS street VARCHAR(255);
    ALTER TABLE "Users" ADD COLUMN IF NOT EXISTS locality VARCHAR(255);
    ALTER TABLE "Users" ADD COLUMN IF NOT EXISTS district VARCHAR(255);
    ALTER TABLE "Users" ADD COLUMN IF NOT EXISTS country VARCHAR(64) DEFAULT 'India';
    ALTER TABLE "Users" ADD COLUMN IF NOT EXISTS bio TEXT;
    ALTER TABLE "Users" ADD COLUMN IF NOT EXISTS "emergencyContact" VARCHAR(64);
  `);

  await sequelize.query(`
    CREATE TABLE IF NOT EXISTS audit_logs (
      id SERIAL PRIMARY KEY,
      "userId" INTEGER NOT NULL,
      "actorId" INTEGER,
      action VARCHAR(64) NOT NULL,
      "entityType" VARCHAR(64) NOT NULL DEFAULT 'USER_PROFILE',
      "entityId" INTEGER,
      changes JSONB DEFAULT '{}'::jsonb,
      "ipAddress" VARCHAR(64),
      "userAgent" TEXT,
      "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
      "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS audit_logs_user_idx ON audit_logs ("userId");
  `);

  if (await tableExists('partner_notifications')) {
    await sequelize.query(`
      ALTER TABLE "partner_notifications" ADD COLUMN IF NOT EXISTS "level" VARCHAR(16) DEFAULT 'INFO';
      ALTER TABLE "partner_notifications" ADD COLUMN IF NOT EXISTS "priority" VARCHAR(16) DEFAULT 'MEDIUM';
      ALTER TABLE "partner_notifications" ADD COLUMN IF NOT EXISTS "entityType" VARCHAR(64);
      ALTER TABLE "partner_notifications" ADD COLUMN IF NOT EXISTS "entityId" INTEGER;
      ALTER TABLE "partner_notifications" ADD COLUMN IF NOT EXISTS "actionUrl" VARCHAR(512);
      ALTER TABLE "partner_notifications" ADD COLUMN IF NOT EXISTS "portalType" VARCHAR(16);
      ALTER TABLE "partner_notifications" ADD COLUMN IF NOT EXISTS "occurrenceCount" INTEGER DEFAULT 1;
      ALTER TABLE "partner_notifications" ADD COLUMN IF NOT EXISTS "showBanner" BOOLEAN DEFAULT false;
      ALTER TABLE "partner_notifications" ADD COLUMN IF NOT EXISTS "deletedAt" TIMESTAMP WITH TIME ZONE;
      ALTER TABLE "partner_notifications" ALTER COLUMN "type" TYPE VARCHAR(64) USING "type"::text;

      UPDATE "partner_notifications"
      SET "portalType" = CASE
        WHEN "recipientType" = 'ADMIN' THEN 'ADMIN'
        WHEN "recipientType" = 'CUSTOMER' THEN 'CUSTOMER'
        ELSE 'SALES'
      END
      WHERE "portalType" IS NULL;

      UPDATE "partner_notifications"
      SET "occurrenceCount" = 1
      WHERE "occurrenceCount" IS NULL;
    `);
  }

  await sequelize.query(`
    UPDATE "Users"
    SET "mobile" = RIGHT(REGEXP_REPLACE(COALESCE("mobile", ''), '[^0-9]', '', 'g'), 10)
    WHERE "mobile" IS NOT NULL
      AND "mobile" <> ''
      AND LENGTH(REGEXP_REPLACE("mobile", '[^0-9]', '', 'g')) >= 10;
  `);

  try {
    await sequelize.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS users_mobile_unique ON "Users"("mobile")
      WHERE "mobile" IS NOT NULL AND "mobile" <> '';
    `);
  } catch (error) {
    console.warn('[startup] Mobile unique index skipped:', error.message);
  }
}

async function migrateAssignmentTables() {
  const alterations = [
    ['EntityAssignments', `ALTER TABLE "EntityAssignments" ADD COLUMN IF NOT EXISTS "assigneeUserId" INTEGER`],
    ['Properties', `ALTER TABLE "Properties" ADD COLUMN IF NOT EXISTS "assigneeUserId" INTEGER`],
    ['partner_property_assignments', `ALTER TABLE "partner_property_assignments" ADD COLUMN IF NOT EXISTS "assigneeUserId" INTEGER`],
    ['partner_venture_assignments', `ALTER TABLE "partner_venture_assignments" ADD COLUMN IF NOT EXISTS "assigneeUserId" INTEGER`],
    ['partner_customer_assignments', `ALTER TABLE "partner_customer_assignments" ADD COLUMN IF NOT EXISTS "customerUserId" INTEGER`],
    ['partner_customer_assignments', `ALTER TABLE "partner_customer_assignments" ADD COLUMN IF NOT EXISTS "assigneeUserId" INTEGER`],
    ['partner_leads', `ALTER TABLE "partner_leads" ADD COLUMN IF NOT EXISTS "assigneeUserId" INTEGER`],
    ['partner_leads', `ALTER TABLE "partner_leads" ADD COLUMN IF NOT EXISTS "customerUserId" INTEGER`],
    ['partner_meetings', `ALTER TABLE "partner_meetings" ADD COLUMN IF NOT EXISTS "assigneeUserId" INTEGER`],
    ['partner_meetings', `ALTER TABLE "partner_meetings" ADD COLUMN IF NOT EXISTS "customerUserId" INTEGER`],
    ['PropertyEnquiries', `ALTER TABLE "PropertyEnquiries" ADD COLUMN IF NOT EXISTS "assigneeUserId" INTEGER`],
    ['PropertyBookingRequests', `ALTER TABLE "PropertyBookingRequests" ADD COLUMN IF NOT EXISTS "assigneeUserId" INTEGER`],
    ['Bookings', `ALTER TABLE "Bookings" ADD COLUMN IF NOT EXISTS "assigneeUserId" INTEGER`],
  ];

  for (const [tableName, sql] of alterations) {
    await alterTableIfExists(tableName, sql);
  }

  if (await tableExists('EntityAssignments')) {
    await sequelize.query(`DELETE FROM "EntityAssignments" WHERE "assigneeUserId" IS NULL`);
  }
  if (await tableExists('partner_property_assignments')) {
    await sequelize.query(`DELETE FROM partner_property_assignments WHERE "assigneeUserId" IS NULL`);
  }
  if (await tableExists('partner_venture_assignments')) {
    await sequelize.query(`DELETE FROM partner_venture_assignments WHERE "assigneeUserId" IS NULL`);
  }
  if (await tableExists('partner_customer_assignments')) {
    await sequelize.query(`DELETE FROM partner_customer_assignments WHERE "assigneeUserId" IS NULL`);
  }
}

async function migrateSalesAssignmentTables() {
  await sequelize.query(`
    CREATE TABLE IF NOT EXISTS sales_area_assignments (
      id SERIAL PRIMARY KEY,
      "assigneeUserId" INTEGER NOT NULL,
      state VARCHAR(255) NOT NULL,
      city VARCHAR(255),
      locality VARCHAR(255),
      "assignedBy" INTEGER,
      "assignedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
      "unassignedAt" TIMESTAMP WITH TIME ZONE,
      "isActive" BOOLEAN NOT NULL DEFAULT true,
      notes TEXT,
      "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
      "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS sales_property_assignments (
      id SERIAL PRIMARY KEY,
      "propertyId" INTEGER NOT NULL,
      "assigneeUserId" INTEGER NOT NULL,
      "assignedBy" INTEGER,
      "assignedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
      "unassignedAt" TIMESTAMP WITH TIME ZONE,
      "isActive" BOOLEAN NOT NULL DEFAULT true,
      notes TEXT,
      "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
      "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS sales_venture_assignments (
      id SERIAL PRIMARY KEY,
      "ventureRef" VARCHAR(255) NOT NULL,
      "ventureName" VARCHAR(255) NOT NULL,
      "ventureCode" VARCHAR(255),
      state VARCHAR(255),
      city VARCHAR(255),
      locality VARCHAR(255),
      "assigneeUserId" INTEGER NOT NULL,
      "assignedBy" INTEGER,
      "assignedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
      "unassignedAt" TIMESTAMP WITH TIME ZONE,
      "isActive" BOOLEAN NOT NULL DEFAULT true,
      notes TEXT,
      "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
      "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS company_ventures (
      id SERIAL PRIMARY KEY,
      "refId" VARCHAR(255) NOT NULL UNIQUE,
      name VARCHAR(255) NOT NULL,
      code VARCHAR(255),
      state VARCHAR(255) NOT NULL,
      district VARCHAR(255),
      city VARCHAR(255),
      locality VARCHAR(255),
      "propertyType" VARCHAR(255),
      "basePrice" DECIMAL(15,2),
      "currentPrice" DECIMAL(15,2),
      "isActive" BOOLEAN NOT NULL DEFAULT true,
      metadata JSONB DEFAULT '{}'::jsonb,
      "createdBy" INTEGER,
      "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
      "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
    );
  `);
}

async function migrateMarketplaceTables() {
  const alterations = [
    ['PropertyEnquiries', `ALTER TABLE "PropertyEnquiries" ADD COLUMN IF NOT EXISTS "alternateMobile" VARCHAR(32)`],
    ['PropertyEnquiries', `ALTER TABLE "PropertyEnquiries" ADD COLUMN IF NOT EXISTS state VARCHAR(64)`],
    ['PropertyEnquiries', `ALTER TABLE "PropertyEnquiries" ADD COLUMN IF NOT EXISTS "customerUserId" INTEGER`],
    ['PropertyEnquiries', `ALTER TABLE "PropertyEnquiries" ADD COLUMN IF NOT EXISTS purpose VARCHAR(32)`],
    ['PropertyEnquiries', `ALTER TABLE "PropertyEnquiries" ADD COLUMN IF NOT EXISTS "needSiteVisit" BOOLEAN DEFAULT false`],
    ['PropertyEnquiries', `ALTER TABLE "PropertyEnquiries" ADD COLUMN IF NOT EXISTS "preferredSiteVisitDate" DATE`],
    ['PropertyEnquiries', `ALTER TABLE "PropertyEnquiries" ADD COLUMN IF NOT EXISTS "preferredTime" VARCHAR(64)`],
    ['PropertyEnquiries', `ALTER TABLE "PropertyEnquiries" ADD COLUMN IF NOT EXISTS "additionalNotes" TEXT`],
    ['PropertyEnquiries', `ALTER TABLE "PropertyEnquiries" ADD COLUMN IF NOT EXISTS "assignmentSource" VARCHAR(64)`],
    ['PropertyEnquiries', `ALTER TABLE "PropertyEnquiries" ADD COLUMN IF NOT EXISTS "deletedAt" TIMESTAMP WITH TIME ZONE`],
    ['Bookings', `ALTER TABLE "Bookings" ADD COLUMN IF NOT EXISTS "customerUserId" INTEGER`],
    ['Properties', `ALTER TABLE "Properties" ADD COLUMN IF NOT EXISTS "listingPurpose" VARCHAR(64)`],
    ['Properties', `ALTER TABLE "Properties" ADD COLUMN IF NOT EXISTS "possessionStatus" VARCHAR(64)`],
    ['Properties', `ALTER TABLE "Properties" ADD COLUMN IF NOT EXISTS "propertyListedBy" VARCHAR(64)`],
    ['Properties', `ALTER TABLE "Properties" ADD COLUMN IF NOT EXISTS "builderId" INTEGER`],
    ['Properties', `ALTER TABLE "Properties" ADD COLUMN IF NOT EXISTS "listedByName" VARCHAR(255)`],
    ['partner_meetings', `ALTER TABLE partner_meetings ADD COLUMN IF NOT EXISTS "propertyEnquiryId" INTEGER`],
    ['partner_meetings', `ALTER TABLE partner_meetings ADD COLUMN IF NOT EXISTS "deletedAt" TIMESTAMP WITH TIME ZONE`],
  ];

  for (const [tableName, sql] of alterations) {
    await alterTableIfExists(tableName, sql);
  }

  await sequelize.query(`
    CREATE TABLE IF NOT EXISTS customer_wishlists (
      id SERIAL PRIMARY KEY,
      uuid UUID NOT NULL UNIQUE DEFAULT gen_random_uuid(),
      "customerUserId" INTEGER NOT NULL,
      "propertyId" INTEGER NOT NULL,
      notes TEXT,
      "deletedAt" TIMESTAMP WITH TIME ZONE,
      "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
      "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS customer_wishlists_customer_idx ON customer_wishlists ("customerUserId");
    CREATE INDEX IF NOT EXISTS customer_wishlists_property_idx ON customer_wishlists ("propertyId");
    CREATE TABLE IF NOT EXISTS site_visit_requests (
      id SERIAL PRIMARY KEY,
      uuid UUID NOT NULL UNIQUE DEFAULT gen_random_uuid(),
      "partnerMeetingId" INTEGER NOT NULL UNIQUE,
      "propertyEnquiryId" INTEGER,
      "propertyId" INTEGER,
      "customerUserId" INTEGER,
      "assigneeUserId" INTEGER,
      "customerName" VARCHAR(255) NOT NULL,
      "customerMobile" VARCHAR(32),
      "customerEmail" VARCHAR(255),
      "preferredDate" DATE,
      "preferredTime" VARCHAR(64),
      "customerNotes" TEXT,
      "workflowStatus" VARCHAR(32) NOT NULL DEFAULT 'REQUESTED',
      "visitOutcome" VARCHAR(32),
      "outcomeRemarks" TEXT,
      "nextFollowUpDate" DATE,
      "nextMeetingDate" DATE,
      "createdBy" INTEGER,
      "deletedAt" TIMESTAMP WITH TIME ZONE,
      "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
      "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS site_visit_vehicle_requests (
      id SERIAL PRIMARY KEY,
      uuid UUID NOT NULL UNIQUE DEFAULT gen_random_uuid(),
      "siteVisitRequestId" INTEGER NOT NULL,
      "visitDate" DATE NOT NULL,
      "visitTime" VARCHAR(64) NOT NULL,
      "pickupLocation" VARCHAR(255),
      "pickupAddress" TEXT,
      "propertyLocation" VARCHAR(255),
      "numberOfVisitors" INTEGER DEFAULT 1,
      "specialInstructions" TEXT,
      remarks TEXT,
      status VARCHAR(32) NOT NULL DEFAULT 'PENDING',
      "requestedByUserId" INTEGER,
      "reviewedByUserId" INTEGER,
      "reviewedAt" TIMESTAMP WITH TIME ZONE,
      "rejectionReason" TEXT,
      "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
      "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS site_visit_assignments (
      id SERIAL PRIMARY KEY,
      uuid UUID NOT NULL UNIQUE DEFAULT gen_random_uuid(),
      "siteVisitRequestId" INTEGER NOT NULL,
      "vehicleRequestId" INTEGER,
      "vehicleName" VARCHAR(255),
      "vehicleNumber" VARCHAR(64),
      "driverName" VARCHAR(255),
      "driverMobile" VARCHAR(32),
      "pickupTime" VARCHAR(64),
      "pickupLocation" VARCHAR(255),
      destination VARCHAR(255),
      "meetingPoint" VARCHAR(255),
      "additionalNotes" TEXT,
      "assignedByUserId" INTEGER,
      "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
      "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS site_visit_status_history (
      id SERIAL PRIMARY KEY,
      "siteVisitRequestId" INTEGER NOT NULL,
      "fromStatus" VARCHAR(32),
      "toStatus" VARCHAR(32) NOT NULL,
      "changedByUserId" INTEGER,
      notes TEXT,
      "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
      "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS site_visit_notes (
      id SERIAL PRIMARY KEY,
      "siteVisitRequestId" INTEGER NOT NULL,
      "authorUserId" INTEGER,
      content TEXT NOT NULL,
      "noteType" VARCHAR(64) DEFAULT 'GENERAL',
      "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
      "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS site_visit_requests_meeting_idx ON site_visit_requests ("partnerMeetingId");
    CREATE INDEX IF NOT EXISTS site_visit_vehicle_requests_visit_idx ON site_visit_vehicle_requests ("siteVisitRequestId");
  `);
}

async function cleanupSiteVisitWorkflowEnums() {
  await sequelize.query(`
    DO $$
    BEGIN
      IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'site_visit_requests'
          AND column_name = 'workflowStatus'
          AND data_type = 'character varying'
      ) THEN
        DROP TYPE IF EXISTS "enum_site_visit_requests_workflowStatus";
      END IF;

      IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'site_visit_requests'
          AND column_name = 'visitOutcome'
          AND data_type = 'character varying'
      ) THEN
        DROP TYPE IF EXISTS "enum_site_visit_requests_visitOutcome";
      END IF;

      IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'site_visit_vehicle_requests'
          AND column_name = 'status'
          AND data_type = 'character varying'
      ) THEN
        DROP TYPE IF EXISTS "enum_site_visit_vehicle_requests_status";
      END IF;
    END $$;
  `);
}

async function migrateBusinessAlertCenterTables() {
  if (!(await tableExists('Users'))) {
    console.warn('[startup] Users missing; skipping business alert center tables.');
    return;
  }

  await sequelize.query(`
    CREATE TABLE IF NOT EXISTS user_alert_states (
      id SERIAL PRIMARY KEY,
      "userId" INTEGER NOT NULL REFERENCES "Users"(id) ON DELETE CASCADE,
      "alertKey" VARCHAR(128) NOT NULL,
      "notificationId" INTEGER${(await tableExists('partner_notifications')) ? ' REFERENCES partner_notifications(id) ON DELETE SET NULL' : ''},
      "snoozedUntil" TIMESTAMP WITH TIME ZONE,
      "dismissedAt" TIMESTAMP WITH TIME ZONE,
      "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
      "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
      UNIQUE("userId", "alertKey")
    );
    CREATE INDEX IF NOT EXISTS user_alert_states_user_snooze_idx
      ON user_alert_states ("userId", "snoozedUntil");

    CREATE TABLE IF NOT EXISTS user_action_history (
      id SERIAL PRIMARY KEY,
      "userId" INTEGER NOT NULL REFERENCES "Users"(id) ON DELETE CASCADE,
      "alertKey" VARCHAR(128) NOT NULL,
      category VARCHAR(64) NOT NULL,
      "actionType" VARCHAR(32) NOT NULL,
      title VARCHAR(255),
      "notificationId" INTEGER,
      metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
      "snoozedUntil" TIMESTAMP WITH TIME ZONE,
      "completedBy" INTEGER REFERENCES "Users"(id) ON DELETE SET NULL,
      "completedAt" TIMESTAMP WITH TIME ZONE,
      "dismissedAt" TIMESTAMP WITH TIME ZONE,
      "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS user_action_history_user_created_idx
      ON user_action_history ("userId", "createdAt" DESC);
    CREATE INDEX IF NOT EXISTS user_action_history_alert_key_idx
      ON user_action_history ("userId", "alertKey");
  `);
}

async function migrateMeetingManagementTables() {
  if (!(await tableExists('partner_meetings')) || !(await tableExists('Users'))) {
    console.warn('[startup] partner_meetings/Users missing; skipping meeting management patches.');
    return;
  }

  const notificationFk = (await tableExists('partner_notifications'))
    ? ' REFERENCES partner_notifications(id) ON DELETE SET NULL'
    : '';

  await sequelize.query(`
    CREATE TABLE IF NOT EXISTS partner_meeting_participants (
      id SERIAL PRIMARY KEY,
      "meetingId" INTEGER NOT NULL REFERENCES partner_meetings(id) ON DELETE CASCADE,
      "userId" INTEGER NOT NULL REFERENCES "Users"(id),
      role VARCHAR(64) NOT NULL,
      "popupSnoozedUntil" TIMESTAMP WITH TIME ZONE,
      "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
      "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
      UNIQUE("meetingId", "userId")
    );

    CREATE TABLE IF NOT EXISTS partner_meeting_reminder_logs (
      id SERIAL PRIMARY KEY,
      "meetingId" INTEGER NOT NULL REFERENCES partner_meetings(id) ON DELETE CASCADE,
      "recipientId" INTEGER NOT NULL,
      "recipientRole" VARCHAR(64) NOT NULL,
      "reminderStage" VARCHAR(32) NOT NULL,
      "notificationId" INTEGER${notificationFk},
      "sentAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
      UNIQUE("meetingId", "recipientId", "reminderStage")
    );

    ALTER TABLE partner_meetings ADD COLUMN IF NOT EXISTS agenda TEXT;
    ALTER TABLE partner_meetings ADD COLUMN IF NOT EXISTS outcome VARCHAR(64);
    ALTER TABLE partner_meetings ADD COLUMN IF NOT EXISTS "outcomeNotes" TEXT;
    ALTER TABLE partner_meetings ADD COLUMN IF NOT EXISTS "sendEmail" BOOLEAN NOT NULL DEFAULT false;
    ALTER TABLE partner_meetings ADD COLUMN IF NOT EXISTS "sendWhatsApp" BOOLEAN NOT NULL DEFAULT false;
    ALTER TABLE partner_meetings ADD COLUMN IF NOT EXISTS "notifyInApp" BOOLEAN NOT NULL DEFAULT true;
    ALTER TABLE partner_meetings ADD COLUMN IF NOT EXISTS "reminderStages" JSONB NOT NULL DEFAULT '["1_DAY_BEFORE","1_HOUR_BEFORE","30_MIN_BEFORE","10_MIN_BEFORE","AT_TIME","OVERDUE"]'::jsonb;
    ALTER TABLE partner_meetings ADD COLUMN IF NOT EXISTS "scheduledAt" TIMESTAMP WITH TIME ZONE;
  `);

  if (await columnExists('partner_meetings', 'assigneeUserId')) {
    await sequelize.query(`
      INSERT INTO partner_meeting_participants ("meetingId", "userId", role, "createdAt", "updatedAt")
      SELECT m.id, m."assigneeUserId", u.role::text, NOW(), NOW()
      FROM partner_meetings m
      INNER JOIN "Users" u ON u.id = m."assigneeUserId"
      WHERE m."assigneeUserId" IS NOT NULL
      ON CONFLICT ("meetingId", "userId") DO NOTHING;
    `);
  }
}

async function migrateWebsiteCmsTables() {
  await sequelize.query(`
    CREATE TABLE IF NOT EXISTS website_about (
      id SERIAL PRIMARY KEY,
      uuid UUID NOT NULL DEFAULT gen_random_uuid() UNIQUE,
      "companyImage" VARCHAR(255),
      "smallHeading" VARCHAR(255),
      "mainHeading" VARCHAR(255),
      "descriptionParagraph1" TEXT,
      "descriptionParagraph2" TEXT,
      "descriptionParagraph3" TEXT,
      "experienceNumber" VARCHAR(32) DEFAULT '15',
      "experienceSuffix" VARCHAR(16) DEFAULT '+',
      "experienceLabel" VARCHAR(255) DEFAULT 'Years of Excellence',
      status VARCHAR(32) NOT NULL DEFAULT 'ACTIVE',
      "createdBy" INTEGER,
      "updatedBy" INTEGER,
      "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      "deletedAt" TIMESTAMPTZ
    );

    CREATE TABLE IF NOT EXISTS website_company_highlights (
      id SERIAL PRIMARY KEY,
      uuid UUID NOT NULL DEFAULT gen_random_uuid() UNIQUE,
      title VARCHAR(255) NOT NULL,
      "displayOrder" INTEGER NOT NULL DEFAULT 0,
      status VARCHAR(32) NOT NULL DEFAULT 'ACTIVE',
      "createdBy" INTEGER,
      "updatedBy" INTEGER,
      "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      "deletedAt" TIMESTAMPTZ
    );

    CREATE TABLE IF NOT EXISTS website_statistics (
      id SERIAL PRIMARY KEY,
      uuid UUID NOT NULL DEFAULT gen_random_uuid() UNIQUE,
      icon VARCHAR(255),
      number VARCHAR(64) NOT NULL DEFAULT '0',
      suffix VARCHAR(16) DEFAULT '+',
      title VARCHAR(255) NOT NULL,
      description TEXT,
      "displayOrder" INTEGER NOT NULL DEFAULT 0,
      status VARCHAR(32) NOT NULL DEFAULT 'ACTIVE',
      "websiteVisible" BOOLEAN NOT NULL DEFAULT TRUE,
      "createdBy" INTEGER,
      "updatedBy" INTEGER,
      "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      "deletedAt" TIMESTAMPTZ
    );

    CREATE TABLE IF NOT EXISTS website_testimonials (
      id SERIAL PRIMARY KEY,
      uuid UUID NOT NULL DEFAULT gen_random_uuid() UNIQUE,
      "customerImage" VARCHAR(255),
      "customerName" VARCHAR(255) NOT NULL,
      city VARCHAR(255),
      state VARCHAR(255),
      rating INTEGER NOT NULL DEFAULT 5,
      "customerType" VARCHAR(32) NOT NULL DEFAULT 'BUYER',
      testimonial TEXT NOT NULL,
      "propertyPurchased" VARCHAR(255),
      "displayOrder" INTEGER NOT NULL DEFAULT 0,
      featured BOOLEAN NOT NULL DEFAULT FALSE,
      status VARCHAR(32) NOT NULL DEFAULT 'ACTIVE',
      "websiteVisible" BOOLEAN NOT NULL DEFAULT TRUE,
      "createdBy" INTEGER,
      "updatedBy" INTEGER,
      "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      "deletedAt" TIMESTAMPTZ
    );
  `);
}

async function ensureDefaultAdmin() {
  if (!(await tableExists('Users'))) {
    console.warn('[startup] Users table missing; cannot ensure default admin.');
    return;
  }

  const adminEmail = process.env.ADMIN_EMAIL || 'admin@meritrealsolutions.com';
  const existing = await User.findOne({ where: { role: ROLES.ADMIN } });
  if (existing) return;

  await User.create({
    name: 'System Admin',
    email: adminEmail,
    username: 'admin',
    mobile: '9999999999',
    password: process.env.ADMIN_PASSWORD || 'Admin@123',
    role: ROLES.ADMIN,
    status: 'ACTIVE',
    mustChangePassword: true,
  });
  console.log(`[startup] Default admin created (${adminEmail}). Change password after first login.`);
}

async function migrateSalesCrmPlotTables() {
  await alterTableIfExists('partner_leads', `ALTER TABLE partner_leads ADD COLUMN IF NOT EXISTS "layoutRef" VARCHAR(255)`);
  await alterTableIfExists('partner_leads', `ALTER TABLE partner_leads ADD COLUMN IF NOT EXISTS "layoutName" VARCHAR(255)`);
  await alterTableIfExists('partner_leads', `ALTER TABLE partner_leads ADD COLUMN IF NOT EXISTS "plotRef" VARCHAR(255)`);
  await alterTableIfExists('partner_leads', `ALTER TABLE partner_leads ADD COLUMN IF NOT EXISTS "plotNumber" VARCHAR(64)`);
  await alterTableIfExists('partner_followups', `ALTER TABLE partner_followups ADD COLUMN IF NOT EXISTS channel VARCHAR(32) DEFAULT 'CALL'`);
}

async function migrateAgentPortalTables() {
  if (!(await tableExists('Users'))) {
    console.warn('[startup] Users table missing; skipping agent portal patches.');
    return;
  }

  await sequelize.query(`
    ALTER TABLE "Users" ADD COLUMN IF NOT EXISTS "agencyName" VARCHAR(255);
    ALTER TABLE "Users" ADD COLUMN IF NOT EXISTS "gstNumber" VARCHAR(32);
    ALTER TABLE "Users" ADD COLUMN IF NOT EXISTS "reraNumber" VARCHAR(64);
    ALTER TABLE "Users" ADD COLUMN IF NOT EXISTS "bankAccountNumber" VARCHAR(64);
    ALTER TABLE "Users" ADD COLUMN IF NOT EXISTS "bankIfsc" VARCHAR(32);
    ALTER TABLE "Users" ADD COLUMN IF NOT EXISTS "bankName" VARCHAR(255);
    ALTER TABLE "Users" ADD COLUMN IF NOT EXISTS "bankAccountHolder" VARCHAR(255);
    ALTER TABLE "Users" ADD COLUMN IF NOT EXISTS "agentApprovedAt" TIMESTAMP WITH TIME ZONE;
    ALTER TABLE "Users" ADD COLUMN IF NOT EXISTS "agentApprovedBy" INTEGER;
  `);
}

async function migrateFinanceRegistrationTables() {
  await alterTableIfExists('Bookings', `ALTER TABLE "Bookings" ADD COLUMN IF NOT EXISTS "discountAmount" DECIMAL(15,2) DEFAULT 0`);
  await alterTableIfExists('Bookings', `ALTER TABLE "Bookings" ADD COLUMN IF NOT EXISTS "lateFeeAmount" DECIMAL(15,2) DEFAULT 0`);
  await alterTableIfExists('Bookings', `ALTER TABLE "Bookings" ADD COLUMN IF NOT EXISTS "registrationCharges" DECIMAL(15,2) DEFAULT 0`);
  await alterTableIfExists('Bookings', `ALTER TABLE "Bookings" ADD COLUMN IF NOT EXISTS "stampDuty" DECIMAL(15,2) DEFAULT 0`);

  await alterTableIfExists('Payments', `ALTER TABLE "Payments" ADD COLUMN IF NOT EXISTS metadata JSONB DEFAULT '{}'::jsonb`);
  await alterTableIfExists('Payments', `ALTER TABLE "Payments" ADD COLUMN IF NOT EXISTS "receiptType" VARCHAR(32)`);
  await alterTableIfExists('Payments', `ALTER TABLE "Payments" ADD COLUMN IF NOT EXISTS "deletedAt" TIMESTAMP WITH TIME ZONE`);
  await alterTableIfExists('Payments', `ALTER TABLE "Payments" ADD COLUMN IF NOT EXISTS "deletedByUserId" INTEGER`);

  await alterTableIfExists('sale_legal_documents', `ALTER TABLE sale_legal_documents ADD COLUMN IF NOT EXISTS version INTEGER DEFAULT 1`);
  await alterTableIfExists('sale_legal_documents', `ALTER TABLE sale_legal_documents ADD COLUMN IF NOT EXISTS "previousDocumentId" INTEGER`);
  await alterTableIfExists('sale_legal_documents', `ALTER TABLE sale_legal_documents ADD COLUMN IF NOT EXISTS "deletedAt" TIMESTAMP WITH TIME ZONE`);

  await sequelize.query(`
    CREATE TABLE IF NOT EXISTS plot_registrations (
      id SERIAL PRIMARY KEY,
      uuid UUID NOT NULL UNIQUE DEFAULT gen_random_uuid(),
      "registrationNumber" VARCHAR(64) NOT NULL UNIQUE,
      "bookingId" INTEGER NOT NULL,
      "customerUserId" INTEGER,
      "customerName" VARCHAR(255),
      mobile VARCHAR(32),
      "ventureRef" VARCHAR(255),
      "ventureName" VARCHAR(255),
      "layoutRef" VARCHAR(255),
      "layoutName" VARCHAR(255),
      "plotRef" VARCHAR(255),
      "plotNumber" VARCHAR(64),
      "registrationDate" DATE,
      "scheduledAt" TIMESTAMP WITH TIME ZONE,
      "registrationOffice" VARCHAR(255),
      "executiveUserId" INTEGER,
      "registrationCharges" DECIMAL(15,2) NOT NULL DEFAULT 0,
      "stampDuty" DECIMAL(15,2) NOT NULL DEFAULT 0,
      status VARCHAR(32) NOT NULL DEFAULT 'PENDING',
      remarks TEXT,
      metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
      "createdByUserId" INTEGER,
      "updatedByUserId" INTEGER,
      "deletedAt" TIMESTAMP WITH TIME ZONE,
      "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
      "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS plot_registrations_booking_idx ON plot_registrations ("bookingId");
    CREATE INDEX IF NOT EXISTS plot_registrations_status_idx ON plot_registrations (status);
    CREATE UNIQUE INDEX IF NOT EXISTS plot_registrations_booking_active_uidx
      ON plot_registrations ("bookingId")
      WHERE "deletedAt" IS NULL;

    CREATE TABLE IF NOT EXISTS booking_installments (
      id SERIAL PRIMARY KEY,
      uuid UUID NOT NULL UNIQUE DEFAULT gen_random_uuid(),
      "bookingId" INTEGER NOT NULL,
      "installmentNumber" INTEGER NOT NULL,
      "dueDate" DATE,
      amount DECIMAL(15,2) NOT NULL DEFAULT 0,
      "paidAmount" DECIMAL(15,2) NOT NULL DEFAULT 0,
      "pendingAmount" DECIMAL(15,2) NOT NULL DEFAULT 0,
      "paidDate" TIMESTAMP WITH TIME ZONE,
      "paymentMethod" VARCHAR(64),
      "receiptNumber" VARCHAR(64),
      "paymentId" INTEGER,
      status VARCHAR(32) NOT NULL DEFAULT 'PENDING',
      remarks TEXT,
      metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
      "createdByUserId" INTEGER,
      "updatedByUserId" INTEGER,
      "deletedAt" TIMESTAMP WITH TIME ZONE,
      "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
      "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS booking_installments_booking_idx ON booking_installments ("bookingId");
    CREATE INDEX IF NOT EXISTS booking_installments_status_idx ON booking_installments (status);
    CREATE UNIQUE INDEX IF NOT EXISTS booking_installments_booking_number_uidx
      ON booking_installments ("bookingId", "installmentNumber")
      WHERE "deletedAt" IS NULL;
  `);
}

/**
 * Phase 1 Venture redesign — additive columns only (never drop legacy columns).
 * Old clients keep using code/propertyType/locality/basePrice/currentPrice/isActive.
 */
async function migrateVentureModuleV2() {
  if (!(await tableExists('company_ventures'))) {
    console.warn('[startup] company_ventures missing; skipping venture v2 columns.');
    return;
  }

  await sequelize.query(`
    ALTER TABLE company_ventures ADD COLUMN IF NOT EXISTS country VARCHAR(64) DEFAULT 'India';
    ALTER TABLE company_ventures ADD COLUMN IF NOT EXISTS address TEXT;
    ALTER TABLE company_ventures ADD COLUMN IF NOT EXISTS landmark VARCHAR(255);
    ALTER TABLE company_ventures ADD COLUMN IF NOT EXISTS "mapUrl" TEXT;
    ALTER TABLE company_ventures ADD COLUMN IF NOT EXISTS latitude VARCHAR(64);
    ALTER TABLE company_ventures ADD COLUMN IF NOT EXISTS longitude VARCHAR(64);
    ALTER TABLE company_ventures ADD COLUMN IF NOT EXISTS "launchDate" DATE;
    ALTER TABLE company_ventures ADD COLUMN IF NOT EXISTS "possessionDate" DATE;
    ALTER TABLE company_ventures ADD COLUMN IF NOT EXISTS "shortDescription" TEXT;
    ALTER TABLE company_ventures ADD COLUMN IF NOT EXISTS "detailedDescription" TEXT;
    ALTER TABLE company_ventures ADD COLUMN IF NOT EXISTS "pricePerSqYard" DECIMAL(15,2);
    ALTER TABLE company_ventures ADD COLUMN IF NOT EXISTS "registrationCharges" DECIMAL(15,2);
    ALTER TABLE company_ventures ADD COLUMN IF NOT EXISTS "maintenanceCharges" DECIMAL(15,2);
    ALTER TABLE company_ventures ADD COLUMN IF NOT EXISTS "priceVisibility" VARCHAR(32) DEFAULT 'PUBLIC';
    ALTER TABLE company_ventures ADD COLUMN IF NOT EXISTS "lifecycleStatus" VARCHAR(32) DEFAULT 'Draft';
    ALTER TABLE company_ventures ADD COLUMN IF NOT EXISTS "publishStatus" VARCHAR(32) DEFAULT 'DRAFT';
    ALTER TABLE company_ventures ADD COLUMN IF NOT EXISTS featured BOOLEAN DEFAULT false;
    ALTER TABLE company_ventures ADD COLUMN IF NOT EXISTS "showOnWebsite" BOOLEAN DEFAULT true;
    ALTER TABLE company_ventures ADD COLUMN IF NOT EXISTS "displayOrder" INTEGER DEFAULT 0;
    ALTER TABLE company_ventures ADD COLUMN IF NOT EXISTS slug VARCHAR(255);
    ALTER TABLE company_ventures ADD COLUMN IF NOT EXISTS "metaTitle" VARCHAR(255);
    ALTER TABLE company_ventures ADD COLUMN IF NOT EXISTS "metaDescription" TEXT;
    ALTER TABLE company_ventures ADD COLUMN IF NOT EXISTS keywords TEXT;
    ALTER TABLE company_ventures ADD COLUMN IF NOT EXISTS banner VARCHAR(512);
    ALTER TABLE company_ventures ADD COLUMN IF NOT EXISTS cover VARCHAR(512);
    ALTER TABLE company_ventures ADD COLUMN IF NOT EXISTS brochure VARCHAR(512);
    ALTER TABLE company_ventures ADD COLUMN IF NOT EXISTS "introVideo" VARCHAR(512);
    CREATE INDEX IF NOT EXISTS company_ventures_slug_idx ON company_ventures (slug);
    CREATE INDEX IF NOT EXISTS company_ventures_show_website_idx ON company_ventures ("showOnWebsite", "displayOrder");
    CREATE INDEX IF NOT EXISTS company_ventures_publish_idx ON company_ventures ("publishStatus", "isActive");
  `);

  // Soft-map legacy metadata into new columns where empty (no data loss).
  await sequelize.query(`
    UPDATE company_ventures
    SET
      "shortDescription" = COALESCE("shortDescription", metadata->>'shortDescription'),
      "detailedDescription" = COALESCE("detailedDescription", metadata->>'description', metadata->>'detailedDescription'),
      "pricePerSqYard" = COALESCE(
        "pricePerSqYard",
        NULLIF(metadata->>'pricePerSqYard', '')::DECIMAL,
        "currentPrice",
        "basePrice"
      ),
      "registrationCharges" = COALESCE(
        "registrationCharges",
        NULLIF(metadata->>'registrationCharges', '')::DECIMAL
      ),
      "maintenanceCharges" = COALESCE(
        "maintenanceCharges",
        NULLIF(metadata->>'maintenanceCharges', '')::DECIMAL,
        NULLIF(metadata->>'developmentCharges', '')::DECIMAL
      ),
      "lifecycleStatus" = COALESCE("lifecycleStatus", metadata->>'status', CASE WHEN "isActive" THEN 'Active' ELSE 'Inactive' END),
      "publishStatus" = COALESCE(
        "publishStatus",
        CASE
          WHEN COALESCE(metadata->>'showOnWebsite', 'true') = 'false' THEN 'UNPUBLISHED'
          WHEN COALESCE(metadata->>'status', 'Draft') = 'Draft' THEN 'DRAFT'
          ELSE 'PUBLISHED'
        END
      ),
      "showOnWebsite" = COALESCE(
        "showOnWebsite",
        CASE WHEN COALESCE(metadata->>'showOnWebsite', 'true') = 'false' THEN false ELSE true END
      ),
      slug = COALESCE(slug, metadata->>'slug', "refId"),
      "metaTitle" = COALESCE("metaTitle", metadata->>'metaTitle'),
      "metaDescription" = COALESCE("metaDescription", metadata->>'metaDescription'),
      keywords = COALESCE(keywords, metadata->>'keywords'),
      banner = COALESCE(banner, metadata->>'banner'),
      cover = COALESCE(cover, metadata->>'cover', metadata->>'thumbnail'),
      brochure = COALESCE(brochure, metadata->>'brochure'),
      "introVideo" = COALESCE("introVideo", metadata->>'introVideo'),
      "mapUrl" = COALESCE("mapUrl", metadata->>'mapUrl'),
      latitude = COALESCE(latitude, metadata->>'latitude'),
      longitude = COALESCE(longitude, metadata->>'longitude'),
      country = COALESCE(NULLIF(country, ''), metadata->>'country', 'India'),
      address = COALESCE(address, metadata->>'address'),
      landmark = COALESCE(landmark, metadata->>'landmark'),
      "possessionDate" = COALESCE(
        "possessionDate",
        NULLIF(metadata->>'possessionDate', '')::DATE
      ),
      "launchDate" = COALESCE(
        "launchDate",
        NULLIF(metadata->>'launchDate', '')::DATE
      )
    WHERE metadata IS NOT NULL;
  `).catch((error) => {
    console.warn('[startup] Venture soft-map skipped:', error.message);
  });
}

/**
 * Phase 2 Layout module — additive columns + soft-map.
 * Preserves `configuration` JSONB; dual-write/read lands in later milestones.
 */
async function migrateLayoutModuleV2() {
  if (!(await tableExists('plot_layout_configurations'))) {
    console.warn('[startup] plot_layout_configurations missing; skipping layout v2 columns.');
    return;
  }

  await sequelize.query(`
    ALTER TABLE plot_layout_configurations ADD COLUMN IF NOT EXISTS "layoutCode" VARCHAR(64);
    ALTER TABLE plot_layout_configurations ADD COLUMN IF NOT EXISTS "layoutNumber" VARCHAR(64);
    ALTER TABLE plot_layout_configurations ADD COLUMN IF NOT EXISTS "layoutType" VARCHAR(32) DEFAULT 'CUSTOM';
    ALTER TABLE plot_layout_configurations ADD COLUMN IF NOT EXISTS description TEXT;
    ALTER TABLE plot_layout_configurations ADD COLUMN IF NOT EXISTS "displayOrder" INTEGER DEFAULT 0;
    ALTER TABLE plot_layout_configurations ADD COLUMN IF NOT EXISTS "lifecycleStatus" VARCHAR(32);
    ALTER TABLE plot_layout_configurations ADD COLUMN IF NOT EXISTS version INTEGER DEFAULT 1;
    ALTER TABLE plot_layout_configurations ADD COLUMN IF NOT EXISTS revision INTEGER DEFAULT 0;
    ALTER TABLE plot_layout_configurations ADD COLUMN IF NOT EXISTS "parentLayoutRef" VARCHAR(128);
    ALTER TABLE plot_layout_configurations ADD COLUMN IF NOT EXISTS "createdFrom" VARCHAR(32) DEFAULT 'MANUAL';
    ALTER TABLE plot_layout_configurations ADD COLUMN IF NOT EXISTS "isLocked" BOOLEAN DEFAULT false;
    ALTER TABLE plot_layout_configurations ADD COLUMN IF NOT EXISTS "lockedAt" TIMESTAMP WITH TIME ZONE;
    ALTER TABLE plot_layout_configurations ADD COLUMN IF NOT EXISTS "lockedReason" VARCHAR(255);
    ALTER TABLE plot_layout_configurations ADD COLUMN IF NOT EXISTS "lockedBy" INTEGER;
    ALTER TABLE plot_layout_configurations ADD COLUMN IF NOT EXISTS "canvasWidth" INTEGER;
    ALTER TABLE plot_layout_configurations ADD COLUMN IF NOT EXISTS "canvasHeight" INTEGER;
    ALTER TABLE plot_layout_configurations ADD COLUMN IF NOT EXISTS "defaultZoom" DECIMAL(8,4);
    ALTER TABLE plot_layout_configurations ADD COLUMN IF NOT EXISTS "minZoom" DECIMAL(8,4);
    ALTER TABLE plot_layout_configurations ADD COLUMN IF NOT EXISTS "maxZoom" DECIMAL(8,4);
    ALTER TABLE plot_layout_configurations ADD COLUMN IF NOT EXISTS "backgroundType" VARCHAR(32) DEFAULT 'NONE';
    ALTER TABLE plot_layout_configurations ADD COLUMN IF NOT EXISTS "backgroundFile" VARCHAR(512);
    ALTER TABLE plot_layout_configurations ADD COLUMN IF NOT EXISTS thumbnail VARCHAR(512);
    ALTER TABLE plot_layout_configurations ADD COLUMN IF NOT EXISTS "northDirection" DECIMAL(8,4);
    ALTER TABLE plot_layout_configurations ADD COLUMN IF NOT EXISTS "coordinateSystem" VARCHAR(64) DEFAULT 'WGS84';
    ALTER TABLE plot_layout_configurations ADD COLUMN IF NOT EXISTS rotation DECIMAL(10,4) DEFAULT 0;
    ALTER TABLE plot_layout_configurations ADD COLUMN IF NOT EXISTS scale DECIMAL(16,6);
    ALTER TABLE plot_layout_configurations ADD COLUMN IF NOT EXISTS viewport JSONB;
    ALTER TABLE plot_layout_configurations ADD COLUMN IF NOT EXISTS layers JSONB;
    ALTER TABLE plot_layout_configurations ADD COLUMN IF NOT EXISTS backgrounds JSONB;
    ALTER TABLE plot_layout_configurations ADD COLUMN IF NOT EXISTS "engineMode" VARCHAR(32) DEFAULT 'LEAFLET';
    ALTER TABLE plot_layout_configurations ADD COLUMN IF NOT EXISTS "generationConfig" JSONB;
    ALTER TABLE plot_layout_configurations ADD COLUMN IF NOT EXISTS "renderConfig" JSONB;
    ALTER TABLE plot_layout_configurations ADD COLUMN IF NOT EXISTS "editorConfig" JSONB;
    ALTER TABLE plot_layout_configurations ADD COLUMN IF NOT EXISTS "legacyConfig" JSONB;
    ALTER TABLE plot_layout_configurations ADD COLUMN IF NOT EXISTS "masterPlanPdf" VARCHAR(512);
    ALTER TABLE plot_layout_configurations ADD COLUMN IF NOT EXISTS "masterPlanImage" VARCHAR(512);
    ALTER TABLE plot_layout_configurations ADD COLUMN IF NOT EXISTS "websiteImage" VARCHAR(512);
    ALTER TABLE plot_layout_configurations ADD COLUMN IF NOT EXISTS "svgFile" VARCHAR(512);
    ALTER TABLE plot_layout_configurations ADD COLUMN IF NOT EXISTS "cadExport" VARCHAR(512);
    ALTER TABLE plot_layout_configurations ADD COLUMN IF NOT EXISTS "approvedBy" INTEGER;
    ALTER TABLE plot_layout_configurations ADD COLUMN IF NOT EXISTS "approvedAt" TIMESTAMP WITH TIME ZONE;
    ALTER TABLE plot_layout_configurations ADD COLUMN IF NOT EXISTS "lastGeneratedBy" INTEGER;
    ALTER TABLE plot_layout_configurations ADD COLUMN IF NOT EXISTS "lastGeneratedAt" TIMESTAMP WITH TIME ZONE;
    ALTER TABLE plot_layout_configurations ADD COLUMN IF NOT EXISTS "lastPublishedBy" INTEGER;
    ALTER TABLE plot_layout_configurations ADD COLUMN IF NOT EXISTS "lastPublishedAt" TIMESTAMP WITH TIME ZONE;

    CREATE INDEX IF NOT EXISTS plot_layout_cfg_venture_display_idx
      ON plot_layout_configurations ("ventureRef", "displayOrder");
    CREATE INDEX IF NOT EXISTS plot_layout_cfg_lifecycle_idx
      ON plot_layout_configurations ("lifecycleStatus");
    CREATE INDEX IF NOT EXISTS plot_layout_cfg_parent_idx
      ON plot_layout_configurations ("parentLayoutRef");
    CREATE INDEX IF NOT EXISTS plot_layout_cfg_locked_idx
      ON plot_layout_configurations ("isLocked");
    CREATE INDEX IF NOT EXISTS plot_layout_cfg_engine_idx
      ON plot_layout_configurations ("engineMode");
  `);

  // Soft-map existing rows: preserve website visibility, Leaflet engine, legacy JSON.
  await sequelize.query(`
    UPDATE plot_layout_configurations
    SET
      "legacyConfig" = COALESCE("legacyConfig", configuration),
      "engineMode" = COALESCE(NULLIF("engineMode", ''), 'LEAFLET'),
      "coordinateSystem" = COALESCE(NULLIF("coordinateSystem", ''), 'WGS84'),
      "backgroundType" = COALESCE(NULLIF("backgroundType", ''), 'NONE'),
      "createdFrom" = COALESCE(NULLIF("createdFrom", ''), 'MANUAL'),
      version = COALESCE(version, 1),
      revision = COALESCE(revision, 0),
      "displayOrder" = COALESCE("displayOrder", 0),
      "isLocked" = COALESCE("isLocked", false),
      "layoutNumber" = COALESCE(
        NULLIF("layoutNumber", ''),
        NULLIF(configuration->>'phase', ''),
        NULLIF(configuration->'media'->>'phase', '')
      ),
      "layoutType" = COALESCE(
        NULLIF("layoutType", ''),
        CASE
          WHEN NULLIF(configuration->>'phase', '') IS NOT NULL THEN 'PHASE'
          ELSE 'CUSTOM'
        END
      ),
      thumbnail = COALESCE(
        NULLIF(thumbnail, ''),
        NULLIF(configuration->'media'->>'thumbnail', ''),
        NULLIF(configuration->>'thumbnail', ''),
        NULLIF(configuration->'media'->>'banner', '')
      ),
      "websiteImage" = COALESCE(
        NULLIF("websiteImage", ''),
        NULLIF(configuration->'media'->>'banner', ''),
        NULLIF(configuration->>'banner', '')
      ),
      "masterPlanImage" = COALESCE(
        NULLIF("masterPlanImage", ''),
        NULLIF(configuration->'media'->>'masterPlan', ''),
        NULLIF(configuration->>'masterPlan', ''),
        NULLIF(configuration->'media'->>'layoutPlan', '')
      ),
      "lifecycleStatus" = COALESCE(NULLIF("lifecycleStatus", ''), 'PUBLISHED'),
      "renderConfig" = COALESCE(
        "renderConfig",
        jsonb_build_object(
          'engineMode', 'LEAFLET',
          'showAmenities', true,
          'showLabels', true
        )
      )
    WHERE configuration IS NOT NULL OR "legacyConfig" IS NULL;
  `).catch((error) => {
    console.warn('[startup] Layout soft-map skipped:', error.message);
  });

  // Soft-map also for rows with empty/null configuration
  await sequelize.query(`
    UPDATE plot_layout_configurations
    SET
      "engineMode" = COALESCE(NULLIF("engineMode", ''), 'LEAFLET'),
      "lifecycleStatus" = COALESCE(NULLIF("lifecycleStatus", ''), 'PUBLISHED'),
      version = COALESCE(version, 1),
      revision = COALESCE(revision, 0),
      "displayOrder" = COALESCE("displayOrder", 0),
      "isLocked" = COALESCE("isLocked", false),
      "layoutType" = COALESCE(NULLIF("layoutType", ''), 'CUSTOM'),
      "createdFrom" = COALESCE(NULLIF("createdFrom", ''), 'MANUAL'),
      "coordinateSystem" = COALESCE(NULLIF("coordinateSystem", ''), 'WGS84'),
      "backgroundType" = COALESCE(NULLIF("backgroundType", ''), 'NONE')
    WHERE "engineMode" IS NULL
       OR "lifecycleStatus" IS NULL
       OR version IS NULL
       OR "layoutType" IS NULL;
  `).catch((error) => {
    console.warn('[startup] Layout default soft-map skipped:', error.message);
  });

  // Auto-lock layouts that already have sales activity (Reserved/Booked/Sold/Registered).
  if (await tableExists('plot_inventory_plots')) {
    await sequelize.query(`
      UPDATE plot_layout_configurations plc
      SET
        "isLocked" = true,
        "lockedAt" = COALESCE(plc."lockedAt", NOW()),
        "lockedReason" = COALESCE(plc."lockedReason", 'AUTO_SALES_STATE')
      WHERE COALESCE(plc."isLocked", false) = false
        AND EXISTS (
          SELECT 1
          FROM plot_inventory_plots p
          WHERE p."layoutRef" = plc."layoutRef"
            AND p.status IN ('Reserved', 'Booked', 'Sold', 'Registered')
        );
    `).catch((error) => {
      console.warn('[startup] Layout lock soft-map skipped:', error.message);
    });
  }
}

/**
 * Phase 3 Plot Module — Milestone 1 additive columns + support tables.
 * Preserves existing status ENUM and pricing columns; soft-maps new fields only.
 */
async function migratePlotModuleV1() {
  if (!(await tableExists('plot_inventory_plots'))) {
    console.warn('[startup] plot_inventory_plots missing; skipping plot module v1.');
    return;
  }

  await sequelize.query(`
    ALTER TABLE plot_inventory_plots ADD COLUMN IF NOT EXISTS "unitCode" VARCHAR(64);
    ALTER TABLE plot_inventory_plots ADD COLUMN IF NOT EXISTS "displayName" VARCHAR(255);
    ALTER TABLE plot_inventory_plots ADD COLUMN IF NOT EXISTS "propertyType" VARCHAR(32) DEFAULT 'RESIDENTIAL_PLOT';
    ALTER TABLE plot_inventory_plots ADD COLUMN IF NOT EXISTS "propertySubtype" VARCHAR(64);
    ALTER TABLE plot_inventory_plots ADD COLUMN IF NOT EXISTS "customTypeLabel" VARCHAR(128);
    ALTER TABLE plot_inventory_plots ADD COLUMN IF NOT EXISTS length DECIMAL(12,4);
    ALTER TABLE plot_inventory_plots ADD COLUMN IF NOT EXISTS width DECIMAL(12,4);
    ALTER TABLE plot_inventory_plots ADD COLUMN IF NOT EXISTS front DECIMAL(12,4);
    ALTER TABLE plot_inventory_plots ADD COLUMN IF NOT EXISTS back DECIMAL(12,4);
    ALTER TABLE plot_inventory_plots ADD COLUMN IF NOT EXISTS "left" DECIMAL(12,4);
    ALTER TABLE plot_inventory_plots ADD COLUMN IF NOT EXISTS "right" DECIMAL(12,4);
    ALTER TABLE plot_inventory_plots ADD COLUMN IF NOT EXISTS area DECIMAL(14,4);
    ALTER TABLE plot_inventory_plots ADD COLUMN IF NOT EXISTS "areaUnit" VARCHAR(32) DEFAULT 'SQ_YARDS';
    ALTER TABLE plot_inventory_plots ADD COLUMN IF NOT EXISTS "roadWidth" DECIMAL(10,4);
    ALTER TABLE plot_inventory_plots ADD COLUMN IF NOT EXISTS "basePrice" DECIMAL(15,2);
    ALTER TABLE plot_inventory_plots ADD COLUMN IF NOT EXISTS "launchPrice" DECIMAL(15,2);
    ALTER TABLE plot_inventory_plots ADD COLUMN IF NOT EXISTS "currentPrice" DECIMAL(15,2);
    ALTER TABLE plot_inventory_plots ADD COLUMN IF NOT EXISTS "offerPrice" DECIMAL(15,2);
    ALTER TABLE plot_inventory_plots ADD COLUMN IF NOT EXISTS "negotiatedPrice" DECIMAL(15,2);
    ALTER TABLE plot_inventory_plots ADD COLUMN IF NOT EXISTS "finalSalePrice" DECIMAL(15,2);
    ALTER TABLE plot_inventory_plots ADD COLUMN IF NOT EXISTS "estimatedTaxes" DECIMAL(15,2);
    ALTER TABLE plot_inventory_plots ADD COLUMN IF NOT EXISTS "estimatedRegistrationCharges" DECIMAL(15,2);
    ALTER TABLE plot_inventory_plots ADD COLUMN IF NOT EXISTS "lifecycleStatus" VARCHAR(32);
    ALTER TABLE plot_inventory_plots ADD COLUMN IF NOT EXISTS "bookingState" VARCHAR(32) DEFAULT 'NONE';
    ALTER TABLE plot_inventory_plots ADD COLUMN IF NOT EXISTS "ownershipType" VARCHAR(32) DEFAULT 'COMPANY';
    ALTER TABLE plot_inventory_plots ADD COLUMN IF NOT EXISTS "currentOwnerRef" VARCHAR(128);
    ALTER TABLE plot_inventory_plots ADD COLUMN IF NOT EXISTS "isCorner" BOOLEAN DEFAULT false;
    ALTER TABLE plot_inventory_plots ADD COLUMN IF NOT EXISTS "isPremium" BOOLEAN DEFAULT false;
    ALTER TABLE plot_inventory_plots ADD COLUMN IF NOT EXISTS "isBlocked" BOOLEAN DEFAULT false;
    ALTER TABLE plot_inventory_plots ADD COLUMN IF NOT EXISTS "isLitigation" BOOLEAN DEFAULT false;
    ALTER TABLE plot_inventory_plots ADD COLUMN IF NOT EXISTS "isMortgaged" BOOLEAN DEFAULT false;
    ALTER TABLE plot_inventory_plots ADD COLUMN IF NOT EXISTS "isVerified" BOOLEAN DEFAULT false;
    ALTER TABLE plot_inventory_plots ADD COLUMN IF NOT EXISTS "isFeatured" BOOLEAN DEFAULT false;
    ALTER TABLE plot_inventory_plots ADD COLUMN IF NOT EXISTS "isDeleted" BOOLEAN DEFAULT false;
    ALTER TABLE plot_inventory_plots ADD COLUMN IF NOT EXISTS "approvedBy" INTEGER;
    ALTER TABLE plot_inventory_plots ADD COLUMN IF NOT EXISTS "blockedBy" INTEGER;
    ALTER TABLE plot_inventory_plots ADD COLUMN IF NOT EXISTS "transferredBy" INTEGER;
    ALTER TABLE plot_inventory_plots ADD COLUMN IF NOT EXISTS "approvedAt" TIMESTAMP WITH TIME ZONE;
    ALTER TABLE plot_inventory_plots ADD COLUMN IF NOT EXISTS "blockedAt" TIMESTAMP WITH TIME ZONE;
    ALTER TABLE plot_inventory_plots ADD COLUMN IF NOT EXISTS "transferredAt" TIMESTAMP WITH TIME ZONE;
    ALTER TABLE plot_inventory_plots ADD COLUMN IF NOT EXISTS attributes JSONB DEFAULT '{}'::jsonb;

    CREATE INDEX IF NOT EXISTS plot_inv_property_type_idx ON plot_inventory_plots ("propertyType");
    CREATE INDEX IF NOT EXISTS plot_inv_lifecycle_idx ON plot_inventory_plots ("lifecycleStatus");
    CREATE INDEX IF NOT EXISTS plot_inv_booking_state_idx ON plot_inventory_plots ("bookingState");
    CREATE INDEX IF NOT EXISTS plot_inv_current_price_idx ON plot_inventory_plots ("currentPrice");
    CREATE INDEX IF NOT EXISTS plot_inv_current_owner_idx ON plot_inventory_plots ("currentOwnerRef");
    CREATE INDEX IF NOT EXISTS plot_inv_facing_idx ON plot_inventory_plots (facing);
    CREATE INDEX IF NOT EXISTS plot_inv_area_idx ON plot_inventory_plots (area);
    CREATE INDEX IF NOT EXISTS plot_inv_layout_lifecycle_idx ON plot_inventory_plots ("layoutRef", "lifecycleStatus");
    CREATE INDEX IF NOT EXISTS plot_inv_venture_lifecycle_idx ON plot_inventory_plots ("ventureRef", "lifecycleStatus");
    CREATE INDEX IF NOT EXISTS plot_inv_is_deleted_idx ON plot_inventory_plots ("isDeleted");
  `);

  await sequelize.query(`
    UPDATE plot_inventory_plots
    SET
      area = COALESCE(area, "areaSqYards"),
      "areaUnit" = COALESCE(NULLIF("areaUnit", ''), 'SQ_YARDS'),
      "propertyType" = COALESCE(NULLIF("propertyType", ''), 'RESIDENTIAL_PLOT'),
      "basePrice" = COALESCE("basePrice", "totalPrice"),
      "currentPrice" = COALESCE("currentPrice", "totalPrice"),
      "launchPrice" = COALESCE("launchPrice", "totalPrice"),
      "ownershipType" = COALESCE(NULLIF("ownershipType", ''), 'COMPANY'),
      "displayName" = COALESCE(NULLIF("displayName", ''), "plotNumber"),
      "roadWidth" = COALESCE("roadWidth", NULLIF(metadata->>'roadWidthFeet', '')::numeric),
      "isCorner" = COALESCE(
        "isCorner",
        CASE
          WHEN lower(COALESCE(metadata->>'cornerPlot', metadata->>'isCorner', 'false'))
            IN ('true', '1', 'yes') THEN true
          ELSE false
        END
      ),
      "isPremium" = COALESCE("isPremium", false),
      "isLitigation" = COALESCE("isLitigation", false),
      "isMortgaged" = COALESCE("isMortgaged", false),
      "isVerified" = COALESCE("isVerified", false),
      "isFeatured" = COALESCE("isFeatured", false),
      "isBlocked" = COALESCE(
        "isBlocked",
        CASE WHEN status::text = 'Blocked' THEN true ELSE false END
      ),
      "isDeleted" = COALESCE(
        "isDeleted",
        CASE WHEN "deletedAt" IS NOT NULL THEN true ELSE false END
      ),
      "lifecycleStatus" = COALESCE(
        NULLIF("lifecycleStatus", ''),
        CASE status::text
          WHEN 'Available' THEN 'AVAILABLE'
          WHEN 'Reserved' THEN 'RESERVED'
          WHEN 'Booked' THEN 'BOOKED'
          WHEN 'Sold' THEN 'SOLD'
          WHEN 'Registered' THEN 'REGISTERED'
          WHEN 'Blocked' THEN 'BLOCKED'
          ELSE 'AVAILABLE'
        END
      ),
      "bookingState" = COALESCE(
        NULLIF("bookingState", ''),
        CASE status::text
          WHEN 'Available' THEN 'NONE'
          WHEN 'Reserved' THEN 'RESERVED'
          WHEN 'Booked' THEN 'BOOKED'
          WHEN 'Sold' THEN 'PAYMENT_COMPLETED'
          WHEN 'Registered' THEN 'PAYMENT_COMPLETED'
          WHEN 'Blocked' THEN 'NONE'
          ELSE 'NONE'
        END
      ),
      attributes = COALESCE(attributes, '{}'::jsonb)
  `).catch((error) => {
    console.warn('[startup] Plot soft-map skipped:', error.message);
  });

  if (await tableExists('plot_status_history')) {
    await sequelize.query(`
      ALTER TABLE plot_status_history ADD COLUMN IF NOT EXISTS uuid UUID DEFAULT gen_random_uuid();
      ALTER TABLE plot_status_history ADD COLUMN IF NOT EXISTS "createdBy" INTEGER;
      ALTER TABLE plot_status_history ADD COLUMN IF NOT EXISTS "updatedBy" INTEGER;
      ALTER TABLE plot_status_history ADD COLUMN IF NOT EXISTS "transitionType" VARCHAR(32) DEFAULT 'LEGACY_STATUS';
      ALTER TABLE plot_status_history ADD COLUMN IF NOT EXISTS "fromLifecycleStatus" VARCHAR(32);
      ALTER TABLE plot_status_history ADD COLUMN IF NOT EXISTS "toLifecycleStatus" VARCHAR(32);
      ALTER TABLE plot_status_history ADD COLUMN IF NOT EXISTS "deletedAt" TIMESTAMP WITH TIME ZONE;
      CREATE INDEX IF NOT EXISTS plot_status_history_plot_ref_idx ON plot_status_history ("plotRef");
      CREATE INDEX IF NOT EXISTS plot_status_history_created_idx ON plot_status_history ("createdAt");
    `);
  }

  if (await tableExists('plot_timeline_events')) {
    await sequelize.query(`
      ALTER TABLE plot_timeline_events ADD COLUMN IF NOT EXISTS uuid UUID DEFAULT gen_random_uuid();
      ALTER TABLE plot_timeline_events ADD COLUMN IF NOT EXISTS "createdBy" INTEGER;
      ALTER TABLE plot_timeline_events ADD COLUMN IF NOT EXISTS "updatedBy" INTEGER;
      ALTER TABLE plot_timeline_events ADD COLUMN IF NOT EXISTS "deletedAt" TIMESTAMP WITH TIME ZONE;
      CREATE INDEX IF NOT EXISTS plot_timeline_events_plot_ref_idx ON plot_timeline_events ("plotRef");
      CREATE INDEX IF NOT EXISTS plot_timeline_events_type_idx ON plot_timeline_events ("eventType");
    `);
  }

  await sequelize.query(`
    CREATE TABLE IF NOT EXISTS plot_price_history (
      id SERIAL PRIMARY KEY,
      uuid UUID NOT NULL UNIQUE DEFAULT gen_random_uuid(),
      "plotRef" VARCHAR(128) NOT NULL,
      "plotId" INTEGER,
      "priceField" VARCHAR(64) NOT NULL,
      "fromAmount" DECIMAL(15,2),
      "toAmount" DECIMAL(15,2) NOT NULL,
      currency VARCHAR(8) NOT NULL DEFAULT 'INR',
      reason VARCHAR(64),
      notes TEXT,
      "effectiveFrom" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "effectiveTo" TIMESTAMP WITH TIME ZONE,
      "approvedBy" INTEGER,
      "approvedAt" TIMESTAMP WITH TIME ZONE,
      "createdBy" INTEGER,
      "updatedBy" INTEGER,
      metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
      "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "deletedAt" TIMESTAMP WITH TIME ZONE
    );
    CREATE INDEX IF NOT EXISTS plot_price_history_plot_ref_idx ON plot_price_history ("plotRef");
    CREATE INDEX IF NOT EXISTS plot_price_history_plot_id_idx ON plot_price_history ("plotId");
    CREATE INDEX IF NOT EXISTS plot_price_history_field_idx ON plot_price_history ("priceField");
    CREATE INDEX IF NOT EXISTS plot_price_history_effective_idx ON plot_price_history ("effectiveFrom");

    CREATE TABLE IF NOT EXISTS plot_ownership_records (
      id SERIAL PRIMARY KEY,
      uuid UUID NOT NULL UNIQUE DEFAULT gen_random_uuid(),
      "plotRef" VARCHAR(128) NOT NULL,
      "plotId" INTEGER,
      "ownershipType" VARCHAR(32) NOT NULL DEFAULT 'COMPANY',
      "ownerRef" VARCHAR(128),
      "ownerName" VARCHAR(255),
      "sharePercent" DECIMAL(7,4),
      "isCurrent" BOOLEAN NOT NULL DEFAULT true,
      "startedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "endedAt" TIMESTAMP WITH TIME ZONE,
      "transferredBy" INTEGER,
      "transferredAt" TIMESTAMP WITH TIME ZONE,
      notes TEXT,
      "createdBy" INTEGER,
      "updatedBy" INTEGER,
      metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
      "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "deletedAt" TIMESTAMP WITH TIME ZONE
    );
    CREATE INDEX IF NOT EXISTS plot_ownership_plot_ref_idx ON plot_ownership_records ("plotRef");
    CREATE INDEX IF NOT EXISTS plot_ownership_owner_ref_idx ON plot_ownership_records ("ownerRef");
    CREATE INDEX IF NOT EXISTS plot_ownership_type_idx ON plot_ownership_records ("ownershipType");
    CREATE INDEX IF NOT EXISTS plot_ownership_current_idx ON plot_ownership_records ("plotRef", "isCurrent");

    CREATE TABLE IF NOT EXISTS plot_documents (
      id SERIAL PRIMARY KEY,
      uuid UUID NOT NULL UNIQUE DEFAULT gen_random_uuid(),
      "plotRef" VARCHAR(128) NOT NULL,
      "plotId" INTEGER,
      "documentType" VARCHAR(64) NOT NULL,
      title VARCHAR(255) NOT NULL,
      "fileUrl" VARCHAR(1024) NOT NULL,
      "mimeType" VARCHAR(128),
      "fileSizeBytes" INTEGER,
      "isPrimary" BOOLEAN NOT NULL DEFAULT false,
      "visibleToCustomer" BOOLEAN NOT NULL DEFAULT false,
      "uploadedBy" INTEGER,
      "approvedBy" INTEGER,
      "approvedAt" TIMESTAMP WITH TIME ZONE,
      "createdBy" INTEGER,
      "updatedBy" INTEGER,
      metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
      "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "deletedAt" TIMESTAMP WITH TIME ZONE
    );
    CREATE INDEX IF NOT EXISTS plot_documents_plot_ref_idx ON plot_documents ("plotRef");
    CREATE INDEX IF NOT EXISTS plot_documents_type_idx ON plot_documents ("documentType");

    CREATE TABLE IF NOT EXISTS plot_notes (
      id SERIAL PRIMARY KEY,
      uuid UUID NOT NULL UNIQUE DEFAULT gen_random_uuid(),
      "plotRef" VARCHAR(128) NOT NULL,
      "plotId" INTEGER,
      "noteType" VARCHAR(32) NOT NULL DEFAULT 'GENERAL',
      title VARCHAR(255),
      body TEXT NOT NULL,
      "isPinned" BOOLEAN NOT NULL DEFAULT false,
      "visibleToCustomer" BOOLEAN NOT NULL DEFAULT false,
      "createdBy" INTEGER,
      "updatedBy" INTEGER,
      metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
      "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "deletedAt" TIMESTAMP WITH TIME ZONE
    );
    CREATE INDEX IF NOT EXISTS plot_notes_plot_ref_idx ON plot_notes ("plotRef");
    CREATE INDEX IF NOT EXISTS plot_notes_type_idx ON plot_notes ("noteType");
  `);
}

/**
 * Phase 4 Booking Module V1 — additive foundation (idempotent).
 * Extends Bookings + plot_reservations; creates commercial child tables.
 * Does not rename/drop legacy Bookings columns or status ENUM.
 */
async function migrateBookingModuleV1() {
  if (!(await tableExists('Bookings'))) {
    console.warn('[startup] Bookings missing; skipping booking module v1.');
    return;
  }

  await sequelize.query(`
    ALTER TABLE "Bookings" ADD COLUMN IF NOT EXISTS "bookingStatus" VARCHAR(32);
    ALTER TABLE "Bookings" ADD COLUMN IF NOT EXISTS "reservationId" INTEGER;
    ALTER TABLE "Bookings" ADD COLUMN IF NOT EXISTS "plotId" INTEGER;
    ALTER TABLE "Bookings" ADD COLUMN IF NOT EXISTS "plotRef" VARCHAR(128);
    ALTER TABLE "Bookings" ADD COLUMN IF NOT EXISTS "plotNumber" VARCHAR(64);
    ALTER TABLE "Bookings" ADD COLUMN IF NOT EXISTS "layoutRef" VARCHAR(128);
    ALTER TABLE "Bookings" ADD COLUMN IF NOT EXISTS "layoutName" VARCHAR(255);
    ALTER TABLE "Bookings" ADD COLUMN IF NOT EXISTS "ventureRef" VARCHAR(128);
    ALTER TABLE "Bookings" ADD COLUMN IF NOT EXISTS "ventureName" VARCHAR(255);
    ALTER TABLE "Bookings" ADD COLUMN IF NOT EXISTS "source" VARCHAR(32);
    ALTER TABLE "Bookings" ADD COLUMN IF NOT EXISTS "bookedAt" TIMESTAMP WITH TIME ZONE;
    ALTER TABLE "Bookings" ADD COLUMN IF NOT EXISTS "graceEndsAt" TIMESTAMP WITH TIME ZONE;
    ALTER TABLE "Bookings" ADD COLUMN IF NOT EXISTS "cancelledAt" TIMESTAMP WITH TIME ZONE;
    ALTER TABLE "Bookings" ADD COLUMN IF NOT EXISTS "completedAt" TIMESTAMP WITH TIME ZONE;
    ALTER TABLE "Bookings" ADD COLUMN IF NOT EXISTS "transferredAt" TIMESTAMP WITH TIME ZONE;
    ALTER TABLE "Bookings" ADD COLUMN IF NOT EXISTS "transferredBy" INTEGER;
    ALTER TABLE "Bookings" ADD COLUMN IF NOT EXISTS "registrationId" INTEGER;
    ALTER TABLE "Bookings" ADD COLUMN IF NOT EXISTS "registrationRef" VARCHAR(128);
    ALTER TABLE "Bookings" ADD COLUMN IF NOT EXISTS "version" INTEGER NOT NULL DEFAULT 1;
    ALTER TABLE "Bookings" ADD COLUMN IF NOT EXISTS "isDeleted" BOOLEAN NOT NULL DEFAULT false;
    ALTER TABLE "Bookings" ADD COLUMN IF NOT EXISTS "deletedAt" TIMESTAMP WITH TIME ZONE;
    ALTER TABLE "Bookings" ADD COLUMN IF NOT EXISTS "createdBy" INTEGER;
    ALTER TABLE "Bookings" ADD COLUMN IF NOT EXISTS "updatedBy" INTEGER;
    ALTER TABLE "Bookings" ADD COLUMN IF NOT EXISTS metadata JSONB NOT NULL DEFAULT '{}'::jsonb;
    ALTER TABLE "Bookings" ADD COLUMN IF NOT EXISTS attributes JSONB NOT NULL DEFAULT '{}'::jsonb;

    CREATE INDEX IF NOT EXISTS bookings_booking_status_idx ON "Bookings" ("bookingStatus");
    CREATE INDEX IF NOT EXISTS bookings_reservation_id_idx ON "Bookings" ("reservationId");
    CREATE INDEX IF NOT EXISTS bookings_plot_id_idx ON "Bookings" ("plotId");
    CREATE INDEX IF NOT EXISTS bookings_plot_ref_idx ON "Bookings" ("plotRef");
    CREATE INDEX IF NOT EXISTS bookings_layout_ref_idx ON "Bookings" ("layoutRef");
    CREATE INDEX IF NOT EXISTS bookings_venture_ref_idx ON "Bookings" ("ventureRef");
    CREATE INDEX IF NOT EXISTS bookings_source_idx ON "Bookings" ("source");
    CREATE INDEX IF NOT EXISTS bookings_is_deleted_idx ON "Bookings" ("isDeleted");
    CREATE INDEX IF NOT EXISTS bookings_assignee_status_idx ON "Bookings" ("assigneeUserId", "bookingStatus");
    CREATE INDEX IF NOT EXISTS bookings_customer_status_idx ON "Bookings" ("customerUserId", "bookingStatus");
    CREATE INDEX IF NOT EXISTS bookings_expires_at_idx ON "Bookings" ("expiresAt");
    CREATE INDEX IF NOT EXISTS bookings_registration_id_idx ON "Bookings" ("registrationId");
  `);

  await sequelize.query(`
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
  `).catch((error) => {
    console.warn('[startup] Booking soft-map skipped:', error.message);
  });

  if (await tableExists('plot_inventory_plots')) {
    await sequelize.query(`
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
    `).catch((error) => {
      console.warn('[startup] Booking plot snapshot soft-map skipped:', error.message);
    });
  }

  if (await tableExists('plot_reservations')) {
    await sequelize.query(`
      ALTER TABLE plot_reservations ADD COLUMN IF NOT EXISTS "reservationStatus" VARCHAR(32);
      ALTER TABLE plot_reservations ADD COLUMN IF NOT EXISTS "graceEndsAt" TIMESTAMP WITH TIME ZONE;
      ALTER TABLE plot_reservations ADD COLUMN IF NOT EXISTS "cancelledAt" TIMESTAMP WITH TIME ZONE;
      ALTER TABLE plot_reservations ADD COLUMN IF NOT EXISTS "expiredAt" TIMESTAMP WITH TIME ZONE;
      ALTER TABLE plot_reservations ADD COLUMN IF NOT EXISTS "updatedBy" INTEGER;
      ALTER TABLE plot_reservations ADD COLUMN IF NOT EXISTS "version" INTEGER NOT NULL DEFAULT 1;
      ALTER TABLE plot_reservations ADD COLUMN IF NOT EXISTS "isDeleted" BOOLEAN NOT NULL DEFAULT false;
      ALTER TABLE plot_reservations ADD COLUMN IF NOT EXISTS "deletedAt" TIMESTAMP WITH TIME ZONE;
      ALTER TABLE plot_reservations ADD COLUMN IF NOT EXISTS attributes JSONB NOT NULL DEFAULT '{}'::jsonb;

      CREATE INDEX IF NOT EXISTS plot_reservations_grace_ends_idx ON plot_reservations ("graceEndsAt");
      CREATE INDEX IF NOT EXISTS plot_reservations_is_deleted_idx ON plot_reservations ("isDeleted");
      CREATE INDEX IF NOT EXISTS plot_reservations_expiry_status_idx ON plot_reservations ("expiryDate", status);
      CREATE INDEX IF NOT EXISTS plot_reservations_engine_status_idx ON plot_reservations ("reservationStatus");

      UPDATE plot_reservations
      SET "reservationStatus" = COALESCE(
        NULLIF("reservationStatus", ''),
        CASE status::text
          WHEN 'PENDING_APPROVAL' THEN 'CREATED'
          WHEN 'ACTIVE' THEN 'ACTIVE'
          WHEN 'APPROVED' THEN 'ACTIVE'
          WHEN 'CONVERTED' THEN 'CONVERTED'
          WHEN 'EXPIRED' THEN 'EXPIRED'
          WHEN 'CANCELLED' THEN 'CANCELLED'
          ELSE 'CREATED'
        END
      ),
      "version" = COALESCE("version", 1),
      "isDeleted" = COALESCE("isDeleted", false),
      attributes = COALESCE(attributes, '{}'::jsonb);

      UPDATE "Bookings" b
      SET "reservationId" = r.id
      FROM plot_reservations r
      WHERE r."bookingId" = b.id
        AND b."reservationId" IS NULL;
    `).catch((error) => {
      console.warn('[startup] Reservation extension soft-map skipped:', error.message);
    });
  }

  await sequelize.query(`
    CREATE TABLE IF NOT EXISTS booking_parties (
      id SERIAL PRIMARY KEY,
      uuid UUID NOT NULL UNIQUE DEFAULT gen_random_uuid(),
      "bookingId" INTEGER NOT NULL REFERENCES "Bookings"(id) ON UPDATE CASCADE ON DELETE CASCADE,
      role VARCHAR(32) NOT NULL DEFAULT 'PRIMARY_BUYER',
      "userId" INTEGER,
      "displayName" VARCHAR(255),
      mobile VARCHAR(32),
      email VARCHAR(255),
      "companyRef" VARCHAR(128),
      "sharePercent" DECIMAL(7,4),
      "isPrimary" BOOLEAN NOT NULL DEFAULT false,
      "startedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "endedAt" TIMESTAMP WITH TIME ZONE,
      notes TEXT,
      "createdBy" INTEGER,
      "updatedBy" INTEGER,
      metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
      "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "deletedAt" TIMESTAMP WITH TIME ZONE
    );
    CREATE INDEX IF NOT EXISTS booking_parties_booking_id_idx ON booking_parties ("bookingId");
    CREATE INDEX IF NOT EXISTS booking_parties_role_idx ON booking_parties (role);
    CREATE INDEX IF NOT EXISTS booking_parties_user_id_idx ON booking_parties ("userId");
    CREATE INDEX IF NOT EXISTS booking_parties_primary_idx ON booking_parties ("bookingId", "isPrimary");

    CREATE TABLE IF NOT EXISTS booking_timeline (
      id SERIAL PRIMARY KEY,
      uuid UUID NOT NULL UNIQUE DEFAULT gen_random_uuid(),
      "bookingId" INTEGER NOT NULL REFERENCES "Bookings"(id) ON UPDATE CASCADE ON DELETE CASCADE,
      "reservationId" INTEGER,
      "eventType" VARCHAR(64) NOT NULL,
      title VARCHAR(255) NOT NULL,
      description TEXT,
      "actorUserId" INTEGER,
      "visibleToCustomer" BOOLEAN NOT NULL DEFAULT false,
      "createdBy" INTEGER,
      "updatedBy" INTEGER,
      metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
      "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "deletedAt" TIMESTAMP WITH TIME ZONE
    );
    CREATE INDEX IF NOT EXISTS booking_timeline_booking_id_idx ON booking_timeline ("bookingId");
    CREATE INDEX IF NOT EXISTS booking_timeline_event_type_idx ON booking_timeline ("eventType");
    CREATE INDEX IF NOT EXISTS booking_timeline_created_idx ON booking_timeline ("createdAt");
    CREATE INDEX IF NOT EXISTS booking_timeline_reservation_id_idx ON booking_timeline ("reservationId");

    CREATE TABLE IF NOT EXISTS booking_status_history (
      id SERIAL PRIMARY KEY,
      uuid UUID NOT NULL UNIQUE DEFAULT gen_random_uuid(),
      "bookingId" INTEGER NOT NULL REFERENCES "Bookings"(id) ON UPDATE CASCADE ON DELETE CASCADE,
      "fromStatus" VARCHAR(32),
      "toStatus" VARCHAR(32) NOT NULL,
      "fromLegacyStatus" VARCHAR(64),
      "toLegacyStatus" VARCHAR(64),
      "transitionType" VARCHAR(32) NOT NULL DEFAULT 'BOOKING',
      reason TEXT,
      "actorUserId" INTEGER,
      "reservationId" INTEGER,
      "createdBy" INTEGER,
      "updatedBy" INTEGER,
      metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
      "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "deletedAt" TIMESTAMP WITH TIME ZONE
    );
    CREATE INDEX IF NOT EXISTS booking_status_history_booking_id_idx ON booking_status_history ("bookingId");
    CREATE INDEX IF NOT EXISTS booking_status_history_to_status_idx ON booking_status_history ("toStatus");
    CREATE INDEX IF NOT EXISTS booking_status_history_created_idx ON booking_status_history ("createdAt");

    CREATE TABLE IF NOT EXISTS booking_documents (
      id SERIAL PRIMARY KEY,
      uuid UUID NOT NULL UNIQUE DEFAULT gen_random_uuid(),
      "bookingId" INTEGER NOT NULL REFERENCES "Bookings"(id) ON UPDATE CASCADE ON DELETE CASCADE,
      "documentType" VARCHAR(64) NOT NULL,
      title VARCHAR(255) NOT NULL,
      "fileUrl" VARCHAR(1024) NOT NULL,
      "mimeType" VARCHAR(128),
      "fileSizeBytes" INTEGER,
      version INTEGER NOT NULL DEFAULT 1,
      "isPrimary" BOOLEAN NOT NULL DEFAULT false,
      "visibleToCustomer" BOOLEAN NOT NULL DEFAULT false,
      "sourcePaymentId" INTEGER,
      "uploadedBy" INTEGER,
      "approvedBy" INTEGER,
      "approvedAt" TIMESTAMP WITH TIME ZONE,
      "createdBy" INTEGER,
      "updatedBy" INTEGER,
      metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
      "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "deletedAt" TIMESTAMP WITH TIME ZONE
    );
    CREATE INDEX IF NOT EXISTS booking_documents_booking_id_idx ON booking_documents ("bookingId");
    CREATE INDEX IF NOT EXISTS booking_documents_type_idx ON booking_documents ("documentType");
    CREATE INDEX IF NOT EXISTS booking_documents_primary_idx ON booking_documents ("bookingId", "isPrimary");

    CREATE TABLE IF NOT EXISTS booking_notes (
      id SERIAL PRIMARY KEY,
      uuid UUID NOT NULL UNIQUE DEFAULT gen_random_uuid(),
      "bookingId" INTEGER NOT NULL REFERENCES "Bookings"(id) ON UPDATE CASCADE ON DELETE CASCADE,
      "noteType" VARCHAR(32) NOT NULL DEFAULT 'INTERNAL',
      title VARCHAR(255),
      body TEXT NOT NULL,
      "isPinned" BOOLEAN NOT NULL DEFAULT false,
      "visibleToCustomer" BOOLEAN NOT NULL DEFAULT false,
      "createdBy" INTEGER,
      "updatedBy" INTEGER,
      metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
      "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "deletedAt" TIMESTAMP WITH TIME ZONE
    );
    CREATE INDEX IF NOT EXISTS booking_notes_booking_id_idx ON booking_notes ("bookingId");
    CREATE INDEX IF NOT EXISTS booking_notes_type_idx ON booking_notes ("noteType");
    CREATE INDEX IF NOT EXISTS booking_notes_pinned_idx ON booking_notes ("bookingId", "isPinned");

    CREATE TABLE IF NOT EXISTS booking_payment_projection (
      id SERIAL PRIMARY KEY,
      uuid UUID NOT NULL UNIQUE DEFAULT gen_random_uuid(),
      "bookingId" INTEGER NOT NULL UNIQUE REFERENCES "Bookings"(id) ON UPDATE CASCADE ON DELETE CASCADE,
      currency VARCHAR(8) NOT NULL DEFAULT 'INR',
      "agreedSaleValue" DECIMAL(15,2) NOT NULL DEFAULT 0,
      "expectedTotal" DECIMAL(15,2) NOT NULL DEFAULT 0,
      "totalPaidProjected" DECIMAL(15,2) NOT NULL DEFAULT 0,
      "remainingBalance" DECIMAL(15,2) NOT NULL DEFAULT 0,
      "progressPercent" DECIMAL(7,4) NOT NULL DEFAULT 0,
      "lastPaymentAt" TIMESTAMP WITH TIME ZONE,
      "lastProjectedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "projectionSource" VARCHAR(32) NOT NULL DEFAULT 'BOOKING_SNAPSHOT',
      "createdBy" INTEGER,
      "updatedBy" INTEGER,
      metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
      "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "deletedAt" TIMESTAMP WITH TIME ZONE
    );
    CREATE INDEX IF NOT EXISTS booking_payment_projection_booking_id_idx
      ON booking_payment_projection ("bookingId");
    CREATE INDEX IF NOT EXISTS booking_payment_projection_progress_idx
      ON booking_payment_projection ("progressPercent");
  `);

  await sequelize.query(`
    INSERT INTO booking_payment_projection (
      uuid, "bookingId", currency, "agreedSaleValue", "expectedTotal",
      "totalPaidProjected", "remainingBalance", "progressPercent",
      "lastPaymentAt", "lastProjectedAt", "projectionSource", metadata, "createdAt", "updatedAt"
    )
    SELECT
      gen_random_uuid(), b.id, 'INR',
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
      b."paidAt", CURRENT_TIMESTAMP, 'LEGACY_SOFT_MAP',
      jsonb_build_object('source', 'booking-module-v1-m1'),
      CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
    FROM "Bookings" b
    WHERE NOT EXISTS (
      SELECT 1 FROM booking_payment_projection p WHERE p."bookingId" = b.id
    )
  `).catch((error) => {
    console.warn('[startup] Payment projection soft-map skipped:', error.message);
  });

  await sequelize.query(`
    INSERT INTO booking_parties (
      uuid, "bookingId", role, "userId", "displayName", mobile, email,
      "isPrimary", "startedAt", metadata, "createdAt", "updatedAt"
    )
    SELECT
      gen_random_uuid(), b.id, 'PRIMARY_BUYER', b."customerUserId",
      b."customerName", b.mobile, b.email, true,
      COALESCE(b."bookedAt", b."createdAt", CURRENT_TIMESTAMP),
      jsonb_build_object('source', 'booking-module-v1-m1'),
      CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
    FROM "Bookings" b
    WHERE NOT EXISTS (
      SELECT 1 FROM booking_parties p
      WHERE p."bookingId" = b.id AND p.role = 'PRIMARY_BUYER' AND p."deletedAt" IS NULL
    )
  `).catch((error) => {
    console.warn('[startup] Booking parties soft-map skipped:', error.message);
  });
}

/**
 * Phase 5 Payment Module V1 — additive foundation (idempotent).
 * Extends "Payments"; creates receipts/schedules/installments/allocations/
 * adjustments/timeline/status history. Does not drop legacy Payments columns.
 */
async function migratePaymentModuleV1() {
  if (!(await tableExists('Payments'))) {
    console.warn('[startup] Payments missing; skipping payment module v1.');
    return;
  }

  await sequelize.query(`
    ALTER TABLE "Payments" ADD COLUMN IF NOT EXISTS "paymentStatus" VARCHAR(32);
    ALTER TABLE "Payments" ADD COLUMN IF NOT EXISTS "customerId" INTEGER;
    ALTER TABLE "Payments" ADD COLUMN IF NOT EXISTS "expectedAmount" DECIMAL(15,2);
    ALTER TABLE "Payments" ADD COLUMN IF NOT EXISTS "receivedAmount" DECIMAL(15,2);
    ALTER TABLE "Payments" ADD COLUMN IF NOT EXISTS "verifiedAmount" DECIMAL(15,2);
    ALTER TABLE "Payments" ADD COLUMN IF NOT EXISTS "referenceNumber" VARCHAR(128);
    ALTER TABLE "Payments" ADD COLUMN IF NOT EXISTS remarks TEXT;
    ALTER TABLE "Payments" ADD COLUMN IF NOT EXISTS "verificationNotes" TEXT;
    ALTER TABLE "Payments" ADD COLUMN IF NOT EXISTS "verifiedBy" INTEGER;
    ALTER TABLE "Payments" ADD COLUMN IF NOT EXISTS "verifiedAt" TIMESTAMP WITH TIME ZONE;
    ALTER TABLE "Payments" ADD COLUMN IF NOT EXISTS "approvedBy" INTEGER;
    ALTER TABLE "Payments" ADD COLUMN IF NOT EXISTS "postedBy" INTEGER;
    ALTER TABLE "Payments" ADD COLUMN IF NOT EXISTS "postedAt" TIMESTAMP WITH TIME ZONE;
    ALTER TABLE "Payments" ADD COLUMN IF NOT EXISTS "receivedBy" INTEGER;
    ALTER TABLE "Payments" ADD COLUMN IF NOT EXISTS "rejectedBy" INTEGER;
    ALTER TABLE "Payments" ADD COLUMN IF NOT EXISTS "version" INTEGER NOT NULL DEFAULT 1;
    ALTER TABLE "Payments" ADD COLUMN IF NOT EXISTS "isDeleted" BOOLEAN NOT NULL DEFAULT false;
    ALTER TABLE "Payments" ADD COLUMN IF NOT EXISTS "createdBy" INTEGER;
    ALTER TABLE "Payments" ADD COLUMN IF NOT EXISTS "updatedBy" INTEGER;
    ALTER TABLE "Payments" ADD COLUMN IF NOT EXISTS metadata JSONB NOT NULL DEFAULT '{}'::jsonb;
    ALTER TABLE "Payments" ADD COLUMN IF NOT EXISTS attributes JSONB NOT NULL DEFAULT '{}'::jsonb;

    CREATE INDEX IF NOT EXISTS payments_payment_status_idx ON "Payments" ("paymentStatus");
    CREATE INDEX IF NOT EXISTS payments_booking_id_idx ON "Payments" ("bookingId");
    CREATE INDEX IF NOT EXISTS payments_customer_id_idx ON "Payments" ("customerId");
    CREATE INDEX IF NOT EXISTS payments_payment_number_idx ON "Payments" ("paymentNumber");
    CREATE INDEX IF NOT EXISTS payments_reference_number_idx ON "Payments" ("referenceNumber");
    CREATE INDEX IF NOT EXISTS payments_approved_at_idx ON "Payments" ("approvedAt");
    CREATE INDEX IF NOT EXISTS payments_posted_at_idx ON "Payments" ("postedAt");
    CREATE INDEX IF NOT EXISTS payments_is_deleted_idx ON "Payments" ("isDeleted");
    CREATE INDEX IF NOT EXISTS payments_created_at_idx ON "Payments" ("createdAt");
  `);

  await sequelize.query(`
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
        CASE WHEN status::text IN ('APPROVED', 'SUCCESS') THEN amount ELSE NULL END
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
  `).catch((error) => {
    console.warn('[startup] Payment soft-map skipped:', error.message);
  });

  await sequelize.query(`
    CREATE TABLE IF NOT EXISTS payment_receipts (
      id SERIAL PRIMARY KEY,
      uuid UUID NOT NULL UNIQUE DEFAULT gen_random_uuid(),
      "paymentId" INTEGER NOT NULL REFERENCES "Payments"(id) ON UPDATE CASCADE ON DELETE RESTRICT,
      "receiptNumber" VARCHAR(64) NOT NULL UNIQUE,
      "receiptStatus" VARCHAR(32) NOT NULL DEFAULT 'ISSUED',
      "receiptDate" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "bookingSnapshot" JSONB NOT NULL DEFAULT '{}'::jsonb,
      "customerSnapshot" JSONB NOT NULL DEFAULT '{}'::jsonb,
      "paymentSnapshot" JSONB NOT NULL DEFAULT '{}'::jsonb,
      "issuedBy" INTEGER,
      "voidedBy" INTEGER,
      "voidedAt" TIMESTAMP WITH TIME ZONE,
      "voidReason" TEXT,
      version INTEGER NOT NULL DEFAULT 1,
      metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
      attributes JSONB NOT NULL DEFAULT '{}'::jsonb,
      "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS payment_receipts_payment_id_idx ON payment_receipts ("paymentId");
    CREATE INDEX IF NOT EXISTS payment_receipts_receipt_number_idx ON payment_receipts ("receiptNumber");
    CREATE INDEX IF NOT EXISTS payment_receipts_status_idx ON payment_receipts ("receiptStatus");
    CREATE INDEX IF NOT EXISTS payment_receipts_receipt_date_idx ON payment_receipts ("receiptDate");
  `);

  await sequelize.query(`
    CREATE TABLE IF NOT EXISTS installment_schedules (
      id SERIAL PRIMARY KEY,
      uuid UUID NOT NULL UNIQUE DEFAULT gen_random_uuid(),
      "bookingId" INTEGER NOT NULL REFERENCES "Bookings"(id) ON UPDATE CASCADE ON DELETE RESTRICT,
      "scheduleNumber" VARCHAR(64) NOT NULL UNIQUE,
      "totalAmount" DECIMAL(15,2) NOT NULL DEFAULT 0,
      "outstandingAmount" DECIMAL(15,2) NOT NULL DEFAULT 0,
      currency VARCHAR(8) NOT NULL DEFAULT 'INR',
      "scheduleStatus" VARCHAR(32) NOT NULL DEFAULT 'ACTIVE',
      version INTEGER NOT NULL DEFAULT 1,
      "isDeleted" BOOLEAN NOT NULL DEFAULT false,
      "deletedAt" TIMESTAMP WITH TIME ZONE,
      "createdBy" INTEGER,
      "updatedBy" INTEGER,
      metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
      attributes JSONB NOT NULL DEFAULT '{}'::jsonb,
      "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE UNIQUE INDEX IF NOT EXISTS installment_schedules_booking_id_uidx
      ON installment_schedules ("bookingId") WHERE "isDeleted" = false;
    CREATE INDEX IF NOT EXISTS installment_schedules_booking_id_idx ON installment_schedules ("bookingId");
    CREATE INDEX IF NOT EXISTS installment_schedules_status_idx ON installment_schedules ("scheduleStatus");
    CREATE INDEX IF NOT EXISTS installment_schedules_created_at_idx ON installment_schedules ("createdAt");
  `);

  await sequelize.query(`
    CREATE TABLE IF NOT EXISTS installments (
      id SERIAL PRIMARY KEY,
      uuid UUID NOT NULL UNIQUE DEFAULT gen_random_uuid(),
      "scheduleId" INTEGER NOT NULL REFERENCES installment_schedules(id) ON UPDATE CASCADE ON DELETE CASCADE,
      "installmentNumber" INTEGER NOT NULL,
      "dueDate" DATE,
      "expectedAmount" DECIMAL(15,2) NOT NULL DEFAULT 0,
      "allocatedAmount" DECIMAL(15,2) NOT NULL DEFAULT 0,
      "outstandingAmount" DECIMAL(15,2) NOT NULL DEFAULT 0,
      "installmentStatus" VARCHAR(32) NOT NULL DEFAULT 'PENDING',
      "allocationType" VARCHAR(32),
      version INTEGER NOT NULL DEFAULT 1,
      "isDeleted" BOOLEAN NOT NULL DEFAULT false,
      "deletedAt" TIMESTAMP WITH TIME ZONE,
      "createdBy" INTEGER,
      "updatedBy" INTEGER,
      metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
      attributes JSONB NOT NULL DEFAULT '{}'::jsonb,
      "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE UNIQUE INDEX IF NOT EXISTS installments_schedule_number_uidx
      ON installments ("scheduleId", "installmentNumber") WHERE "isDeleted" = false;
    CREATE INDEX IF NOT EXISTS installments_schedule_id_idx ON installments ("scheduleId");
    CREATE INDEX IF NOT EXISTS installments_status_idx ON installments ("installmentStatus");
    CREATE INDEX IF NOT EXISTS installments_due_date_idx ON installments ("dueDate");
  `);

  await sequelize.query(`
    CREATE TABLE IF NOT EXISTS payment_allocations (
      id SERIAL PRIMARY KEY,
      uuid UUID NOT NULL UNIQUE DEFAULT gen_random_uuid(),
      "paymentId" INTEGER NOT NULL REFERENCES "Payments"(id) ON UPDATE CASCADE ON DELETE RESTRICT,
      "installmentId" INTEGER REFERENCES installments(id) ON UPDATE CASCADE ON DELETE SET NULL,
      "allocatedAmount" DECIMAL(15,2) NOT NULL DEFAULT 0,
      "allocationOrder" INTEGER NOT NULL DEFAULT 1,
      "allocationType" VARCHAR(32) NOT NULL DEFAULT 'INSTALLMENT',
      "createdBy" INTEGER,
      "updatedBy" INTEGER,
      metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
      "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS payment_allocations_payment_id_idx ON payment_allocations ("paymentId");
    CREATE INDEX IF NOT EXISTS payment_allocations_installment_id_idx ON payment_allocations ("installmentId");
    CREATE INDEX IF NOT EXISTS payment_allocations_type_idx ON payment_allocations ("allocationType");
  `);

  await sequelize.query(`
    CREATE TABLE IF NOT EXISTS payment_adjustments (
      id SERIAL PRIMARY KEY,
      uuid UUID NOT NULL UNIQUE DEFAULT gen_random_uuid(),
      "paymentId" INTEGER NOT NULL REFERENCES "Payments"(id) ON UPDATE CASCADE ON DELETE RESTRICT,
      "adjustmentType" VARCHAR(32) NOT NULL,
      amount DECIMAL(15,2) NOT NULL DEFAULT 0,
      reason TEXT NOT NULL,
      "approvedBy" INTEGER,
      "approvedAt" TIMESTAMP WITH TIME ZONE,
      "createdBy" INTEGER,
      "updatedBy" INTEGER,
      metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
      attributes JSONB NOT NULL DEFAULT '{}'::jsonb,
      "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS payment_adjustments_payment_id_idx ON payment_adjustments ("paymentId");
    CREATE INDEX IF NOT EXISTS payment_adjustments_type_idx ON payment_adjustments ("adjustmentType");
    CREATE INDEX IF NOT EXISTS payment_adjustments_created_at_idx ON payment_adjustments ("createdAt");
  `);

  await sequelize.query(`
    CREATE TABLE IF NOT EXISTS payment_timeline (
      id SERIAL PRIMARY KEY,
      uuid UUID NOT NULL UNIQUE DEFAULT gen_random_uuid(),
      "paymentId" INTEGER NOT NULL REFERENCES "Payments"(id) ON UPDATE CASCADE ON DELETE CASCADE,
      "eventType" VARCHAR(64) NOT NULL,
      title VARCHAR(255),
      description TEXT,
      "actorUserId" INTEGER,
      "createdBy" INTEGER,
      metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
      "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS payment_timeline_payment_id_idx ON payment_timeline ("paymentId");
    CREATE INDEX IF NOT EXISTS payment_timeline_event_type_idx ON payment_timeline ("eventType");
    CREATE INDEX IF NOT EXISTS payment_timeline_created_at_idx ON payment_timeline ("createdAt");
  `);

  await sequelize.query(`
    CREATE TABLE IF NOT EXISTS payment_status_history (
      id SERIAL PRIMARY KEY,
      uuid UUID NOT NULL UNIQUE DEFAULT gen_random_uuid(),
      "paymentId" INTEGER NOT NULL REFERENCES "Payments"(id) ON UPDATE CASCADE ON DELETE CASCADE,
      "fromStatus" VARCHAR(32),
      "toStatus" VARCHAR(32) NOT NULL,
      "fromLegacyStatus" VARCHAR(32),
      "toLegacyStatus" VARCHAR(32),
      "transitionType" VARCHAR(32),
      reason TEXT,
      "actorUserId" INTEGER,
      "createdBy" INTEGER,
      metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
      "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS payment_status_history_payment_id_idx ON payment_status_history ("paymentId");
    CREATE INDEX IF NOT EXISTS payment_status_history_to_status_idx ON payment_status_history ("toStatus");
    CREATE INDEX IF NOT EXISTS payment_status_history_created_at_idx ON payment_status_history ("createdAt");
  `);
}

/**
 * Phase 6 Customer Module — Milestone 1 database foundation (idempotent startup patch).
 * Additive only — never mutates Bookings / Payments / Plots / Layouts / Ventures.
 */
async function migrateCustomerModuleV1() {
  await sequelize.query(`
    CREATE TABLE IF NOT EXISTS customers (
      id SERIAL PRIMARY KEY,
      uuid UUID NOT NULL UNIQUE DEFAULT gen_random_uuid(),
      version INTEGER NOT NULL DEFAULT 1,
      metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
      attributes JSONB NOT NULL DEFAULT '{}'::jsonb,
      "createdBy" INTEGER,
      "updatedBy" INTEGER,
      "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "deletedAt" TIMESTAMP WITH TIME ZONE,
      "customerRef" VARCHAR(64) NOT NULL UNIQUE,
      "customerNumber" VARCHAR(64) NOT NULL UNIQUE,
      "customerType" VARCHAR(32) NOT NULL DEFAULT 'BUYER',
      "entityType" VARCHAR(32) NOT NULL DEFAULT 'INDIVIDUAL',
      "lifecycleStatus" VARCHAR(32) NOT NULL DEFAULT 'CREATED',
      "firstName" VARCHAR(128),
      "middleName" VARCHAR(128),
      "lastName" VARCHAR(128),
      "displayName" VARCHAR(255) NOT NULL,
      "organizationName" VARCHAR(255),
      "primaryPhone" VARCHAR(32),
      "secondaryPhone" VARCHAR(32),
      "primaryEmail" VARCHAR(255),
      "secondaryEmail" VARCHAR(255),
      "dateOfBirth" DATE,
      gender VARCHAR(32),
      nationality VARCHAR(64),
      "profilePhoto" VARCHAR(512),
      "leadSource" VARCHAR(128),
      priority VARCHAR(32) NOT NULL DEFAULT 'MEDIUM',
      "userId" INTEGER,
      "approvedBy" INTEGER,
      "approvedAt" TIMESTAMP WITH TIME ZONE
    );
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

  await sequelize.query(`
    CREATE TABLE IF NOT EXISTS customer_addresses (
      id SERIAL PRIMARY KEY,
      uuid UUID NOT NULL UNIQUE DEFAULT gen_random_uuid(),
      version INTEGER NOT NULL DEFAULT 1,
      metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
      attributes JSONB NOT NULL DEFAULT '{}'::jsonb,
      "createdBy" INTEGER,
      "updatedBy" INTEGER,
      "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "deletedAt" TIMESTAMP WITH TIME ZONE,
      "customerId" INTEGER NOT NULL REFERENCES customers(id) ON UPDATE CASCADE ON DELETE CASCADE,
      "addressType" VARCHAR(32) NOT NULL DEFAULT 'CURRENT',
      "addressLine1" VARCHAR(255),
      "addressLine2" VARCHAR(255),
      "addressLine3" VARCHAR(255),
      city VARCHAR(128),
      district VARCHAR(128),
      state VARCHAR(128),
      country VARCHAR(128) NOT NULL DEFAULT 'India',
      "postalCode" VARCHAR(32),
      latitude DECIMAL(10,7),
      longitude DECIMAL(10,7),
      "isPrimary" BOOLEAN NOT NULL DEFAULT false
    );
    CREATE INDEX IF NOT EXISTS customer_addresses_customer_id_idx ON customer_addresses ("customerId");
    CREATE INDEX IF NOT EXISTS customer_addresses_type_idx ON customer_addresses ("addressType");
    CREATE INDEX IF NOT EXISTS customer_addresses_city_idx ON customer_addresses ("city");
    CREATE INDEX IF NOT EXISTS customer_addresses_state_idx ON customer_addresses ("state");
    CREATE INDEX IF NOT EXISTS customer_addresses_postal_code_idx ON customer_addresses ("postalCode");
    CREATE INDEX IF NOT EXISTS customer_addresses_deleted_at_idx ON customer_addresses ("deletedAt");
  `);

  await sequelize.query(`
    CREATE TABLE IF NOT EXISTS customer_documents (
      id SERIAL PRIMARY KEY,
      uuid UUID NOT NULL UNIQUE DEFAULT gen_random_uuid(),
      version INTEGER NOT NULL DEFAULT 1,
      metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
      attributes JSONB NOT NULL DEFAULT '{}'::jsonb,
      "createdBy" INTEGER,
      "updatedBy" INTEGER,
      "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "deletedAt" TIMESTAMP WITH TIME ZONE,
      "customerId" INTEGER NOT NULL REFERENCES customers(id) ON UPDATE CASCADE ON DELETE CASCADE,
      "documentCategory" VARCHAR(32) NOT NULL DEFAULT 'OTHER',
      "documentNumber" VARCHAR(128),
      "storageRef" VARCHAR(1024),
      "fileName" VARCHAR(255),
      "mimeType" VARCHAR(128),
      "documentVersion" INTEGER NOT NULL DEFAULT 1,
      "approvalStatus" VARCHAR(32) NOT NULL DEFAULT 'PENDING',
      visibility VARCHAR(32) NOT NULL DEFAULT 'INTERNAL',
      title VARCHAR(255),
      remarks TEXT
    );
    CREATE INDEX IF NOT EXISTS customer_documents_customer_id_idx ON customer_documents ("customerId");
    CREATE INDEX IF NOT EXISTS customer_documents_category_idx ON customer_documents ("documentCategory");
    CREATE INDEX IF NOT EXISTS customer_documents_approval_status_idx ON customer_documents ("approvalStatus");
    CREATE INDEX IF NOT EXISTS customer_documents_document_number_idx ON customer_documents ("documentNumber");
    CREATE INDEX IF NOT EXISTS customer_documents_deleted_at_idx ON customer_documents ("deletedAt");
  `);

  await sequelize.query(`
    CREATE TABLE IF NOT EXISTS customer_kyc (
      id SERIAL PRIMARY KEY,
      uuid UUID NOT NULL UNIQUE DEFAULT gen_random_uuid(),
      version INTEGER NOT NULL DEFAULT 1,
      metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
      attributes JSONB NOT NULL DEFAULT '{}'::jsonb,
      "createdBy" INTEGER,
      "updatedBy" INTEGER,
      "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "deletedAt" TIMESTAMP WITH TIME ZONE,
      "customerId" INTEGER NOT NULL REFERENCES customers(id) ON UPDATE CASCADE ON DELETE CASCADE,
      "idType" VARCHAR(32) NOT NULL,
      "idNumber" VARCHAR(128),
      "verificationStatus" VARCHAR(32) NOT NULL DEFAULT 'DRAFT',
      "verifiedBy" INTEGER,
      "verifiedAt" TIMESTAMP WITH TIME ZONE,
      "expiresAt" TIMESTAMP WITH TIME ZONE,
      remarks TEXT,
      "documentId" INTEGER
    );
    CREATE INDEX IF NOT EXISTS customer_kyc_customer_id_idx ON customer_kyc ("customerId");
    CREATE INDEX IF NOT EXISTS customer_kyc_id_type_idx ON customer_kyc ("idType");
    CREATE INDEX IF NOT EXISTS customer_kyc_verification_status_idx ON customer_kyc ("verificationStatus");
    CREATE INDEX IF NOT EXISTS customer_kyc_id_number_idx ON customer_kyc ("idNumber");
    CREATE INDEX IF NOT EXISTS customer_kyc_pan_idx
      ON customer_kyc ("idNumber") WHERE "idType" = 'PAN' AND "deletedAt" IS NULL;
    CREATE INDEX IF NOT EXISTS customer_kyc_aadhaar_idx
      ON customer_kyc ("idNumber") WHERE "idType" = 'AADHAAR' AND "deletedAt" IS NULL;
    CREATE INDEX IF NOT EXISTS customer_kyc_gst_idx
      ON customer_kyc ("idNumber") WHERE "idType" = 'GST' AND "deletedAt" IS NULL;
    CREATE UNIQUE INDEX IF NOT EXISTS customer_kyc_customer_id_type_uidx
      ON customer_kyc ("customerId", "idType") WHERE "deletedAt" IS NULL;
    CREATE INDEX IF NOT EXISTS customer_kyc_deleted_at_idx ON customer_kyc ("deletedAt");
  `);

  await sequelize.query(`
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

  await sequelize.query(`
    CREATE TABLE IF NOT EXISTS customer_relationships (
      id SERIAL PRIMARY KEY,
      uuid UUID NOT NULL UNIQUE DEFAULT gen_random_uuid(),
      version INTEGER NOT NULL DEFAULT 1,
      metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
      attributes JSONB NOT NULL DEFAULT '{}'::jsonb,
      "createdBy" INTEGER,
      "updatedBy" INTEGER,
      "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "deletedAt" TIMESTAMP WITH TIME ZONE,
      "customerId" INTEGER NOT NULL REFERENCES customers(id) ON UPDATE CASCADE ON DELETE CASCADE,
      "relatedCustomerId" INTEGER REFERENCES customers(id) ON UPDATE CASCADE ON DELETE SET NULL,
      "relationshipType" VARCHAR(32) NOT NULL,
      "relatedDisplayName" VARCHAR(255),
      "relatedPhone" VARCHAR(32),
      "relatedEmail" VARCHAR(255),
      "sharePercent" DECIMAL(5,2),
      "isPrimary" BOOLEAN NOT NULL DEFAULT false,
      "effectiveFrom" DATE,
      "effectiveTo" DATE,
      remarks TEXT
    );
    CREATE INDEX IF NOT EXISTS customer_relationships_customer_id_idx ON customer_relationships ("customerId");
    CREATE INDEX IF NOT EXISTS customer_relationships_related_customer_id_idx ON customer_relationships ("relatedCustomerId");
    CREATE INDEX IF NOT EXISTS customer_relationships_type_idx ON customer_relationships ("relationshipType");
    CREATE INDEX IF NOT EXISTS customer_relationships_deleted_at_idx ON customer_relationships ("deletedAt");
  `);

  await sequelize.query(`
    CREATE TABLE IF NOT EXISTS customer_notes (
      id SERIAL PRIMARY KEY,
      uuid UUID NOT NULL UNIQUE DEFAULT gen_random_uuid(),
      version INTEGER NOT NULL DEFAULT 1,
      metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
      attributes JSONB NOT NULL DEFAULT '{}'::jsonb,
      "createdBy" INTEGER,
      "updatedBy" INTEGER,
      "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "deletedAt" TIMESTAMP WITH TIME ZONE,
      "customerId" INTEGER NOT NULL REFERENCES customers(id) ON UPDATE CASCADE ON DELETE CASCADE,
      title VARCHAR(255),
      body TEXT NOT NULL,
      visibility VARCHAR(32) NOT NULL DEFAULT 'INTERNAL',
      "noteType" VARCHAR(32) NOT NULL DEFAULT 'GENERAL',
      "isPinned" BOOLEAN NOT NULL DEFAULT false
    );
    CREATE INDEX IF NOT EXISTS customer_notes_customer_id_idx ON customer_notes ("customerId");
    CREATE INDEX IF NOT EXISTS customer_notes_visibility_idx ON customer_notes ("visibility");
    CREATE INDEX IF NOT EXISTS customer_notes_created_at_idx ON customer_notes ("createdAt");
    CREATE INDEX IF NOT EXISTS customer_notes_deleted_at_idx ON customer_notes ("deletedAt");
  `);

  await sequelize.query(`
    CREATE TABLE IF NOT EXISTS customer_timeline (
      id SERIAL PRIMARY KEY,
      uuid UUID NOT NULL UNIQUE DEFAULT gen_random_uuid(),
      version INTEGER NOT NULL DEFAULT 1,
      metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
      attributes JSONB NOT NULL DEFAULT '{}'::jsonb,
      "createdBy" INTEGER,
      "updatedBy" INTEGER,
      "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "deletedAt" TIMESTAMP WITH TIME ZONE,
      "customerId" INTEGER NOT NULL REFERENCES customers(id) ON UPDATE CASCADE ON DELETE CASCADE,
      "eventType" VARCHAR(64) NOT NULL,
      "actorUserId" INTEGER,
      remarks TEXT,
      title VARCHAR(255)
    );
    CREATE INDEX IF NOT EXISTS customer_timeline_customer_id_idx ON customer_timeline ("customerId");
    CREATE INDEX IF NOT EXISTS customer_timeline_event_type_idx ON customer_timeline ("eventType");
    CREATE INDEX IF NOT EXISTS customer_timeline_created_at_idx ON customer_timeline ("createdAt");
    CREATE INDEX IF NOT EXISTS customer_timeline_deleted_at_idx ON customer_timeline ("deletedAt");
  `);

  await sequelize.query(`
    CREATE TABLE IF NOT EXISTS customer_status_history (
      id SERIAL PRIMARY KEY,
      uuid UUID NOT NULL UNIQUE DEFAULT gen_random_uuid(),
      version INTEGER NOT NULL DEFAULT 1,
      metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
      attributes JSONB NOT NULL DEFAULT '{}'::jsonb,
      "createdBy" INTEGER,
      "updatedBy" INTEGER,
      "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "deletedAt" TIMESTAMP WITH TIME ZONE,
      "customerId" INTEGER NOT NULL REFERENCES customers(id) ON UPDATE CASCADE ON DELETE CASCADE,
      "fromStatus" VARCHAR(32),
      "toStatus" VARCHAR(32) NOT NULL,
      "transitionType" VARCHAR(32),
      "actorUserId" INTEGER,
      reason TEXT
    );
    CREATE INDEX IF NOT EXISTS customer_status_history_customer_id_idx ON customer_status_history ("customerId");
    CREATE INDEX IF NOT EXISTS customer_status_history_to_status_idx ON customer_status_history ("toStatus");
    CREATE INDEX IF NOT EXISTS customer_status_history_created_at_idx ON customer_status_history ("createdAt");
    CREATE INDEX IF NOT EXISTS customer_status_history_deleted_at_idx ON customer_status_history ("deletedAt");
  `);

  await sequelize.query(`
    CREATE TABLE IF NOT EXISTS customer_tags (
      id SERIAL PRIMARY KEY,
      uuid UUID NOT NULL UNIQUE DEFAULT gen_random_uuid(),
      version INTEGER NOT NULL DEFAULT 1,
      metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
      attributes JSONB NOT NULL DEFAULT '{}'::jsonb,
      "createdBy" INTEGER,
      "updatedBy" INTEGER,
      "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "deletedAt" TIMESTAMP WITH TIME ZONE,
      "customerId" INTEGER NOT NULL REFERENCES customers(id) ON UPDATE CASCADE ON DELETE CASCADE,
      "tagName" VARCHAR(128) NOT NULL,
      color VARCHAR(32),
      description TEXT
    );
    CREATE INDEX IF NOT EXISTS customer_tags_customer_id_idx ON customer_tags ("customerId");
    CREATE INDEX IF NOT EXISTS customer_tags_tag_name_idx ON customer_tags ("tagName");
    CREATE UNIQUE INDEX IF NOT EXISTS customer_tags_customer_tag_uidx
      ON customer_tags ("customerId", "tagName") WHERE "deletedAt" IS NULL;
    CREATE INDEX IF NOT EXISTS customer_tags_deleted_at_idx ON customer_tags ("deletedAt");
  `);

  await sequelize.query(`
    CREATE TABLE IF NOT EXISTS customer_preferences (
      id SERIAL PRIMARY KEY,
      uuid UUID NOT NULL UNIQUE DEFAULT gen_random_uuid(),
      version INTEGER NOT NULL DEFAULT 1,
      metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
      attributes JSONB NOT NULL DEFAULT '{}'::jsonb,
      "createdBy" INTEGER,
      "updatedBy" INTEGER,
      "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "deletedAt" TIMESTAMP WITH TIME ZONE,
      "customerId" INTEGER NOT NULL REFERENCES customers(id) ON UPDATE CASCADE ON DELETE CASCADE,
      "preferredLanguage" VARCHAR(32),
      "preferredLocations" JSONB NOT NULL DEFAULT '[]'::jsonb,
      "budgetMin" DECIMAL(15,2),
      "budgetMax" DECIMAL(15,2),
      "preferredPropertyType" VARCHAR(64),
      "preferredPlotSizeMin" DECIMAL(12,2),
      "preferredPlotSizeMax" DECIMAL(12,2),
      "interestedVentureRefs" JSONB NOT NULL DEFAULT '[]'::jsonb,
      "interestedLayoutRefs" JSONB NOT NULL DEFAULT '[]'::jsonb,
      "notificationPreferences" JSONB NOT NULL DEFAULT '{}'::jsonb
    );
    CREATE UNIQUE INDEX IF NOT EXISTS customer_preferences_customer_id_uidx
      ON customer_preferences ("customerId") WHERE "deletedAt" IS NULL;
    CREATE INDEX IF NOT EXISTS customer_preferences_customer_id_idx ON customer_preferences ("customerId");
    CREATE INDEX IF NOT EXISTS customer_preferences_deleted_at_idx ON customer_preferences ("deletedAt");
  `);

  await sequelize.query(`
    CREATE TABLE IF NOT EXISTS customer_communication_preferences (
      id SERIAL PRIMARY KEY,
      uuid UUID NOT NULL UNIQUE DEFAULT gen_random_uuid(),
      version INTEGER NOT NULL DEFAULT 1,
      metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
      attributes JSONB NOT NULL DEFAULT '{}'::jsonb,
      "createdBy" INTEGER,
      "updatedBy" INTEGER,
      "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "deletedAt" TIMESTAMP WITH TIME ZONE,
      "customerId" INTEGER NOT NULL REFERENCES customers(id) ON UPDATE CASCADE ON DELETE CASCADE,
      "preferredCommunicationMethod" VARCHAR(32),
      "preferredLanguage" VARCHAR(32),
      "doNotContact" BOOLEAN NOT NULL DEFAULT false,
      "lastCallAt" TIMESTAMP WITH TIME ZONE,
      "lastSmsAt" TIMESTAMP WITH TIME ZONE,
      "lastEmailAt" TIMESTAMP WITH TIME ZONE,
      "lastWhatsAppAt" TIMESTAMP WITH TIME ZONE
    );
    CREATE UNIQUE INDEX IF NOT EXISTS customer_communication_preferences_customer_id_uidx
      ON customer_communication_preferences ("customerId") WHERE "deletedAt" IS NULL;
    CREATE INDEX IF NOT EXISTS customer_communication_preferences_customer_id_idx
      ON customer_communication_preferences ("customerId");
    CREATE INDEX IF NOT EXISTS customer_communication_preferences_dnc_idx
      ON customer_communication_preferences ("doNotContact");
    CREATE INDEX IF NOT EXISTS customer_communication_preferences_deleted_at_idx
      ON customer_communication_preferences ("deletedAt");
  `);

  await sequelize.query(`
    CREATE TABLE IF NOT EXISTS customer_role_assignments (
      id SERIAL PRIMARY KEY,
      uuid UUID NOT NULL UNIQUE DEFAULT gen_random_uuid(),
      version INTEGER NOT NULL DEFAULT 1,
      metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
      attributes JSONB NOT NULL DEFAULT '{}'::jsonb,
      "createdBy" INTEGER,
      "updatedBy" INTEGER,
      "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "deletedAt" TIMESTAMP WITH TIME ZONE,
      "customerId" INTEGER NOT NULL REFERENCES customers(id) ON UPDATE CASCADE ON DELETE CASCADE,
      role VARCHAR(32) NOT NULL,
      "isPrimary" BOOLEAN NOT NULL DEFAULT false
    );
    CREATE INDEX IF NOT EXISTS customer_role_assignments_customer_id_idx ON customer_role_assignments ("customerId");
    CREATE INDEX IF NOT EXISTS customer_role_assignments_role_idx ON customer_role_assignments ("role");
    CREATE UNIQUE INDEX IF NOT EXISTS customer_role_assignments_customer_role_uidx
      ON customer_role_assignments ("customerId", "role") WHERE "deletedAt" IS NULL;
    CREATE INDEX IF NOT EXISTS customer_role_assignments_deleted_at_idx ON customer_role_assignments ("deletedAt");
  `);

  await sequelize.query(`
    CREATE TABLE IF NOT EXISTS customer_merge_history (
      id SERIAL PRIMARY KEY,
      uuid UUID NOT NULL UNIQUE DEFAULT gen_random_uuid(),
      version INTEGER NOT NULL DEFAULT 1,
      metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
      attributes JSONB NOT NULL DEFAULT '{}'::jsonb,
      "createdBy" INTEGER,
      "updatedBy" INTEGER,
      "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "deletedAt" TIMESTAMP WITH TIME ZONE,
      "primaryCustomerId" INTEGER NOT NULL REFERENCES customers(id) ON UPDATE CASCADE ON DELETE RESTRICT,
      "mergedCustomerId" INTEGER NOT NULL REFERENCES customers(id) ON UPDATE CASCADE ON DELETE RESTRICT,
      "mergedBy" INTEGER,
      "mergedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
      reason TEXT
    );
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

/**
 * Phase 7 Reports Module — Milestone 1 metadata foundation (idempotent).
 * Metadata tables only — no FKs to Venture/Layout/Plot/Booking/Payment/Customer.
 */
async function migrateReportsModuleV1() {
  await sequelize.query('CREATE EXTENSION IF NOT EXISTS "pgcrypto";');

  await sequelize.query(`
    DO $$ BEGIN
      CREATE TYPE "enum_reports_report_category" AS ENUM (
        'SALES','BOOKING','PAYMENT','COLLECTION','OUTSTANDING','CUSTOMER','CUSTOMER_GROWTH',
        'PLOT_AVAILABILITY','PLOT_INVENTORY','VENTURE_PERFORMANCE','LAYOUT_OCCUPANCY',
        'REVENUE','CASH_FLOW','PAYMENT_METHOD','BOOKING_CONVERSION','CANCELLATION',
        'REGISTRATION','DAILY','WEEKLY','MONTHLY','QUARTERLY','YEARLY','CUSTOM'
      );
    EXCEPTION WHEN duplicate_object THEN NULL;
    END $$;
    DO $$ BEGIN
      CREATE TYPE "enum_reports_report_type" AS ENUM (
        'TABULAR','KPI','CHART','DASHBOARD','SUMMARY','CUSTOM'
      );
    EXCEPTION WHEN duplicate_object THEN NULL;
    END $$;
    DO $$ BEGIN
      CREATE TYPE "enum_reports_execution_status" AS ENUM (
        'QUEUED','RUNNING','SUCCEEDED','FAILED','CANCELLED'
      );
    EXCEPTION WHEN duplicate_object THEN NULL;
    END $$;
    DO $$ BEGIN
      CREATE TYPE "enum_reports_export_status" AS ENUM (
        'QUEUED','PROCESSING','READY','FAILED','EXPIRED','CANCELLED'
      );
    EXCEPTION WHEN duplicate_object THEN NULL;
    END $$;
    DO $$ BEGIN
      CREATE TYPE "enum_reports_export_format" AS ENUM (
        'CSV','XLSX','PDF','PRINT'
      );
    EXCEPTION WHEN duplicate_object THEN NULL;
    END $$;
  `);

  await sequelize.query(`
    CREATE TABLE IF NOT EXISTS report_definitions (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      "reportRef" VARCHAR(64) NOT NULL UNIQUE,
      "reportCode" VARCHAR(64) NOT NULL,
      "reportName" VARCHAR(255) NOT NULL,
      category "enum_reports_report_category" NOT NULL DEFAULT 'CUSTOM',
      description TEXT,
      "reportType" "enum_reports_report_type" NOT NULL DEFAULT 'TABULAR',
      "supportedFilters" JSONB NOT NULL DEFAULT '[]'::jsonb,
      "supportedColumns" JSONB NOT NULL DEFAULT '[]'::jsonb,
      "defaultSort" VARCHAR(128),
      "cacheTtlSeconds" INTEGER NOT NULL DEFAULT 0,
      "isExportable" BOOLEAN NOT NULL DEFAULT true,
      "isSchedulable" BOOLEAN NOT NULL DEFAULT false,
      "isActive" BOOLEAN NOT NULL DEFAULT true,
      version INTEGER NOT NULL DEFAULT 1,
      metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
      attributes JSONB NOT NULL DEFAULT '{}'::jsonb,
      "createdBy" INTEGER,
      "updatedBy" INTEGER,
      "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "deletedAt" TIMESTAMP WITH TIME ZONE
    );
    CREATE INDEX IF NOT EXISTS report_definitions_report_ref_idx ON report_definitions ("reportRef");
    CREATE INDEX IF NOT EXISTS report_definitions_report_code_idx ON report_definitions ("reportCode");
    CREATE INDEX IF NOT EXISTS report_definitions_category_idx ON report_definitions ("category");
    CREATE INDEX IF NOT EXISTS report_definitions_report_type_idx ON report_definitions ("reportType");
    CREATE INDEX IF NOT EXISTS report_definitions_is_active_idx ON report_definitions ("isActive");
    CREATE INDEX IF NOT EXISTS report_definitions_deleted_at_idx ON report_definitions ("deletedAt");
    CREATE UNIQUE INDEX IF NOT EXISTS report_definitions_report_code_uidx
      ON report_definitions ("reportCode") WHERE "deletedAt" IS NULL;
  `);

  await sequelize.query(`
    CREATE TABLE IF NOT EXISTS dashboard_summaries (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      "dashboardRef" VARCHAR(64) NOT NULL UNIQUE,
      "dashboardName" VARCHAR(255) NOT NULL,
      "widgetDefinitions" JSONB NOT NULL DEFAULT '[]'::jsonb,
      "layoutConfig" JSONB NOT NULL DEFAULT '{}'::jsonb,
      version INTEGER NOT NULL DEFAULT 1,
      metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
      attributes JSONB NOT NULL DEFAULT '{}'::jsonb,
      "createdBy" INTEGER,
      "updatedBy" INTEGER,
      "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "deletedAt" TIMESTAMP WITH TIME ZONE
    );
    CREATE INDEX IF NOT EXISTS dashboard_summaries_dashboard_ref_idx ON dashboard_summaries ("dashboardRef");
    CREATE INDEX IF NOT EXISTS dashboard_summaries_deleted_at_idx ON dashboard_summaries ("deletedAt");
  `);

  await sequelize.query(`
    CREATE TABLE IF NOT EXISTS saved_report_filters (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      "filterRef" VARCHAR(64) NOT NULL UNIQUE,
      "reportDefinitionId" UUID NOT NULL REFERENCES report_definitions(id) ON UPDATE CASCADE ON DELETE CASCADE,
      "filterName" VARCHAR(255) NOT NULL,
      "filterConfig" JSONB NOT NULL DEFAULT '{}'::jsonb,
      "isDefault" BOOLEAN NOT NULL DEFAULT false,
      "ownerUserId" INTEGER,
      version INTEGER NOT NULL DEFAULT 1,
      metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
      attributes JSONB NOT NULL DEFAULT '{}'::jsonb,
      "createdBy" INTEGER,
      "updatedBy" INTEGER,
      "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "deletedAt" TIMESTAMP WITH TIME ZONE
    );
    CREATE INDEX IF NOT EXISTS saved_report_filters_filter_ref_idx ON saved_report_filters ("filterRef");
    CREATE INDEX IF NOT EXISTS saved_report_filters_report_definition_id_idx
      ON saved_report_filters ("reportDefinitionId");
    CREATE INDEX IF NOT EXISTS saved_report_filters_owner_user_id_idx ON saved_report_filters ("ownerUserId");
    CREATE INDEX IF NOT EXISTS saved_report_filters_deleted_at_idx ON saved_report_filters ("deletedAt");
  `);

  await sequelize.query(`
    CREATE TABLE IF NOT EXISTS report_executions (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      "executionRef" VARCHAR(64) NOT NULL UNIQUE,
      "reportDefinitionId" UUID NOT NULL REFERENCES report_definitions(id) ON UPDATE CASCADE ON DELETE RESTRICT,
      "requestedBy" INTEGER,
      "executionStatus" "enum_reports_execution_status" NOT NULL DEFAULT 'QUEUED',
      "startedAt" TIMESTAMP WITH TIME ZONE,
      "completedAt" TIMESTAMP WITH TIME ZONE,
      "durationMs" INTEGER,
      "filtersApplied" JSONB NOT NULL DEFAULT '{}'::jsonb,
      "resultSummary" JSONB NOT NULL DEFAULT '{}'::jsonb,
      "requestId" VARCHAR(128),
      version INTEGER NOT NULL DEFAULT 1,
      metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
      attributes JSONB NOT NULL DEFAULT '{}'::jsonb,
      "createdBy" INTEGER,
      "updatedBy" INTEGER,
      "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "deletedAt" TIMESTAMP WITH TIME ZONE
    );
    CREATE INDEX IF NOT EXISTS report_executions_execution_ref_idx ON report_executions ("executionRef");
    CREATE INDEX IF NOT EXISTS report_executions_report_definition_id_idx
      ON report_executions ("reportDefinitionId");
    CREATE INDEX IF NOT EXISTS report_executions_execution_status_idx ON report_executions ("executionStatus");
    CREATE INDEX IF NOT EXISTS report_executions_request_id_idx ON report_executions ("requestId");
    CREATE INDEX IF NOT EXISTS report_executions_requested_by_idx ON report_executions ("requestedBy");
    CREATE INDEX IF NOT EXISTS report_executions_started_at_idx ON report_executions ("startedAt");
    CREATE INDEX IF NOT EXISTS report_executions_deleted_at_idx ON report_executions ("deletedAt");
  `);

  await sequelize.query(`
    CREATE TABLE IF NOT EXISTS report_exports (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      "exportRef" VARCHAR(64) NOT NULL UNIQUE,
      "executionId" UUID NOT NULL REFERENCES report_executions(id) ON UPDATE CASCADE ON DELETE CASCADE,
      "exportFormat" "enum_reports_export_format" NOT NULL DEFAULT 'CSV',
      "exportStatus" "enum_reports_export_status" NOT NULL DEFAULT 'QUEUED',
      "fileName" VARCHAR(512),
      "requestedBy" INTEGER,
      "expiresAt" TIMESTAMP WITH TIME ZONE,
      version INTEGER NOT NULL DEFAULT 1,
      metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
      attributes JSONB NOT NULL DEFAULT '{}'::jsonb,
      "createdBy" INTEGER,
      "updatedBy" INTEGER,
      "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "deletedAt" TIMESTAMP WITH TIME ZONE
    );
    CREATE INDEX IF NOT EXISTS report_exports_export_ref_idx ON report_exports ("exportRef");
    CREATE INDEX IF NOT EXISTS report_exports_execution_id_idx ON report_exports ("executionId");
    CREATE INDEX IF NOT EXISTS report_exports_export_status_idx ON report_exports ("exportStatus");
    CREATE INDEX IF NOT EXISTS report_exports_export_format_idx ON report_exports ("exportFormat");
    CREATE INDEX IF NOT EXISTS report_exports_requested_by_idx ON report_exports ("requestedBy");
    CREATE INDEX IF NOT EXISTS report_exports_expires_at_idx ON report_exports ("expiresAt");
    CREATE INDEX IF NOT EXISTS report_exports_deleted_at_idx ON report_exports ("deletedAt");
  `);
}

module.exports = {
  ensureUserHierarchyEnums,
  migrateUsersTable,
  migrateAssignmentTables,
  migrateSalesAssignmentTables,
  migrateMarketplaceTables,
  migrateMeetingManagementTables,
  migrateBusinessAlertCenterTables,
  migrateWebsiteCmsTables,
  migrateSalesCrmPlotTables,
  migrateAgentPortalTables,
  migrateFinanceRegistrationTables,
  migrateVentureModuleV2,
  migrateLayoutModuleV2,
  migratePlotModuleV1,
  migrateBookingModuleV1,
  migratePaymentModuleV1,
  migrateCustomerModuleV1,
  migrateReportsModuleV1,
  cleanupSiteVisitWorkflowEnums,
  ensureDefaultAdmin,
};
