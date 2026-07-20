'use strict';
const { Model } = require('sequelize');

module.exports = (sequelize, DataTypes) => {
  class UserAlertState extends Model {
    static associate(models) {
      UserAlertState.belongsTo(models.User, { foreignKey: 'userId', as: 'user' });
      UserAlertState.belongsTo(models.PartnerNotification, { foreignKey: 'notificationId', as: 'notification' });
    }
  }

  UserAlertState.init({
    userId: { type: DataTypes.INTEGER, allowNull: false },
    alertKey: { type: DataTypes.STRING(128), allowNull: false },
    notificationId: DataTypes.INTEGER,
    snoozedUntil: DataTypes.DATE,
    dismissedAt: DataTypes.DATE,
  }, {
    sequelize,
    modelName: 'UserAlertState',
    tableName: 'user_alert_states',
    indexes: [{ unique: true, fields: ['userId', 'alertKey'] }],
  });

  return UserAlertState;
};
