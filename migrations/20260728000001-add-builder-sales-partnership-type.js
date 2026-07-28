'use strict';

module.exports = {
  async up(queryInterface, Sequelize) {
    const tables = await queryInterface.showAllTables();
    if (!tables.map((table) => String(table).toLowerCase()).includes('builders')) return;
    const table = await queryInterface.describeTable('builders');
    if (!table.salesPartnershipType) {
      await queryInterface.addColumn('builders', 'salesPartnershipType', { type: Sequelize.ENUM('FULL_TIME', 'PART_TIME'), allowNull: true });
    }
    const indexes = await queryInterface.showIndex('builders');
    if (!indexes.some((index) => index.name === 'builders_sales_partnership_type_idx')) {
      await queryInterface.addIndex('builders', ['salesPartnershipType'], { name: 'builders_sales_partnership_type_idx' });
    }
  },
  async down(queryInterface) {
    await queryInterface.removeIndex('builders', 'builders_sales_partnership_type_idx').catch(() => {});
    await queryInterface.removeColumn('builders', 'salesPartnershipType');
    await queryInterface.sequelize.query('DROP TYPE IF EXISTS "enum_builders_salesPartnershipType";');
  },
};
