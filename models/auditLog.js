'use strict';

const { Model } = require('sequelize');

module.exports = (sequelize, DataTypes) => {
  class AuditLog extends Model {
    static associate(models) {
      AuditLog.belongsTo(models.User, { foreignKey: 'userId', as: 'user' });
      AuditLog.belongsTo(models.User, { foreignKey: 'actorId', as: 'actor' });
    }
  }

  AuditLog.init({
    userId: { type: DataTypes.INTEGER, allowNull: false },
    actorId: DataTypes.INTEGER,
    action: { type: DataTypes.STRING, allowNull: false },
    entityType: { type: DataTypes.STRING, allowNull: false, defaultValue: 'USER_PROFILE' },
    entityId: DataTypes.INTEGER,
    changes: { type: DataTypes.JSONB, defaultValue: {} },
    ipAddress: DataTypes.STRING,
    userAgent: DataTypes.STRING,
  }, {
    sequelize,
    modelName: 'AuditLog',
    tableName: 'audit_logs',
  });

  return AuditLog;
};
