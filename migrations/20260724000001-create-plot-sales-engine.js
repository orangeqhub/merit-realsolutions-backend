'use strict';

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.sequelize.query(`
      ALTER TYPE "enum_plot_inventory_plots_status" ADD VALUE IF NOT EXISTS 'Registered';
    `);

    await queryInterface.addColumn('plot_inventory_plots', 'activeReservationId', {
      type: Sequelize.INTEGER,
      allowNull: true,
    });
    await queryInterface.addColumn('plot_inventory_plots', 'activeBookingId', {
      type: Sequelize.INTEGER,
      allowNull: true,
    });
    await queryInterface.addColumn('plot_inventory_plots', 'statusChangedAt', {
      type: Sequelize.DATE,
      allowNull: true,
    });

    await queryInterface.createTable('plot_reservations', {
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
      reservationNumber: {
        type: Sequelize.STRING,
        allowNull: false,
        unique: true,
      },
      plotId: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: { model: 'plot_inventory_plots', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'RESTRICT',
      },
      plotRef: { type: Sequelize.STRING, allowNull: false },
      plotNumber: { type: Sequelize.STRING, allowNull: false },
      layoutRef: { type: Sequelize.STRING, allowNull: false },
      layoutName: { type: Sequelize.STRING, allowNull: true },
      ventureRef: { type: Sequelize.STRING, allowNull: true },
      ventureName: { type: Sequelize.STRING, allowNull: true },
      customerName: { type: Sequelize.STRING, allowNull: false },
      mobile: { type: Sequelize.STRING, allowNull: false },
      email: { type: Sequelize.STRING, allowNull: true },
      tokenAmount: {
        type: Sequelize.DECIMAL(15, 2),
        allowNull: false,
        defaultValue: 0,
      },
      reservationDate: {
        type: Sequelize.DATEONLY,
        allowNull: false,
      },
      expiryDate: {
        type: Sequelize.DATE,
        allowNull: false,
      },
      assigneeUserId: { type: Sequelize.INTEGER, allowNull: true },
      customerUserId: { type: Sequelize.INTEGER, allowNull: true },
      bookingId: { type: Sequelize.INTEGER, allowNull: true },
      status: {
        type: Sequelize.ENUM(
          'PENDING_APPROVAL',
          'ACTIVE',
          'APPROVED',
          'CONVERTED',
          'EXPIRED',
          'CANCELLED'
        ),
        allowNull: false,
        defaultValue: 'PENDING_APPROVAL',
      },
      source: {
        type: Sequelize.ENUM('WEBSITE', 'ADMIN', 'SALES_CRM'),
        allowNull: false,
        defaultValue: 'WEBSITE',
      },
      approvedBy: { type: Sequelize.INTEGER, allowNull: true },
      approvedAt: { type: Sequelize.DATE, allowNull: true },
      createdBy: { type: Sequelize.INTEGER, allowNull: true },
      metadata: {
        type: Sequelize.JSONB,
        allowNull: false,
        defaultValue: {},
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
    });

    await queryInterface.createTable('plot_status_history', {
      id: {
        type: Sequelize.INTEGER,
        primaryKey: true,
        autoIncrement: true,
        allowNull: false,
      },
      plotId: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: { model: 'plot_inventory_plots', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'CASCADE',
      },
      plotRef: { type: Sequelize.STRING, allowNull: false },
      fromStatus: { type: Sequelize.STRING, allowNull: true },
      toStatus: { type: Sequelize.STRING, allowNull: false },
      reservationId: { type: Sequelize.INTEGER, allowNull: true },
      bookingId: { type: Sequelize.INTEGER, allowNull: true },
      actorUserId: { type: Sequelize.INTEGER, allowNull: true },
      reason: { type: Sequelize.STRING, allowNull: true },
      metadata: {
        type: Sequelize.JSONB,
        allowNull: false,
        defaultValue: {},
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
    });

    await queryInterface.createTable('plot_timeline_events', {
      id: {
        type: Sequelize.INTEGER,
        primaryKey: true,
        autoIncrement: true,
        allowNull: false,
      },
      plotId: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: { model: 'plot_inventory_plots', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'CASCADE',
      },
      plotRef: { type: Sequelize.STRING, allowNull: false },
      reservationId: { type: Sequelize.INTEGER, allowNull: true },
      bookingId: { type: Sequelize.INTEGER, allowNull: true },
      eventType: { type: Sequelize.STRING(48), allowNull: false },
      title: { type: Sequelize.STRING, allowNull: false },
      description: { type: Sequelize.TEXT, allowNull: true },
      actorUserId: { type: Sequelize.INTEGER, allowNull: true },
      metadata: {
        type: Sequelize.JSONB,
        allowNull: false,
        defaultValue: {},
      },
      visibleToCustomer: {
        type: Sequelize.BOOLEAN,
        allowNull: false,
        defaultValue: true,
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
    });

    await queryInterface.addIndex('plot_reservations', ['plotId']);
    await queryInterface.addIndex('plot_reservations', ['status']);
    await queryInterface.addIndex('plot_reservations', ['assigneeUserId']);
    await queryInterface.addIndex('plot_reservations', ['expiryDate']);
    await queryInterface.addIndex('plot_status_history', ['plotId']);
    await queryInterface.addIndex('plot_timeline_events', ['plotId']);
  },

  async down(queryInterface) {
    await queryInterface.dropTable('plot_timeline_events');
    await queryInterface.dropTable('plot_status_history');
    await queryInterface.dropTable('plot_reservations');
    await queryInterface.removeColumn('plot_inventory_plots', 'activeReservationId');
    await queryInterface.removeColumn('plot_inventory_plots', 'activeBookingId');
    await queryInterface.removeColumn('plot_inventory_plots', 'statusChangedAt');
    await queryInterface.sequelize.query('DROP TYPE IF EXISTS "enum_plot_reservations_status";');
    await queryInterface.sequelize.query('DROP TYPE IF EXISTS "enum_plot_reservations_source";');
  },
};
