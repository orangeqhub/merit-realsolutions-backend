'use strict';

module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.addColumn('Properties', 'amenities', {
      type: Sequelize.JSONB,
      allowNull: false,
      defaultValue: []
    });
    await queryInterface.addColumn('Properties', 'googleMapsUrl', {
      type: Sequelize.STRING,
      allowNull: true
    });
  },

  async down(queryInterface) {
    await queryInterface.removeColumn('Properties', 'googleMapsUrl');
    await queryInterface.removeColumn('Properties', 'amenities');
  }
};
