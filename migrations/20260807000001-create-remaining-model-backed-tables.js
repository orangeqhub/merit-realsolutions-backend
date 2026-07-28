'use strict';

/*
 * Snapshot manifest for model-backed tables that had no migration at the time
 * of this audit. The order satisfies their model association dependencies.
 */
const TABLES = [
  ['AuditLog', 'audit_logs'],
  ['Builder', 'builders'],
  ['CompanyVenture', 'company_ventures'],
  ['GalleryCategory', 'gallery_categories'],
  ['Gallery', 'gallery'],
  ['GalleryMedia', 'gallery_media'],
  ['PropertyType', 'property_types'],
  ['PropertyAmenityMaster', 'property_amenities_master'],
  ['PropertySpecificationMaster', 'property_specifications_master'],
  ['PropertyAmenityValue', 'property_amenity_values'],
  ['PropertySpecificationValue', 'property_specification_values'],
  ['CustomerWishlist', 'customer_wishlists'],
  ['BookingInstallment', 'booking_installments'],
  ['PlotRegistration', 'plot_registrations'],
  ['SalesAreaAssignment', 'sales_area_assignments'],
  ['SalesPropertyAssignment', 'sales_property_assignments'],
  ['SalesVentureAssignment', 'sales_venture_assignments'],
  ['CustomerSalesJourney', 'customer_sales_journeys'],
  ['SaleLegalDocument', 'sale_legal_documents'],
  ['SalesCommissionConfig', 'sales_commission_config'],
  ['SalesCommissionTransaction', 'sales_commission_transactions'],
  ['SalesFollowUp', 'sales_followups'],
  ['SalesNegotiation', 'sales_negotiations'],
  ['SalesTimelineEvent', 'sales_timeline_events'],
  ['SiteVisitAssignment', 'site_visit_assignments'],
  ['SiteVisitNote', 'site_visit_notes'],
  ['SiteVisitStatusHistory', 'site_visit_status_history'],
  ['UserAlertState', 'user_alert_states'],
  ['UserActionHistory', 'user_action_history'],
];

async function existingTables(queryInterface) {
  const tables = await queryInterface.showAllTables();
  return new Set(tables.map((table) => String(
    typeof table === 'string' ? table : table.tableName || table.table_name
  ).toLowerCase()));
}

module.exports = {
  async up(queryInterface) {
    const models = require('../models');
    const existing = await existingTables(queryInterface);

    for (const [modelName, tableName] of TABLES) {
      if (existing.has(tableName.toLowerCase())) continue;

      const model = models[modelName];
      if (!model || model.getTableName() !== tableName) {
        throw new Error(`Model/table manifest mismatch: ${modelName} -> ${tableName}`);
      }

      await queryInterface.createTable(tableName, model.getAttributes());
      existing.add(tableName.toLowerCase());
    }
  },

  async down(queryInterface) {
    for (const [, tableName] of [...TABLES].reverse()) {
      await queryInterface.dropTable(tableName).catch(() => undefined);
    }
  },
};
