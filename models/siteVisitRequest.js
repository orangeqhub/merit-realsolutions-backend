'use strict';

const { Model } = require('sequelize');
const { SITE_VISIT_WORKFLOW_STATUSES, SITE_VISIT_OUTCOMES } = require('../constants/siteVisitWorkflow');

module.exports = (sequelize, DataTypes) => {
  class SiteVisitRequest extends Model {
    static associate(models) {
      SiteVisitRequest.belongsTo(models.PartnerMeeting, { foreignKey: 'partnerMeetingId', as: 'meeting' });
      SiteVisitRequest.belongsTo(models.PropertyEnquiry, { foreignKey: 'propertyEnquiryId', as: 'enquiry' });
      SiteVisitRequest.belongsTo(models.Property, { foreignKey: 'propertyId', as: 'property' });
      SiteVisitRequest.belongsTo(models.User, { foreignKey: 'customerUserId', as: 'customer' });
      SiteVisitRequest.belongsTo(models.User, { foreignKey: 'assigneeUserId', as: 'assignee' });
      SiteVisitRequest.hasMany(models.SiteVisitVehicleRequest, { foreignKey: 'siteVisitRequestId', as: 'vehicleRequests' });
      SiteVisitRequest.hasMany(models.SiteVisitAssignment, { foreignKey: 'siteVisitRequestId', as: 'assignments' });
      SiteVisitRequest.hasMany(models.SiteVisitStatusHistory, { foreignKey: 'siteVisitRequestId', as: 'statusHistory' });
      SiteVisitRequest.hasMany(models.SiteVisitNote, { foreignKey: 'siteVisitRequestId', as: 'notes' });
      SiteVisitRequest.belongsTo(models.User, { foreignKey: 'outcomeUpdatedByUserId', as: 'outcomeUpdatedBy' });
      SiteVisitRequest.hasOne(models.CustomerSalesJourney, { foreignKey: 'siteVisitRequestId', as: 'journey' });
    }
  }

  SiteVisitRequest.init({
    uuid: { type: DataTypes.UUID, allowNull: false, unique: true, defaultValue: DataTypes.UUIDV4 },
    partnerMeetingId: { type: DataTypes.INTEGER, allowNull: false, unique: true },
    propertyEnquiryId: DataTypes.INTEGER,
    propertyId: DataTypes.INTEGER,
    customerUserId: DataTypes.INTEGER,
    assigneeUserId: DataTypes.INTEGER,
    customerName: { type: DataTypes.STRING, allowNull: false },
    customerMobile: DataTypes.STRING,
    customerEmail: DataTypes.STRING,
    preferredDate: DataTypes.DATEONLY,
    preferredTime: DataTypes.STRING,
    customerNotes: DataTypes.TEXT,
    vehiclePreference: { type: DataTypes.STRING(16), allowNull: false, defaultValue: 'COMPANY' },
    transportStatus: { type: DataTypes.STRING(32), allowNull: false, defaultValue: 'REQUESTED' },
    workflowStatus: {
      type: DataTypes.STRING(32),
      allowNull: false,
      defaultValue: 'REQUESTED',
      validate: { isIn: [SITE_VISIT_WORKFLOW_STATUSES] },
    },
    visitOutcome: {
      type: DataTypes.STRING(32),
      allowNull: true,
      validate: { isIn: [SITE_VISIT_OUTCOMES] },
    },
    outcomeRemarks: DataTypes.TEXT,
    customerVisibleRemarks: DataTypes.TEXT,
    currentLifecycleStage: DataTypes.STRING(32),
    outcomeUpdatedAt: DataTypes.DATE,
    outcomeUpdatedByUserId: DataTypes.INTEGER,
    nextFollowUpDate: DataTypes.DATEONLY,
    nextMeetingDate: DataTypes.DATEONLY,
    createdBy: DataTypes.INTEGER,
    deletedAt: DataTypes.DATE,
  }, {
    sequelize,
    modelName: 'SiteVisitRequest',
    tableName: 'site_visit_requests',
  });

  return SiteVisitRequest;
};
