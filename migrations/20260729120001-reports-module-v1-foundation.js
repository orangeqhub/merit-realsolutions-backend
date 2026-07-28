'use strict';

/**
 * Phase 7 Reports Module — Milestone 1 database foundation.
 *
 * Additive metadata only:
 * - report_definitions, dashboard_summaries, saved_report_filters,
 *   report_executions, report_exports
 * - PostgreSQL ENUMs for category/type/execution/export
 *
 * Does NOT:
 * - Duplicate Venture / Layout / Plot / Booking / Payment / Customer data
 * - Create views, materialized views, triggers, cache, or business tables
 * - Add FKs to upstream business modules
 *
 * Does NOT implement models, services, engines, or runtime logic.
 */

async function tableExists(queryInterface, tableName) {
  const tables = await queryInterface.showAllTables();
  const names = tables.map((t) => (typeof t === 'string' ? t : t.tableName || t.table_name));
  return names.includes(tableName);
}

async function ensureEnum(queryInterface, typeName, values) {
  const list = values.map((v) => `'${v}'`).join(', ');
  await queryInterface.sequelize.query(`
    DO $$ BEGIN
      CREATE TYPE "${typeName}" AS ENUM (${list});
    EXCEPTION
      WHEN duplicate_object THEN NULL;
    END $$;
  `);
}

function auditColumns(Sequelize) {
  return {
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

function uuidPk(Sequelize) {
  return {
    id: {
      type: Sequelize.UUID,
      primaryKey: true,
      allowNull: false,
      defaultValue: Sequelize.literal('gen_random_uuid()'),
    },
  };
}

async function ensureEnums(queryInterface) {
  await ensureEnum(queryInterface, 'enum_reports_report_category', [
    'SALES',
    'BOOKING',
    'PAYMENT',
    'COLLECTION',
    'OUTSTANDING',
    'CUSTOMER',
    'CUSTOMER_GROWTH',
    'PLOT_AVAILABILITY',
    'PLOT_INVENTORY',
    'VENTURE_PERFORMANCE',
    'LAYOUT_OCCUPANCY',
    'REVENUE',
    'CASH_FLOW',
    'PAYMENT_METHOD',
    'BOOKING_CONVERSION',
    'CANCELLATION',
    'REGISTRATION',
    'DAILY',
    'WEEKLY',
    'MONTHLY',
    'QUARTERLY',
    'YEARLY',
    'CUSTOM',
  ]);

  await ensureEnum(queryInterface, 'enum_reports_report_type', [
    'TABULAR',
    'KPI',
    'CHART',
    'DASHBOARD',
    'SUMMARY',
    'CUSTOM',
  ]);

  await ensureEnum(queryInterface, 'enum_reports_execution_status', [
    'QUEUED',
    'RUNNING',
    'SUCCEEDED',
    'FAILED',
    'CANCELLED',
  ]);

  await ensureEnum(queryInterface, 'enum_reports_export_status', [
    'QUEUED',
    'PROCESSING',
    'READY',
    'FAILED',
    'EXPIRED',
    'CANCELLED',
  ]);

  await ensureEnum(queryInterface, 'enum_reports_export_format', [
    'CSV',
    'XLSX',
    'PDF',
    'PRINT',
  ]);
}

async function createReportDefinitions(queryInterface, Sequelize) {
  if (await tableExists(queryInterface, 'report_definitions')) return;

  await queryInterface.createTable('report_definitions', {
    ...uuidPk(Sequelize),
    reportRef: {
      type: Sequelize.STRING(64),
      allowNull: false,
      unique: true,
    },
    reportCode: {
      type: Sequelize.STRING(64),
      allowNull: false,
    },
    reportName: {
      type: Sequelize.STRING(255),
      allowNull: false,
    },
    category: {
      type: 'enum_reports_report_category',
      allowNull: false,
      defaultValue: 'CUSTOM',
    },
    description: { type: Sequelize.TEXT, allowNull: true },
    reportType: {
      type: 'enum_reports_report_type',
      allowNull: false,
      defaultValue: 'TABULAR',
    },
    supportedFilters: {
      type: Sequelize.JSONB,
      allowNull: false,
      defaultValue: [],
    },
    supportedColumns: {
      type: Sequelize.JSONB,
      allowNull: false,
      defaultValue: [],
    },
    defaultSort: { type: Sequelize.STRING(128), allowNull: true },
    cacheTtlSeconds: {
      type: Sequelize.INTEGER,
      allowNull: false,
      defaultValue: 0,
    },
    isExportable: {
      type: Sequelize.BOOLEAN,
      allowNull: false,
      defaultValue: true,
    },
    isSchedulable: {
      type: Sequelize.BOOLEAN,
      allowNull: false,
      defaultValue: false,
    },
    isActive: {
      type: Sequelize.BOOLEAN,
      allowNull: false,
      defaultValue: true,
    },
    ...auditColumns(Sequelize),
  });

  await queryInterface.sequelize.query(`
    CREATE INDEX IF NOT EXISTS report_definitions_report_ref_idx
      ON report_definitions ("reportRef");
    CREATE INDEX IF NOT EXISTS report_definitions_report_code_idx
      ON report_definitions ("reportCode");
    CREATE INDEX IF NOT EXISTS report_definitions_category_idx
      ON report_definitions ("category");
    CREATE INDEX IF NOT EXISTS report_definitions_report_type_idx
      ON report_definitions ("reportType");
    CREATE INDEX IF NOT EXISTS report_definitions_is_active_idx
      ON report_definitions ("isActive");
    CREATE INDEX IF NOT EXISTS report_definitions_deleted_at_idx
      ON report_definitions ("deletedAt");
    CREATE UNIQUE INDEX IF NOT EXISTS report_definitions_report_code_uidx
      ON report_definitions ("reportCode") WHERE "deletedAt" IS NULL;
  `);
}

async function createDashboardSummaries(queryInterface, Sequelize) {
  if (await tableExists(queryInterface, 'dashboard_summaries')) return;

  await queryInterface.createTable('dashboard_summaries', {
    ...uuidPk(Sequelize),
    dashboardRef: {
      type: Sequelize.STRING(64),
      allowNull: false,
      unique: true,
    },
    dashboardName: {
      type: Sequelize.STRING(255),
      allowNull: false,
    },
    widgetDefinitions: {
      type: Sequelize.JSONB,
      allowNull: false,
      defaultValue: [],
    },
    layoutConfig: {
      type: Sequelize.JSONB,
      allowNull: false,
      defaultValue: {},
    },
    ...auditColumns(Sequelize),
  });

  await queryInterface.sequelize.query(`
    CREATE INDEX IF NOT EXISTS dashboard_summaries_dashboard_ref_idx
      ON dashboard_summaries ("dashboardRef");
    CREATE INDEX IF NOT EXISTS dashboard_summaries_deleted_at_idx
      ON dashboard_summaries ("deletedAt");
  `);
}

async function createSavedReportFilters(queryInterface, Sequelize) {
  if (await tableExists(queryInterface, 'saved_report_filters')) return;

  await queryInterface.createTable('saved_report_filters', {
    ...uuidPk(Sequelize),
    filterRef: {
      type: Sequelize.STRING(64),
      allowNull: false,
      unique: true,
    },
    reportDefinitionId: {
      type: Sequelize.UUID,
      allowNull: false,
      references: { model: 'report_definitions', key: 'id' },
      onUpdate: 'CASCADE',
      onDelete: 'CASCADE',
    },
    filterName: {
      type: Sequelize.STRING(255),
      allowNull: false,
    },
    filterConfig: {
      type: Sequelize.JSONB,
      allowNull: false,
      defaultValue: {},
    },
    isDefault: {
      type: Sequelize.BOOLEAN,
      allowNull: false,
      defaultValue: false,
    },
    // Soft link to Users — no hard FK (module independence)
    ownerUserId: { type: Sequelize.INTEGER, allowNull: true },
    ...auditColumns(Sequelize),
  });

  await queryInterface.sequelize.query(`
    CREATE INDEX IF NOT EXISTS saved_report_filters_filter_ref_idx
      ON saved_report_filters ("filterRef");
    CREATE INDEX IF NOT EXISTS saved_report_filters_report_definition_id_idx
      ON saved_report_filters ("reportDefinitionId");
    CREATE INDEX IF NOT EXISTS saved_report_filters_owner_user_id_idx
      ON saved_report_filters ("ownerUserId");
    CREATE INDEX IF NOT EXISTS saved_report_filters_deleted_at_idx
      ON saved_report_filters ("deletedAt");
  `);
}

async function createReportExecutions(queryInterface, Sequelize) {
  if (await tableExists(queryInterface, 'report_executions')) return;

  await queryInterface.createTable('report_executions', {
    ...uuidPk(Sequelize),
    executionRef: {
      type: Sequelize.STRING(64),
      allowNull: false,
      unique: true,
    },
    reportDefinitionId: {
      type: Sequelize.UUID,
      allowNull: false,
      references: { model: 'report_definitions', key: 'id' },
      onUpdate: 'CASCADE',
      onDelete: 'RESTRICT',
    },
    requestedBy: { type: Sequelize.INTEGER, allowNull: true },
    executionStatus: {
      type: 'enum_reports_execution_status',
      allowNull: false,
      defaultValue: 'QUEUED',
    },
    startedAt: { type: Sequelize.DATE, allowNull: true },
    completedAt: { type: Sequelize.DATE, allowNull: true },
    durationMs: { type: Sequelize.INTEGER, allowNull: true },
    filtersApplied: {
      type: Sequelize.JSONB,
      allowNull: false,
      defaultValue: {},
    },
    resultSummary: {
      type: Sequelize.JSONB,
      allowNull: false,
      defaultValue: {},
    },
    requestId: { type: Sequelize.STRING(128), allowNull: true },
    ...auditColumns(Sequelize),
  });

  await queryInterface.sequelize.query(`
    CREATE INDEX IF NOT EXISTS report_executions_execution_ref_idx
      ON report_executions ("executionRef");
    CREATE INDEX IF NOT EXISTS report_executions_report_definition_id_idx
      ON report_executions ("reportDefinitionId");
    CREATE INDEX IF NOT EXISTS report_executions_execution_status_idx
      ON report_executions ("executionStatus");
    CREATE INDEX IF NOT EXISTS report_executions_request_id_idx
      ON report_executions ("requestId");
    CREATE INDEX IF NOT EXISTS report_executions_requested_by_idx
      ON report_executions ("requestedBy");
    CREATE INDEX IF NOT EXISTS report_executions_started_at_idx
      ON report_executions ("startedAt");
    CREATE INDEX IF NOT EXISTS report_executions_deleted_at_idx
      ON report_executions ("deletedAt");
  `);
}

async function createReportExports(queryInterface, Sequelize) {
  if (await tableExists(queryInterface, 'report_exports')) return;

  await queryInterface.createTable('report_exports', {
    ...uuidPk(Sequelize),
    exportRef: {
      type: Sequelize.STRING(64),
      allowNull: false,
      unique: true,
    },
    executionId: {
      type: Sequelize.UUID,
      allowNull: false,
      references: { model: 'report_executions', key: 'id' },
      onUpdate: 'CASCADE',
      onDelete: 'CASCADE',
    },
    exportFormat: {
      type: 'enum_reports_export_format',
      allowNull: false,
      defaultValue: 'CSV',
    },
    exportStatus: {
      type: 'enum_reports_export_status',
      allowNull: false,
      defaultValue: 'QUEUED',
    },
    fileName: { type: Sequelize.STRING(512), allowNull: true },
    requestedBy: { type: Sequelize.INTEGER, allowNull: true },
    expiresAt: { type: Sequelize.DATE, allowNull: true },
    ...auditColumns(Sequelize),
  });

  await queryInterface.sequelize.query(`
    CREATE INDEX IF NOT EXISTS report_exports_export_ref_idx
      ON report_exports ("exportRef");
    CREATE INDEX IF NOT EXISTS report_exports_execution_id_idx
      ON report_exports ("executionId");
    CREATE INDEX IF NOT EXISTS report_exports_export_status_idx
      ON report_exports ("exportStatus");
    CREATE INDEX IF NOT EXISTS report_exports_export_format_idx
      ON report_exports ("exportFormat");
    CREATE INDEX IF NOT EXISTS report_exports_requested_by_idx
      ON report_exports ("requestedBy");
    CREATE INDEX IF NOT EXISTS report_exports_expires_at_idx
      ON report_exports ("expiresAt");
    CREATE INDEX IF NOT EXISTS report_exports_deleted_at_idx
      ON report_exports ("deletedAt");
  `);
}

module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.sequelize.query('CREATE EXTENSION IF NOT EXISTS "pgcrypto";');
    await ensureEnums(queryInterface);
    await createReportDefinitions(queryInterface, Sequelize);
    await createDashboardSummaries(queryInterface, Sequelize);
    await createSavedReportFilters(queryInterface, Sequelize);
    await createReportExecutions(queryInterface, Sequelize);
    await createReportExports(queryInterface, Sequelize);
  },

  async down(queryInterface) {
    await queryInterface.dropTable('report_exports').catch(() => undefined);
    await queryInterface.dropTable('report_executions').catch(() => undefined);
    await queryInterface.dropTable('saved_report_filters').catch(() => undefined);
    await queryInterface.dropTable('dashboard_summaries').catch(() => undefined);
    await queryInterface.dropTable('report_definitions').catch(() => undefined);

    await queryInterface.sequelize.query(`
      DROP TYPE IF EXISTS "enum_reports_export_format";
      DROP TYPE IF EXISTS "enum_reports_export_status";
      DROP TYPE IF EXISTS "enum_reports_execution_status";
      DROP TYPE IF EXISTS "enum_reports_report_type";
      DROP TYPE IF EXISTS "enum_reports_report_category";
    `);
  },
};
