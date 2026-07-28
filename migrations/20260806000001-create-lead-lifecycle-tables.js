'use strict';

module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable('lead_lifecycle', {
      id: { type: Sequelize.INTEGER, autoIncrement: true, primaryKey: true },
      customerId: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: { model: 'Users', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'CASCADE',
      },
      propertyId: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: { model: 'Properties', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'CASCADE',
      },
      assignedSalesUserId: {
        type: Sequelize.INTEGER,
        allowNull: true,
        references: { model: 'Users', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'SET NULL',
      },
      propertyEnquiryId: {
        type: Sequelize.INTEGER,
        allowNull: true,
        references: { model: 'PropertyEnquiries', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'SET NULL',
      },
      siteVisitRequestId: {
        type: Sequelize.INTEGER,
        allowNull: true,
        references: { model: 'site_visit_requests', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'SET NULL',
      },
      bookingId: {
        type: Sequelize.INTEGER,
        allowNull: true,
        references: { model: 'Bookings', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'SET NULL',
      },
      currentStage: { type: Sequelize.STRING(48), allowNull: false, defaultValue: 'NEW_ENQUIRY' },
      previousStage: { type: Sequelize.STRING(48), allowNull: true },
      remarks: { type: Sequelize.TEXT, allowNull: true },
      changedBy: {
        type: Sequelize.INTEGER,
        allowNull: true,
        references: { model: 'Users', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'SET NULL',
      },
      changedByRole: { type: Sequelize.STRING(32), allowNull: true },
      sourceModule: { type: Sequelize.STRING(64), allowNull: true },
      changedAt: { type: Sequelize.DATE, allowNull: true },
      metadata: { type: Sequelize.JSONB, allowNull: true },
      createdAt: { type: Sequelize.DATE, allowNull: false },
      updatedAt: { type: Sequelize.DATE, allowNull: false },
    });
    await queryInterface.addIndex('lead_lifecycle', ['customerId', 'propertyId'], {
      unique: true,
      name: 'lead_lifecycle_customer_property_unique',
    });

    await queryInterface.createTable('lead_lifecycle_history', {
      id: { type: Sequelize.INTEGER, autoIncrement: true, primaryKey: true },
      leadLifecycleId: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: { model: 'lead_lifecycle', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'CASCADE',
      },
      previousStage: { type: Sequelize.STRING(48), allowNull: true },
      newStage: { type: Sequelize.STRING(48), allowNull: false },
      changedBy: {
        type: Sequelize.INTEGER,
        allowNull: true,
        references: { model: 'Users', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'SET NULL',
      },
      changedByRole: { type: Sequelize.STRING(32), allowNull: true },
      changedAt: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') },
      remarks: { type: Sequelize.TEXT, allowNull: true },
      sourceModule: { type: Sequelize.STRING(64), allowNull: true },
      metadata: { type: Sequelize.JSONB, allowNull: true },
      createdAt: { type: Sequelize.DATE, allowNull: false },
      updatedAt: { type: Sequelize.DATE, allowNull: false },
    });
  },

  async down(queryInterface) {
    await queryInterface.dropTable('lead_lifecycle_history');
    await queryInterface.dropTable('lead_lifecycle');
  },
};
