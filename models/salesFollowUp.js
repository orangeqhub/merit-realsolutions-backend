'use strict';

const { Model } = require('sequelize');
const { FOLLOWUP_STATUSES, FOLLOWUP_STAGES } = require('../constants/salesFollowUp');

module.exports = (sequelize, DataTypes) => {
  class SalesFollowUp extends Model {
    static associate(models) {
      SalesFollowUp.belongsTo(models.CustomerSalesJourney, { foreignKey: 'journeyId', as: 'journey' });
      SalesFollowUp.belongsTo(models.SiteVisitRequest, { foreignKey: 'siteVisitRequestId', as: 'siteVisit' });
      SalesFollowUp.belongsTo(models.User, { foreignKey: 'customerUserId', as: 'customer' });
      SalesFollowUp.belongsTo(models.Property, { foreignKey: 'propertyId', as: 'property' });
      SalesFollowUp.belongsTo(models.User, { foreignKey: 'assigneeUserId', as: 'assignee' });
      SalesFollowUp.belongsTo(models.User, { foreignKey: 'createdByUserId', as: 'createdBy' });
      SalesFollowUp.belongsTo(models.User, { foreignKey: 'completedByUserId', as: 'completedBy' });
    }
  }

  SalesFollowUp.init({
    journeyId: DataTypes.INTEGER,
    siteVisitRequestId: DataTypes.INTEGER,
    customerUserId: DataTypes.INTEGER,
    propertyId: DataTypes.INTEGER,
    assigneeUserId: DataTypes.INTEGER,
    stage: {
      type: DataTypes.STRING(32),
      allowNull: false,
      defaultValue: 'SITE_VISIT',
      validate: { isIn: [FOLLOWUP_STAGES] },
    },
    followUpDate: { type: DataTypes.DATEONLY, allowNull: false },
    followUpTime: DataTypes.STRING,
    notes: DataTypes.TEXT,
    status: {
      type: DataTypes.STRING(32),
      allowNull: false,
      defaultValue: 'PENDING',
      validate: { isIn: [FOLLOWUP_STATUSES] },
    },
    reminderAt: DataTypes.DATE,
    completedAt: DataTypes.DATE,
    completedByUserId: DataTypes.INTEGER,
    createdByUserId: DataTypes.INTEGER,
  }, {
    sequelize,
    modelName: 'SalesFollowUp',
    tableName: 'sales_followups',
  });

  return SalesFollowUp;
};
