'use strict';
const { Model } = require('sequelize');
const { CONTENT_STATUSES } = require('../constants/websiteContent');

module.exports = (sequelize, DataTypes) => {
  class WebsiteCompanyHighlight extends Model {
    static associate(models) {
      WebsiteCompanyHighlight.belongsTo(models.User, { foreignKey: 'createdBy', as: 'creator' });
      WebsiteCompanyHighlight.belongsTo(models.User, { foreignKey: 'updatedBy', as: 'updater' });
    }
  }

  WebsiteCompanyHighlight.init({
    uuid: {
      type: DataTypes.UUID,
      allowNull: false,
      unique: true,
      defaultValue: DataTypes.UUIDV4,
    },
    title: { type: DataTypes.STRING, allowNull: false },
    displayOrder: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    status: {
      type: DataTypes.ENUM(...CONTENT_STATUSES),
      allowNull: false,
      defaultValue: 'ACTIVE',
    },
    createdBy: DataTypes.INTEGER,
    updatedBy: DataTypes.INTEGER,
  }, {
    sequelize,
    modelName: 'WebsiteCompanyHighlight',
    tableName: 'website_company_highlights',
    paranoid: true,
    deletedAt: 'deletedAt',
  });

  return WebsiteCompanyHighlight;
};
