'use strict';

const { Model } = require('sequelize');

const CUSTOMER_DECISIONS = ['PENDING', 'ACCEPTED', 'REJECTED', 'COUNTER'];

module.exports = (sequelize, DataTypes) => {
  class SalesNegotiation extends Model {
    static associate(models) {
      SalesNegotiation.belongsTo(models.CustomerSalesJourney, { foreignKey: 'journeyId', as: 'journey' });
      SalesNegotiation.belongsTo(models.SiteVisitRequest, { foreignKey: 'siteVisitRequestId', as: 'siteVisit' });
      SalesNegotiation.belongsTo(models.User, { foreignKey: 'customerUserId', as: 'customer' });
      SalesNegotiation.belongsTo(models.Property, { foreignKey: 'propertyId', as: 'property' });
      SalesNegotiation.belongsTo(models.User, { foreignKey: 'assigneeUserId', as: 'assignee' });
      SalesNegotiation.belongsTo(models.User, { foreignKey: 'createdByUserId', as: 'createdBy' });
    }
  }

  SalesNegotiation.init({
    journeyId: DataTypes.INTEGER,
    siteVisitRequestId: DataTypes.INTEGER,
    customerUserId: DataTypes.INTEGER,
    propertyId: DataTypes.INTEGER,
    assigneeUserId: DataTypes.INTEGER,
    listPrice: DataTypes.DECIMAL(14, 2),
    negotiationAmount: DataTypes.DECIMAL(14, 2),
    discount: DataTypes.DECIMAL(14, 2),
    finalPrice: DataTypes.DECIMAL(14, 2),
    customerDecision: {
      type: DataTypes.STRING(32),
      allowNull: false,
      defaultValue: 'PENDING',
      validate: { isIn: [CUSTOMER_DECISIONS] },
    },
    expectedClosingDate: DataTypes.DATEONLY,
    negotiationNotes: DataTypes.TEXT,
    salesRemarks: DataTypes.TEXT,
    customerVisibleNotes: DataTypes.TEXT,
    createdByUserId: DataTypes.INTEGER,
  }, {
    sequelize,
    modelName: 'SalesNegotiation',
    tableName: 'sales_negotiations',
  });

  return SalesNegotiation;
};
