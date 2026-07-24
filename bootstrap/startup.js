'use strict';

const { sequelize } = require('../models');
const propertyCatalogService = require('../services/propertyCatalogService');
const galleryService = require('../services/galleryService');
const ventureCatalogService = require('../services/ventureCatalogService');
const salesAssignmentService = require('../services/salesAssignmentService');
const serverState = require('../state');
const { runPendingMigrations } = require('./runMigrations');
const {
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
} = require('./schemaPatches');
const { ensureMarketplaceInventory } = require('./ensureMarketplaceInventory');

async function bootstrapApplication() {
  serverState.setStep(1, 'Loading configuration');

  serverState.setStep(2, 'Connecting PostgreSQL');
  await sequelize.authenticate();
  serverState.databaseConnected = true;
  console.log('[startup] PostgreSQL database connection established successfully.');

  serverState.setStep(3, 'Applying schema patches');
  await ensureUserHierarchyEnums();
  await migrateUsersTable();
  await migrateAssignmentTables();
  await migrateSalesAssignmentTables();
  await migrateMarketplaceTables();
  await migrateMeetingManagementTables();
  await migrateBusinessAlertCenterTables();
  await migrateWebsiteCmsTables();
  await migrateSalesCrmPlotTables();
  await migrateAgentPortalTables();
  await migrateFinanceRegistrationTables();
  await cleanupSiteVisitWorkflowEnums();

  serverState.setStep(4, 'Running migrations');
  const migrationResult = await runPendingMigrations(sequelize);
  serverState.migrationsComplete = true;
  serverState.lastMigrationCount = migrationResult.executed;
  if (migrationResult.executed > 0) {
    console.log(`[startup] Applied ${migrationResult.executed} pending migration(s).`);
  } else {
    console.log('[startup] Database schema migrations are up to date.');
  }

  serverState.setStep(5, 'Ensuring default admin');
  await ensureDefaultAdmin();

  serverState.setStep(6, 'Seeding reference data');
  const ventureSeed = await ventureCatalogService.seedFromFile();
  console.log(`[startup] Company venture catalog seeded (${ventureSeed.seeded || 0} ventures).`);
  const ventureReconcile = await ventureCatalogService.reconcileNamesFromInventory();
  console.log(`[startup] Venture names reconciled from inventory (${ventureReconcile.updated || 0}).`);

  await salesAssignmentService.migrateLegacyAssignments();
  console.log('[startup] Sales assignment legacy data migrated.');

  await propertyCatalogService.seedSchema();
  console.log('[startup] Property schema master data seeded.');

  await galleryService.seedCategories();
  console.log('[startup] Gallery categories seeded.');

  const websiteContentService = require('../services/websiteContentService');
  await websiteContentService.ensureDefaults();
  console.log('[startup] Website CMS defaults ensured.');

  const marketplace = await ensureMarketplaceInventory();
  if (marketplace.restored > 0) {
    console.log(`[startup] Marketplace inventory restored (${marketplace.availableCount} available).`);
  }

  serverState.setStep(7, 'Initializing services');
  // Route modules are registered at require-time; this step confirms service wiring completed.
  console.log('[startup] Service initialization complete.');

  serverState.setStep(8, 'Backend Ready');
  serverState.markReady();

  const { startPaymentWorkflowScheduler } = require('./paymentWorkflowScheduler');
  startPaymentWorkflowScheduler();

  const { startMeetingReminderScheduler } = require('./meetingReminderScheduler');
  startMeetingReminderScheduler();
}

module.exports = {
  bootstrapApplication,
};
