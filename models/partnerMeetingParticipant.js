'use strict';
const { Model } = require('sequelize');

module.exports = (sequelize, DataTypes) => {
  class PartnerMeetingParticipant extends Model {
    static associate(models) {
      PartnerMeetingParticipant.belongsTo(models.PartnerMeeting, { foreignKey: 'meetingId', as: 'meeting' });
      PartnerMeetingParticipant.belongsTo(models.User, { foreignKey: 'userId', as: 'user' });
    }
  }

  PartnerMeetingParticipant.init({
    meetingId: { type: DataTypes.INTEGER, allowNull: false },
    userId: { type: DataTypes.INTEGER, allowNull: false },
    role: { type: DataTypes.STRING(64), allowNull: false },
    popupSnoozedUntil: DataTypes.DATE,
  }, {
    sequelize,
    modelName: 'PartnerMeetingParticipant',
    tableName: 'partner_meeting_participants',
    indexes: [{ unique: true, fields: ['meetingId', 'userId'] }],
  });

  return PartnerMeetingParticipant;
};
