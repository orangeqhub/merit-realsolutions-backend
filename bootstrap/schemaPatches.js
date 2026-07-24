'use strict';

const { sequelize, User } = require('../models');
const { ROLES } = require('../constants/hierarchy');

async function ensureUserHierarchyEnums() {
  const roleValues = [
    'AREA_BUSINESS_PARTNER',
    'AREA_BUSINESS_COORDINATOR',
    'AREA_BUSINESS_EXECUTIVE',
    'CHANNEL_AGENT',
  ];
  for (const value of roleValues) {
    await sequelize.query(`ALTER TYPE "enum_Users_role" ADD VALUE IF NOT EXISTS '${value}'`);
  }
  await sequelize.query(`ALTER TYPE "enum_Users_status" ADD VALUE IF NOT EXISTS 'LOCKED'`);
  await sequelize.query(`ALTER TYPE "enum_Users_status" ADD VALUE IF NOT EXISTS 'PENDING'`);
}

async function migrateUsersTable() {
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
    UPDATE "Users" SET role = 'AREA_BUSINESS_PARTNER' WHERE role = 'CHANNEL_PARTNER';
    UPDATE "Users" SET role = 'AREA_BUSINESS_COORDINATOR' WHERE role = 'SUB_AGENT';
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
  await sequelize.query(`
    ALTER TABLE "EntityAssignments" ADD COLUMN IF NOT EXISTS "assigneeUserId" INTEGER;
    ALTER TABLE "Properties" ADD COLUMN IF NOT EXISTS "assigneeUserId" INTEGER;
    ALTER TABLE "partner_property_assignments" ADD COLUMN IF NOT EXISTS "assigneeUserId" INTEGER;
    ALTER TABLE "partner_venture_assignments" ADD COLUMN IF NOT EXISTS "assigneeUserId" INTEGER;
    ALTER TABLE "partner_customer_assignments" ADD COLUMN IF NOT EXISTS "customerUserId" INTEGER;
    ALTER TABLE "partner_customer_assignments" ADD COLUMN IF NOT EXISTS "assigneeUserId" INTEGER;
    ALTER TABLE "partner_leads" ADD COLUMN IF NOT EXISTS "assigneeUserId" INTEGER;
    ALTER TABLE "partner_leads" ADD COLUMN IF NOT EXISTS "customerUserId" INTEGER;
    ALTER TABLE "partner_meetings" ADD COLUMN IF NOT EXISTS "assigneeUserId" INTEGER;
    ALTER TABLE "partner_meetings" ADD COLUMN IF NOT EXISTS "customerUserId" INTEGER;
    ALTER TABLE "PropertyEnquiries" ADD COLUMN IF NOT EXISTS "assigneeUserId" INTEGER;
    ALTER TABLE "PropertyBookingRequests" ADD COLUMN IF NOT EXISTS "assigneeUserId" INTEGER;
    ALTER TABLE "Bookings" ADD COLUMN IF NOT EXISTS "assigneeUserId" INTEGER;
  `);

  await sequelize.query(`
    DELETE FROM "EntityAssignments" WHERE "assigneeUserId" IS NULL;
    DELETE FROM partner_property_assignments WHERE "assigneeUserId" IS NULL;
    DELETE FROM partner_venture_assignments WHERE "assigneeUserId" IS NULL;
    DELETE FROM partner_customer_assignments WHERE "assigneeUserId" IS NULL;
  `);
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
  await sequelize.query(`
    ALTER TABLE "PropertyEnquiries" ADD COLUMN IF NOT EXISTS "alternateMobile" VARCHAR(32);
    ALTER TABLE "PropertyEnquiries" ADD COLUMN IF NOT EXISTS state VARCHAR(64);
    ALTER TABLE "PropertyEnquiries" ADD COLUMN IF NOT EXISTS "customerUserId" INTEGER;
    ALTER TABLE "PropertyEnquiries" ADD COLUMN IF NOT EXISTS purpose VARCHAR(32);
    ALTER TABLE "PropertyEnquiries" ADD COLUMN IF NOT EXISTS "needSiteVisit" BOOLEAN DEFAULT false;
    ALTER TABLE "PropertyEnquiries" ADD COLUMN IF NOT EXISTS "preferredSiteVisitDate" DATE;
    ALTER TABLE "PropertyEnquiries" ADD COLUMN IF NOT EXISTS "preferredTime" VARCHAR(64);
    ALTER TABLE "PropertyEnquiries" ADD COLUMN IF NOT EXISTS "additionalNotes" TEXT;
    ALTER TABLE "PropertyEnquiries" ADD COLUMN IF NOT EXISTS "assignmentSource" VARCHAR(64);
    ALTER TABLE "Bookings" ADD COLUMN IF NOT EXISTS "customerUserId" INTEGER;
    ALTER TABLE "Properties" ADD COLUMN IF NOT EXISTS "listingPurpose" VARCHAR(64);
    ALTER TABLE "Properties" ADD COLUMN IF NOT EXISTS "possessionStatus" VARCHAR(64);
    ALTER TABLE "Properties" ADD COLUMN IF NOT EXISTS "propertyListedBy" VARCHAR(64);
    ALTER TABLE "Properties" ADD COLUMN IF NOT EXISTS "builderId" INTEGER;
    ALTER TABLE "Properties" ADD COLUMN IF NOT EXISTS "listedByName" VARCHAR(255);
    ALTER TABLE partner_meetings ADD COLUMN IF NOT EXISTS "propertyEnquiryId" INTEGER;
    ALTER TABLE "PropertyEnquiries" ADD COLUMN IF NOT EXISTS "deletedAt" TIMESTAMP WITH TIME ZONE;
    ALTER TABLE partner_meetings ADD COLUMN IF NOT EXISTS "deletedAt" TIMESTAMP WITH TIME ZONE;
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
  await sequelize.query(`
    CREATE TABLE IF NOT EXISTS user_alert_states (
      id SERIAL PRIMARY KEY,
      "userId" INTEGER NOT NULL REFERENCES "Users"(id) ON DELETE CASCADE,
      "alertKey" VARCHAR(128) NOT NULL,
      "notificationId" INTEGER REFERENCES partner_notifications(id) ON DELETE SET NULL,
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
      "notificationId" INTEGER REFERENCES partner_notifications(id) ON DELETE SET NULL,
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

  await sequelize.query(`
    INSERT INTO partner_meeting_participants ("meetingId", "userId", role, "createdAt", "updatedAt")
    SELECT m.id, m."assigneeUserId", u.role, NOW(), NOW()
    FROM partner_meetings m
    INNER JOIN "Users" u ON u.id = m."assigneeUserId"
    WHERE m."assigneeUserId" IS NOT NULL
    ON CONFLICT ("meetingId", "userId") DO NOTHING;
  `);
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
  await sequelize.query(`
    ALTER TABLE partner_leads ADD COLUMN IF NOT EXISTS "layoutRef" VARCHAR(255);
    ALTER TABLE partner_leads ADD COLUMN IF NOT EXISTS "layoutName" VARCHAR(255);
    ALTER TABLE partner_leads ADD COLUMN IF NOT EXISTS "plotRef" VARCHAR(255);
    ALTER TABLE partner_leads ADD COLUMN IF NOT EXISTS "plotNumber" VARCHAR(64);
    ALTER TABLE partner_followups ADD COLUMN IF NOT EXISTS channel VARCHAR(32) DEFAULT 'CALL';
  `);
}

async function migrateAgentPortalTables() {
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
  await sequelize.query(`
    ALTER TABLE "Bookings" ADD COLUMN IF NOT EXISTS "discountAmount" DECIMAL(15,2) DEFAULT 0;
    ALTER TABLE "Bookings" ADD COLUMN IF NOT EXISTS "lateFeeAmount" DECIMAL(15,2) DEFAULT 0;
    ALTER TABLE "Bookings" ADD COLUMN IF NOT EXISTS "registrationCharges" DECIMAL(15,2) DEFAULT 0;
    ALTER TABLE "Bookings" ADD COLUMN IF NOT EXISTS "stampDuty" DECIMAL(15,2) DEFAULT 0;

    ALTER TABLE "Payments" ADD COLUMN IF NOT EXISTS metadata JSONB DEFAULT '{}'::jsonb;
    ALTER TABLE "Payments" ADD COLUMN IF NOT EXISTS "receiptType" VARCHAR(32);
    ALTER TABLE "Payments" ADD COLUMN IF NOT EXISTS "deletedAt" TIMESTAMP WITH TIME ZONE;
    ALTER TABLE "Payments" ADD COLUMN IF NOT EXISTS "deletedByUserId" INTEGER;

    ALTER TABLE sale_legal_documents ADD COLUMN IF NOT EXISTS version INTEGER DEFAULT 1;
    ALTER TABLE sale_legal_documents ADD COLUMN IF NOT EXISTS "previousDocumentId" INTEGER;
    ALTER TABLE sale_legal_documents ADD COLUMN IF NOT EXISTS "deletedAt" TIMESTAMP WITH TIME ZONE;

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
  cleanupSiteVisitWorkflowEnums,
  ensureDefaultAdmin,
};
