'use strict';
const { Model } = require('sequelize');
const { RECIPIENT_TYPES } = require('../constants/salesCrm');
const { NOTIFICATION_LEVELS, NOTIFICATION_PRIORITIES, PORTAL_TYPES } = require('../constants/notifications');

module.exports = (sequelize, DataTypes) => {
  class PartnerNotification extends Model {
    static associate(models) {
      PartnerNotification.belongsTo(models.User, { foreignKey: 'createdBy', as: 'creator' });
      PartnerNotification.belongsTo(models.User, { foreignKey: 'recipientId', as: 'recipient' });
    }
  }

  PartnerNotification.init({
    uuid: { type: DataTypes.UUID, allowNull: false, unique: true, defaultValue: DataTypes.UUIDV4 },
    type: { type: DataTypes.STRING(64), allowNull: false, defaultValue: 'GENERAL' },
    level: { type: DataTypes.STRING(16), allowNull: false, defaultValue: 'INFO' },
    priority: { type: DataTypes.STRING(16), allowNull: false, defaultValue: 'MEDIUM' },
    recipientType: { type: DataTypes.ENUM(...RECIPIENT_TYPES), allowNull: false },
    recipientId: DataTypes.INTEGER,
    title: { type: DataTypes.STRING, allowNull: false },
    message: { type: DataTypes.TEXT, allowNull: false },
    metadata: { type: DataTypes.JSONB, allowNull: false, defaultValue: {} },
    entityType: DataTypes.STRING(64),
    entityId: DataTypes.INTEGER,
    actionUrl: DataTypes.STRING(512),
    portalType: { type: DataTypes.STRING(16), allowNull: true },
    occurrenceCount: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 1 },
    showBanner: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
    isRead: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
    createdBy: DataTypes.INTEGER,
  }, {
    sequelize,
    modelName: 'PartnerNotification',
    tableName: 'partner_notifications',
    paranoid: true,
    deletedAt: 'deletedAt',
  });

  PartnerNotification.LEVELS = NOTIFICATION_LEVELS;
  PartnerNotification.PRIORITIES = NOTIFICATION_PRIORITIES;

  return PartnerNotification;
};
