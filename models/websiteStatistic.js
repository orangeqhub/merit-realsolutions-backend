'use strict';
const { Model } = require('sequelize');
const { CONTENT_STATUSES } = require('../constants/websiteContent');

module.exports = (sequelize, DataTypes) => {
  class WebsiteStatistic extends Model {
    static associate(models) {
      WebsiteStatistic.belongsTo(models.User, { foreignKey: 'createdBy', as: 'creator' });
      WebsiteStatistic.belongsTo(models.User, { foreignKey: 'updatedBy', as: 'updater' });
    }
  }

  WebsiteStatistic.init({
    uuid: {
      type: DataTypes.UUID,
      allowNull: false,
      unique: true,
      defaultValue: DataTypes.UUIDV4,
    },
    icon: DataTypes.STRING,
    number: { type: DataTypes.STRING, allowNull: false, defaultValue: '0' },
    suffix: { type: DataTypes.STRING, defaultValue: '+' },
    title: { type: DataTypes.STRING, allowNull: false },
    description: DataTypes.TEXT,
    displayOrder: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    status: {
      type: DataTypes.ENUM(...CONTENT_STATUSES),
      allowNull: false,
      defaultValue: 'ACTIVE',
    },
    websiteVisible: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
    createdBy: DataTypes.INTEGER,
    updatedBy: DataTypes.INTEGER,
  }, {
    sequelize,
    modelName: 'WebsiteStatistic',
    tableName: 'website_statistics',
    paranoid: true,
    deletedAt: 'deletedAt',
  });

  return WebsiteStatistic;
};
