'use strict';

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable('plot_inventory_plots', {
      id: {
        type: Sequelize.INTEGER,
        primaryKey: true,
        autoIncrement: true,
        allowNull: false,
      },
      uuid: {
        type: Sequelize.UUID,
        allowNull: false,
        unique: true,
        defaultValue: Sequelize.literal('gen_random_uuid()'),
      },
      plotRef: {
        type: Sequelize.STRING,
        allowNull: false,
        unique: true,
      },
      plotNumber: {
        type: Sequelize.STRING,
        allowNull: false,
      },
      layoutRef: {
        type: Sequelize.STRING,
        allowNull: false,
      },
      layoutName: {
        type: Sequelize.STRING,
        allowNull: true,
      },
      ventureRef: {
        type: Sequelize.STRING,
        allowNull: true,
      },
      ventureName: {
        type: Sequelize.STRING,
        allowNull: true,
      },
      areaSqYards: {
        type: Sequelize.DECIMAL(12, 2),
        allowNull: false,
      },
      ratePerSqYard: {
        type: Sequelize.DECIMAL(12, 2),
        allowNull: false,
      },
      totalPrice: {
        type: Sequelize.DECIMAL(15, 2),
        allowNull: false,
        defaultValue: 0,
      },
      status: {
        type: Sequelize.ENUM('Available', 'Reserved', 'Booked', 'Sold', 'Blocked'),
        allowNull: false,
        defaultValue: 'Available',
      },
      facing: {
        type: Sequelize.STRING,
        allowNull: true,
      },
      shapeType: {
        type: Sequelize.STRING,
        allowNull: false,
        defaultValue: 'POLYGON',
      },
      polygonPoints: {
        type: Sequelize.JSONB,
        allowNull: false,
        defaultValue: [],
      },
      latitude: {
        type: Sequelize.DECIMAL(10, 7),
        allowNull: true,
      },
      longitude: {
        type: Sequelize.DECIMAL(10, 7),
        allowNull: true,
      },
      metadata: {
        type: Sequelize.JSONB,
        allowNull: false,
        defaultValue: {},
      },
      createdBy: {
        type: Sequelize.INTEGER,
        allowNull: true,
      },
      updatedBy: {
        type: Sequelize.INTEGER,
        allowNull: true,
      },
      createdAt: {
        allowNull: false,
        type: Sequelize.DATE,
        defaultValue: Sequelize.literal('CURRENT_TIMESTAMP'),
      },
      updatedAt: {
        allowNull: false,
        type: Sequelize.DATE,
        defaultValue: Sequelize.literal('CURRENT_TIMESTAMP'),
      },
      deletedAt: {
        type: Sequelize.DATE,
        allowNull: true,
      },
    });

    await queryInterface.addIndex('plot_inventory_plots', ['layoutRef', 'plotNumber'], {
      unique: true,
      name: 'plot_inventory_plots_layout_plot_number_unique',
    });
    await queryInterface.addIndex('plot_inventory_plots', ['layoutRef']);
    await queryInterface.addIndex('plot_inventory_plots', ['ventureRef']);
  },

  async down(queryInterface) {
    await queryInterface.dropTable('plot_inventory_plots');
    await queryInterface.sequelize.query('DROP TYPE IF EXISTS "enum_plot_inventory_plots_status";');
  },
};
