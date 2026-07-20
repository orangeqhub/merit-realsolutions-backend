'use strict';

const { Model } = require('sequelize');
const { ALL_LIFECYCLE_STAGES } = require('../constants/leadLifecycle');

module.exports = (sequelize, DataTypes) => {
  class LeadLifecycle extends Model {
    static associate(models) {
      LeadLifecycle.belongsTo(models.User, { foreignKey: 'customerId', as: 'customer' });
      LeadLifecycle.belongsTo(models.Property, { foreignKey: 'propertyId', as: 'property' });
      LeadLifecycle.belongsTo(models.User, { foreignKey: 'assignedSalesUserId', as: 'assignee' });
      LeadLifecycle.belongsTo(models.User, { foreignKey: 'changedBy', as: 'changedByUser' });
      LeadLifecycle.belongsTo(models.PropertyEnquiry, { foreignKey: 'propertyEnquiryId', as: 'enquiry' });
      LeadLifecycle.belongsTo(models.SiteVisitRequest, { foreignKey: 'siteVisitRequestId', as: 'siteVisit' });
      LeadLifecycle.belongsTo(models.Booking, { foreignKey: 'bookingId', as: 'booking' });
      LeadLifecycle.hasMany(models.LeadLifecycleHistory, { foreignKey: 'leadLifecycleId', as: 'history' });
      LeadLifecycle.hasOne(models.CustomerSalesJourney, { foreignKey: 'leadLifecycleId', as: 'journey' });
      LeadLifecycle.hasMany(models.SalesTimelineEvent, { foreignKey: 'leadLifecycleId', as: 'timelineEvents' });
    }
  }

  LeadLifecycle.init({
    customerId: { type: DataTypes.INTEGER, allowNull: false },
    propertyId: { type: DataTypes.INTEGER, allowNull: false },
    assignedSalesUserId: DataTypes.INTEGER,
    propertyEnquiryId: DataTypes.INTEGER,
    siteVisitRequestId: DataTypes.INTEGER,
    bookingId: DataTypes.INTEGER,
    currentStage: {
      type: DataTypes.STRING(48),
      allowNull: false,
      defaultValue: 'NEW_ENQUIRY',
      validate: { isIn: [ALL_LIFECYCLE_STAGES] },
    },
    previousStage: DataTypes.STRING(48),
    remarks: DataTypes.TEXT,
    changedBy: DataTypes.INTEGER,
    changedByRole: DataTypes.STRING(32),
    sourceModule: DataTypes.STRING(64),
    changedAt: DataTypes.DATE,
    metadata: DataTypes.JSONB,
  }, {
    sequelize,
    modelName: 'LeadLifecycle',
    tableName: 'lead_lifecycle',
    indexes: [
      { unique: true, fields: ['customerId', 'propertyId'], name: 'lead_lifecycle_customer_property_unique' },
    ],
  });

  return LeadLifecycle;
};
