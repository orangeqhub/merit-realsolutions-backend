'use strict';

/*
 * Full database migration audit: completes migration coverage for the
 * plot-detail Sequelize models that were not represented by an earlier table
 * migration. Attribute definitions are sourced from the registered models so
 * the table schema matches the model snapshot, and model indexes are applied
 * explicitly because createTable does not add them automatically.
 */
const TABLES = [
  ['PlotDocument', 'plot_documents'],
  ['PlotNote', 'plot_notes'],
  ['PlotOwnershipRecord', 'plot_ownership_records'],
  ['PlotPriceHistory', 'plot_price_history'],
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
      for (const index of model.options.indexes || []) {
        await queryInterface.addIndex(tableName, index.fields, {
          ...index,
          name: index.name,
        });
      }
      existing.add(tableName.toLowerCase());
    }
  },

  async down(queryInterface) {
    for (const [, tableName] of [...TABLES].reverse()) {
      await queryInterface.dropTable(tableName).catch(() => undefined);
    }
  },
};