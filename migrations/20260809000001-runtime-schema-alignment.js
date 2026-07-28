'use strict';

const TABLES = {
  partnerCustomerAssignment: 'partner_customer_assignments',
  partnerLead: 'partner_leads',
  property: 'Properties',
  siteVisitRequest: 'site_visit_requests',
};

function normalizeTableName(value) {
  return String(value || '').replace(/^public\./i, '').replaceAll('"', '').toLowerCase();
}

async function describeTable(queryInterface, table) {
  return queryInterface.describeTable(table).catch(() => null);
}

async function addColumnIfMissing(queryInterface, table, columns, column, definition) {
  if (columns[column]) return;
  await queryInterface.addColumn(table, column, definition);
  columns[column] = definition;
}

async function addForeignKeyIfMissing(queryInterface, table, column, referencedTable, constraintName) {
  const foreignKeys = await queryInterface.getForeignKeyReferencesForTable(table);
  const exists = foreignKeys.some((foreignKey) => (
    foreignKey.columnName === column
    && normalizeTableName(foreignKey.referencedTableName) === normalizeTableName(referencedTable)
    && foreignKey.referencedColumnName === 'id'
  ));

  if (exists) return;

  await queryInterface.addConstraint(table, {
    fields: [column],
    type: 'foreign key',
    name: constraintName,
    references: {
      table: referencedTable,
      field: 'id',
    },
    onUpdate: 'CASCADE',
    onDelete: 'SET NULL',
  });
}

async function removeColumnIfPresent(queryInterface, table, column) {
  const columns = await describeTable(queryInterface, table);
  if (columns?.[column]) await queryInterface.removeColumn(table, column);
}

module.exports = {
  async up(queryInterface, Sequelize) {
    const partnerCustomerColumns = await describeTable(queryInterface, TABLES.partnerCustomerAssignment);
    if (partnerCustomerColumns) {
      await addColumnIfMissing(queryInterface, TABLES.partnerCustomerAssignment, partnerCustomerColumns, 'customerId', {
        type: Sequelize.INTEGER,
        allowNull: true,
      });
      await addForeignKeyIfMissing(
        queryInterface,
        TABLES.partnerCustomerAssignment,
        'customerId',
        'partner_customers',
        'partner_customer_assignments_customer_id_fkey'
      );
    }

    const partnerLeadColumns = await describeTable(queryInterface, TABLES.partnerLead);
    if (partnerLeadColumns) {
      await addColumnIfMissing(queryInterface, TABLES.partnerLead, partnerLeadColumns, 'customerId', {
        type: Sequelize.INTEGER,
        allowNull: true,
      });
      await addForeignKeyIfMissing(
        queryInterface,
        TABLES.partnerLead,
        'customerId',
        'partner_customers',
        'partner_leads_customer_id_fkey'
      );
    }

    const propertyColumns = await describeTable(queryInterface, TABLES.property);
    if (propertyColumns) {
      await addColumnIfMissing(queryInterface, TABLES.property, propertyColumns, 'propertyTypeId', {
        type: Sequelize.INTEGER,
        allowNull: true,
      });
      await addColumnIfMissing(queryInterface, TABLES.property, propertyColumns, 'registrationCharges', {
        type: Sequelize.DECIMAL(15, 2),
        allowNull: true,
      });
      await addColumnIfMissing(queryInterface, TABLES.property, propertyColumns, 'maintenanceCharges', {
        type: Sequelize.DECIMAL(15, 2),
        allowNull: true,
      });
      await addColumnIfMissing(queryInterface, TABLES.property, propertyColumns, 'documents', {
        type: Sequelize.JSONB,
        allowNull: false,
        defaultValue: [],
      });
      await addForeignKeyIfMissing(
        queryInterface,
        TABLES.property,
        'propertyTypeId',
        'property_types',
        'properties_property_type_id_fkey'
      );
    }

    const siteVisitColumns = await describeTable(queryInterface, TABLES.siteVisitRequest);
    if (siteVisitColumns) {
      await addColumnIfMissing(queryInterface, TABLES.siteVisitRequest, siteVisitColumns, 'customerVisibleRemarks', {
        type: Sequelize.TEXT,
        allowNull: true,
      });
      await addColumnIfMissing(queryInterface, TABLES.siteVisitRequest, siteVisitColumns, 'currentLifecycleStage', {
        type: Sequelize.STRING(32),
        allowNull: true,
      });
      await addColumnIfMissing(queryInterface, TABLES.siteVisitRequest, siteVisitColumns, 'outcomeUpdatedAt', {
        type: Sequelize.DATE,
        allowNull: true,
      });
      await addColumnIfMissing(queryInterface, TABLES.siteVisitRequest, siteVisitColumns, 'outcomeUpdatedByUserId', {
        type: Sequelize.INTEGER,
        allowNull: true,
      });
      await addForeignKeyIfMissing(
        queryInterface,
        TABLES.siteVisitRequest,
        'outcomeUpdatedByUserId',
        'Users',
        'site_visit_requests_outcome_updated_by_user_id_fkey'
      );
    }
  },

  async down(queryInterface) {
    const foreignKeys = [
      [TABLES.siteVisitRequest, 'site_visit_requests_outcome_updated_by_user_id_fkey'],
      [TABLES.property, 'properties_property_type_id_fkey'],
      [TABLES.partnerLead, 'partner_leads_customer_id_fkey'],
      [TABLES.partnerCustomerAssignment, 'partner_customer_assignments_customer_id_fkey'],
    ];

    for (const [table, constraint] of foreignKeys) {
      await queryInterface.removeConstraint(table, constraint).catch(() => undefined);
    }

    for (const column of [
      'outcomeUpdatedByUserId',
      'outcomeUpdatedAt',
      'currentLifecycleStage',
      'customerVisibleRemarks',
    ]) {
      await removeColumnIfPresent(queryInterface, TABLES.siteVisitRequest, column);
    }

    for (const column of ['documents', 'maintenanceCharges', 'registrationCharges', 'propertyTypeId']) {
      await removeColumnIfPresent(queryInterface, TABLES.property, column);
    }

    await removeColumnIfPresent(queryInterface, TABLES.partnerLead, 'customerId');
    await removeColumnIfPresent(queryInterface, TABLES.partnerCustomerAssignment, 'customerId');
  },
};