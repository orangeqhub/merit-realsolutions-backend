'use strict';

const { Model } = require('sequelize');

module.exports = (sequelize, DataTypes) => {
  class SiteVisitNote extends Model {
    static associate(models) {
      SiteVisitNote.belongsTo(models.SiteVisitRequest, { foreignKey: 'siteVisitRequestId', as: 'siteVisit' });
      SiteVisitNote.belongsTo(models.User, { foreignKey: 'authorUserId', as: 'author' });
    }
  }

  SiteVisitNote.init({
    siteVisitRequestId: { type: DataTypes.INTEGER, allowNull: false },
    authorUserId: DataTypes.INTEGER,
    content: { type: DataTypes.TEXT, allowNull: false },
    noteType: { type: DataTypes.STRING, defaultValue: 'GENERAL' },
  }, {
    sequelize,
    modelName: 'SiteVisitNote',
    tableName: 'site_visit_notes',
  });

  return SiteVisitNote;
};
