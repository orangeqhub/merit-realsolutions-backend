'use strict';

const { Model } = require('sequelize');
const { LIFECYCLE_STAGES } = require('../constants/salesLifecycle');
const { ALL_LIFECYCLE_STAGES } = require('../constants/leadLifecycle');

const JOURNEY_STAGES = [...new Set([...LIFECYCLE_STAGES, ...ALL_LIFECYCLE_STAGES])];

module.exports = (sequelize, DataTypes) => {
  class CustomerSalesJourney extends Model {
    static associate(models) {
      CustomerSalesJourney.belongsTo(models.PropertyEnquiry, { foreignKey: 'propertyEnquiryId', as: 'enquiry' });
      CustomerSalesJourney.belongsTo(models.LeadLifecycle, { foreignKey: 'leadLifecycleId', as: 'leadLifecycle' });
      CustomerSalesJourney.belongsTo(models.SiteVisitRequest, { foreignKey: 'siteVisitRequestId', as: 'siteVisit' });
      CustomerSalesJourney.belongsTo(models.User, { foreignKey: 'customerUserId', as: 'customer' });
      CustomerSalesJourney.belongsTo(models.User, { foreignKey: 'assigneeUserId', as: 'assignee' });
      CustomerSalesJourney.belongsTo(models.Property, { foreignKey: 'propertyId', as: 'property' });
      CustomerSalesJourney.belongsTo(models.Booking, { foreignKey: 'bookingId', as: 'booking' });
      CustomerSalesJourney.hasMany(models.SalesTimelineEvent, { foreignKey: 'journeyId', as: 'timelineEvents' });
      CustomerSalesJourney.hasMany(models.SalesFollowUp, { foreignKey: 'journeyId', as: 'followUps' });
      CustomerSalesJourney.hasMany(models.SalesNegotiation, { foreignKey: 'journeyId', as: 'negotiations' });
      CustomerSalesJourney.hasMany(models.SaleLegalDocument, { foreignKey: 'journeyId', as: 'legalDocuments' });
    }
  }

  CustomerSalesJourney.init({
    propertyEnquiryId: DataTypes.INTEGER,
    siteVisitRequestId: DataTypes.INTEGER,
    leadLifecycleId: DataTypes.INTEGER,
    customerUserId: DataTypes.INTEGER,
    propertyId: DataTypes.INTEGER,
    assigneeUserId: DataTypes.INTEGER,
    bookingId: DataTypes.INTEGER,
    currentStage: {
      type: DataTypes.STRING(32),
      allowNull: false,
      defaultValue: 'ENQUIRY',
      validate: { isIn: [JOURNEY_STAGES] },
    },
    visitOutcome: DataTypes.STRING(32),
    metadata: DataTypes.JSONB,
  }, {
    sequelize,
    modelName: 'CustomerSalesJourney',
    tableName: 'customer_sales_journeys',
  });

  return CustomerSalesJourney;
};
