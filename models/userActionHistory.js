'use strict';
const { Model } = require('sequelize');

module.exports = (sequelize, DataTypes) => {
  class UserActionHistory extends Model {
    static associate(models) {
      UserActionHistory.belongsTo(models.User, { foreignKey: 'userId', as: 'user' });
      UserActionHistory.belongsTo(models.User, { foreignKey: 'completedBy', as: 'completedByUser' });
    }
  }

  UserActionHistory.init({
    userId: { type: DataTypes.INTEGER, allowNull: false },
    alertKey: { type: DataTypes.STRING(128), allowNull: false },
    category: { type: DataTypes.STRING(64), allowNull: false },
    actionType: { type: DataTypes.STRING(32), allowNull: false },
    title: DataTypes.STRING(255),
    notificationId: DataTypes.INTEGER,
    metadata: { type: DataTypes.JSONB, allowNull: false, defaultValue: {} },
    snoozedUntil: DataTypes.DATE,
    completedBy: DataTypes.INTEGER,
    completedAt: DataTypes.DATE,
    dismissedAt: DataTypes.DATE,
  }, {
    sequelize,
    modelName: 'UserActionHistory',
    tableName: 'user_action_history',
    updatedAt: false,
    indexes: [
      { fields: ['userId', 'createdAt'] },
      { fields: ['userId', 'alertKey'] },
    ],
  });

  return UserActionHistory;
};
