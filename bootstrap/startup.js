'use strict';

const { sequelize } = require('../models');
const propertyCatalogService = require('../services/propertyCatalogService');
const galleryService = require('../services/galleryService');
const ventureCatalogService = require('../services/ventureCatalogService');
const salesAssignmentService = require('../services/salesAssignmentService');
const serverState = require('../state');
const { runPendingMigrations } = require('./runMigrations');
const { runSafePatch } = require('./schemaGuard');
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
  migrateVentureModuleV2,
  migrateLayoutModuleV2,
  migratePlotModuleV1,
  migrateBookingModuleV1,
  migratePaymentModuleV1,
  migrateCustomerModuleV1,
  migrateReportsModuleV1,
  cleanupSiteVisitWorkflowEnums,
  ensureDefaultAdmin,
} = require('./schemaPatches');
const { ensureMarketplaceInventory } = require('./ensureMarketplaceInventory');

async function runSeedStep(name, fn) {
  try {
    await fn();
    return true;
  } catch (error) {
    console.warn(`[startup] Seed step "${name}" failed: ${error.message}`);
    return false;
  }
}

async function bootstrapApplication() {
  serverState.setStep(1, 'Loading configuration');

  serverState.setStep(2, 'Connecting PostgreSQL');
  await sequelize.authenticate();
  serverState.databaseConnected = true;
  console.log('[startup] PostgreSQL database connection established successfully.');

  // Migrations first so core tables/enums exist before additive schema patches.
  serverState.setStep(3, 'Running migrations');
  const migrationResult = await runPendingMigrations(sequelize);
  serverState.migrationsComplete = true;
  serverState.lastMigrationCount = migrationResult.executed;
  if (migrationResult.executed > 0) {
    console.log(`[startup] Applied ${migrationResult.executed} pending migration(s).`);
  } else {
    console.log('[startup] Database schema migrations are up to date.');
  }

  serverState.setStep(4, 'Applying schema patches');
  const patches = [
    ['ensureUserHierarchyEnums', ensureUserHierarchyEnums],
    ['migrateUsersTable', migrateUsersTable],
    ['migrateAssignmentTables', migrateAssignmentTables],
    ['migrateSalesAssignmentTables', migrateSalesAssignmentTables],
    ['migrateMarketplaceTables', migrateMarketplaceTables],
    ['migrateMeetingManagementTables', migrateMeetingManagementTables],
    ['migrateBusinessAlertCenterTables', migrateBusinessAlertCenterTables],
    ['migrateWebsiteCmsTables', migrateWebsiteCmsTables],
    ['migrateSalesCrmPlotTables', migrateSalesCrmPlotTables],
    ['migrateAgentPortalTables', migrateAgentPortalTables],
    ['migrateFinanceRegistrationTables', migrateFinanceRegistrationTables],
    ['migrateVentureModuleV2', migrateVentureModuleV2],
    ['migrateLayoutModuleV2', migrateLayoutModuleV2],
    ['migratePlotModuleV1', migratePlotModuleV1],
    ['migrateBookingModuleV1', migrateBookingModuleV1],
    ['migratePaymentModuleV1', migratePaymentModuleV1],
    ['migrateCustomerModuleV1', migrateCustomerModuleV1],
    ['migrateReportsModuleV1', migrateReportsModuleV1],
    ['cleanupSiteVisitWorkflowEnums', cleanupSiteVisitWorkflowEnums],
  ];

  for (const [name, fn] of patches) {
    await runSafePatch(name, fn);
  }

  serverState.setStep(5, 'Ensuring default admin');
  await ensureDefaultAdmin();

  serverState.setStep(6, 'Seeding reference data');
  await runSeedStep('ventureCatalog.seedFromFile', async () => {
    const ventureSeed = await ventureCatalogService.seedFromFile();
    console.log(`[startup] Company venture catalog seeded (${ventureSeed.seeded || 0} ventures).`);
  });

  await runSeedStep('ventureCatalog.reconcileNamesFromInventory', async () => {
    const ventureReconcile = await ventureCatalogService.reconcileNamesFromInventory();
    console.log(`[startup] Venture names reconciled from inventory (${ventureReconcile.updated || 0}).`);
  });

  await runSeedStep('ventureCatalog.unpublishNonAdminCatalogRows', async () => {
    const purge = await ventureCatalogService.unpublishNonAdminCatalogRows();
    console.log(`[startup] Unpublished non-admin/test catalog ventures (${purge.unpublished || 0}).`);
  });

  await runSeedStep('salesAssignment.migrateLegacyAssignments', async () => {
    await salesAssignmentService.migrateLegacyAssignments();
    console.log('[startup] Sales assignment legacy data migrated.');
  });

  await runSeedStep('propertyCatalog.seedSchema', async () => {
    await propertyCatalogService.seedSchema();
    console.log('[startup] Property schema master data seeded.');
  });

  await runSeedStep('gallery.seedCategories', async () => {
    await galleryService.seedCategories();
    console.log('[startup] Gallery categories seeded.');
  });

  await runSeedStep('websiteContent.ensureDefaults', async () => {
    const websiteContentService = require('../services/websiteContentService');
    await websiteContentService.ensureDefaults();
    console.log('[startup] Website CMS defaults ensured.');
  });

  await runSeedStep('ensureMarketplaceInventory', async () => {
    const marketplace = await ensureMarketplaceInventory();
    if (marketplace.restored > 0) {
      console.log(`[startup] Marketplace inventory restored (${marketplace.availableCount} available).`);
    }
  });

  serverState.setStep(7, 'Initializing services');
  console.log('[startup] Service initialization complete.');

  serverState.setStep(8, 'Backend Ready');
  serverState.markReady();

  try {
    const { startPaymentWorkflowScheduler } = require('./paymentWorkflowScheduler');
    startPaymentWorkflowScheduler();
  } catch (error) {
    console.warn('[startup] Payment workflow scheduler failed to start:', error.message);
  }

  try {
    const { startMeetingReminderScheduler } = require('./meetingReminderScheduler');
    startMeetingReminderScheduler();
  } catch (error) {
    console.warn('[startup] Meeting reminder scheduler failed to start:', error.message);
  }
}

module.exports = {
  bootstrapApplication,
};
