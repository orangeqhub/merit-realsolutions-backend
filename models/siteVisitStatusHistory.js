'use strict';

const { Model } = require('sequelize');

module.exports = (sequelize, DataTypes) => {
  class SiteVisitStatusHistory extends Model {
    static associate(models) {
      SiteVisitStatusHistory.belongsTo(models.SiteVisitRequest, { foreignKey: 'siteVisitRequestId', as: 'siteVisit' });
      SiteVisitStatusHistory.belongsTo(models.User, { foreignKey: 'changedByUserId', as: 'changedBy' });
    }
  }

  SiteVisitStatusHistory.init({
    siteVisitRequestId: { type: DataTypes.INTEGER, allowNull: false },
    fromStatus: DataTypes.STRING,
    toStatus: { type: DataTypes.STRING, allowNull: false },
    changedByUserId: DataTypes.INTEGER,
    notes: DataTypes.TEXT,
  }, {
    sequelize,
    modelName: 'SiteVisitStatusHistory',
    tableName: 'site_visit_status_history',
  });

  return SiteVisitStatusHistory;
};
