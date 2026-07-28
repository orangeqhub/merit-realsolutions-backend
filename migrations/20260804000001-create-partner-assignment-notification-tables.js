'use strict';

const { RECIPIENT_TYPES } = require('../constants/salesCrm');

module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable('partner_property_assignments', {
      id: {
        type: Sequelize.INTEGER,
        autoIncrement: true,
        primaryKey: true,
      },
      propertyId: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: { model: 'Properties', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'CASCADE',
      },
      assigneeUserId: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: { model: 'Users', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'CASCADE',
      },
      assignedBy: {
        type: Sequelize.INTEGER,
        allowNull: true,
        references: { model: 'Users', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'SET NULL',
      },
      assignedAt: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.literal('CURRENT_TIMESTAMP'),
      },
      unassignedAt: { type: Sequelize.DATE, allowNull: true },
      isActive: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: true },
      notes: { type: Sequelize.TEXT, allowNull: true },
      createdAt: { type: Sequelize.DATE, allowNull: false },
      updatedAt: { type: Sequelize.DATE, allowNull: false },
    });

    await queryInterface.createTable('partner_notifications', {
      id: {
        type: Sequelize.INTEGER,
        autoIncrement: true,
        primaryKey: true,
      },
      uuid: {
        type: Sequelize.UUID,
        allowNull: false,
        unique: true,
        defaultValue: Sequelize.literal('gen_random_uuid()'),
      },
      type: { type: Sequelize.STRING(64), allowNull: false, defaultValue: 'GENERAL' },
      level: { type: Sequelize.STRING(16), allowNull: false, defaultValue: 'INFO' },
      priority: { type: Sequelize.STRING(16), allowNull: false, defaultValue: 'MEDIUM' },
      recipientType: { type: Sequelize.ENUM(...RECIPIENT_TYPES), allowNull: false },
      recipientId: {
        type: Sequelize.INTEGER,
        allowNull: true,
        references: { model: 'Users', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'SET NULL',
      },
      title: { type: Sequelize.STRING, allowNull: false },
      message: { type: Sequelize.TEXT, allowNull: false },
      metadata: { type: Sequelize.JSONB, allowNull: false, defaultValue: {} },
      entityType: { type: Sequelize.STRING(64), allowNull: true },
      entityId: { type: Sequelize.INTEGER, allowNull: true },
      actionUrl: { type: Sequelize.STRING(512), allowNull: true },
      portalType: { type: Sequelize.STRING(16), allowNull: true },
      occurrenceCount: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 1 },
      showBanner: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: false },
      isRead: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: false },
      createdBy: {
        type: Sequelize.INTEGER,
        allowNull: true,
        references: { model: 'Users', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'SET NULL',
      },
      createdAt: { type: Sequelize.DATE, allowNull: false },
      updatedAt: { type: Sequelize.DATE, allowNull: false },
      deletedAt: { type: Sequelize.DATE, allowNull: true },
    });
  },

  async down(queryInterface) {
    await queryInterface.dropTable('partner_notifications');
    await queryInterface.sequelize.query('DROP TYPE IF EXISTS "enum_partner_notifications_recipientType";');
    await queryInterface.dropTable('partner_property_assignments');
  },
};
