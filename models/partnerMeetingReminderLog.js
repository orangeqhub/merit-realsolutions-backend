'use strict';
const { Model } = require('sequelize');

module.exports = (sequelize, DataTypes) => {
  class PartnerMeetingReminderLog extends Model {
    static associate(models) {
      PartnerMeetingReminderLog.belongsTo(models.PartnerMeeting, { foreignKey: 'meetingId', as: 'meeting' });
      PartnerMeetingReminderLog.belongsTo(models.User, { foreignKey: 'recipientId', as: 'recipient' });
      PartnerMeetingReminderLog.belongsTo(models.PartnerNotification, { foreignKey: 'notificationId', as: 'notification' });
    }
  }

  PartnerMeetingReminderLog.init({
    meetingId: { type: DataTypes.INTEGER, allowNull: false },
    recipientId: { type: DataTypes.INTEGER, allowNull: false },
    recipientRole: { type: DataTypes.STRING(64), allowNull: false },
    reminderStage: { type: DataTypes.STRING(32), allowNull: false },
    notificationId: DataTypes.INTEGER,
    sentAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
  }, {
    sequelize,
    modelName: 'PartnerMeetingReminderLog',
    tableName: 'partner_meeting_reminder_logs',
    updatedAt: false,
    indexes: [{ unique: true, fields: ['meetingId', 'recipientId', 'reminderStage'] }],
  });

  return PartnerMeetingReminderLog;
};
