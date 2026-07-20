'use strict';
const { Model } = require('sequelize');
const { MEETING_STATUSES, MEETING_TYPES } = require('../constants/salesCrm');

module.exports = (sequelize, DataTypes) => {
  class PartnerMeeting extends Model {
    static associate(models) {
      PartnerMeeting.belongsTo(models.User, { foreignKey: 'assigneeUserId', as: 'assignee' });
      PartnerMeeting.belongsTo(models.User, { foreignKey: 'customerUserId', as: 'customer' });
      PartnerMeeting.belongsTo(models.Property, { foreignKey: 'propertyId', as: 'property' });
      PartnerMeeting.belongsTo(models.PropertyEnquiry, { foreignKey: 'propertyEnquiryId', as: 'enquiry' });
      PartnerMeeting.belongsTo(models.User, { foreignKey: 'createdBy', as: 'creator' });
      PartnerMeeting.hasMany(models.PartnerMeetingParticipant, { foreignKey: 'meetingId', as: 'participants' });
      PartnerMeeting.hasMany(models.PartnerMeetingReminderLog, { foreignKey: 'meetingId', as: 'reminderLogs' });
    }
  }

  PartnerMeeting.init({
    uuid: { type: DataTypes.UUID, allowNull: false, unique: true, defaultValue: DataTypes.UUIDV4 },
    title: { type: DataTypes.STRING, allowNull: false },
    meetingType: { type: DataTypes.ENUM(...MEETING_TYPES), allowNull: false, defaultValue: 'OFFICE' },
    assigneeUserId: DataTypes.INTEGER,
    customerUserId: DataTypes.INTEGER,
    propertyId: DataTypes.INTEGER,
    propertyEnquiryId: DataTypes.INTEGER,
    ventureRef: DataTypes.STRING,
    ventureName: DataTypes.STRING,
    meetingDate: { type: DataTypes.DATEONLY, allowNull: false },
    meetingTime: { type: DataTypes.STRING, allowNull: false },
    location: DataTypes.STRING,
    meetLink: DataTypes.STRING,
    remarks: DataTypes.TEXT,
    agenda: DataTypes.TEXT,
    outcome: DataTypes.STRING(64),
    outcomeNotes: DataTypes.TEXT,
    sendEmail: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
    sendWhatsApp: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
    notifyInApp: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
    reminderStages: { type: DataTypes.JSONB, allowNull: false, defaultValue: [] },
    scheduledAt: DataTypes.DATE,
    status: { type: DataTypes.ENUM(...MEETING_STATUSES), allowNull: false, defaultValue: 'UPCOMING' },
    createdBy: DataTypes.INTEGER,
    deletedAt: DataTypes.DATE,
  }, {
    sequelize,
    modelName: 'PartnerMeeting',
    tableName: 'partner_meetings',
  });

  return PartnerMeeting;
};
