'use strict';

const { Model } = require('sequelize');
const { TIMELINE_EVENT_TYPES } = require('../constants/salesLifecycle');
const { ALL_LIFECYCLE_STAGES } = require('../constants/leadLifecycle');

const EVENT_TYPES = [...new Set([...TIMELINE_EVENT_TYPES, ...ALL_LIFECYCLE_STAGES])];

module.exports = (sequelize, DataTypes) => {
  class SalesTimelineEvent extends Model {
    static associate(models) {
      SalesTimelineEvent.belongsTo(models.CustomerSalesJourney, { foreignKey: 'journeyId', as: 'journey' });
      SalesTimelineEvent.belongsTo(models.LeadLifecycle, { foreignKey: 'leadLifecycleId', as: 'leadLifecycle' });
      SalesTimelineEvent.belongsTo(models.SiteVisitRequest, { foreignKey: 'siteVisitRequestId', as: 'siteVisit' });
      SalesTimelineEvent.belongsTo(models.PropertyEnquiry, { foreignKey: 'propertyEnquiryId', as: 'enquiry' });
      SalesTimelineEvent.belongsTo(models.User, { foreignKey: 'customerUserId', as: 'customer' });
      SalesTimelineEvent.belongsTo(models.User, { foreignKey: 'actorUserId', as: 'actor' });
    }
  }

  SalesTimelineEvent.init({
    journeyId: DataTypes.INTEGER,
    leadLifecycleId: DataTypes.INTEGER,
    siteVisitRequestId: DataTypes.INTEGER,
    propertyEnquiryId: DataTypes.INTEGER,
    customerUserId: DataTypes.INTEGER,
    eventType: {
      type: DataTypes.STRING(48),
      allowNull: false,
      validate: { isIn: [EVENT_TYPES] },
    },
    title: { type: DataTypes.STRING, allowNull: false },
    description: DataTypes.TEXT,
    actorUserId: DataTypes.INTEGER,
    metadata: DataTypes.JSONB,
    visibleToCustomer: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
    visibleToAdmin: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
    visibleToSales: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
  }, {
    sequelize,
    modelName: 'SalesTimelineEvent',
    tableName: 'sales_timeline_events',
  });

  return SalesTimelineEvent;
};
