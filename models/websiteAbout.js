'use strict';
const { Model } = require('sequelize');
const { CONTENT_STATUSES } = require('../constants/websiteContent');

module.exports = (sequelize, DataTypes) => {
  class WebsiteAbout extends Model {
    static associate(models) {
      WebsiteAbout.belongsTo(models.User, { foreignKey: 'createdBy', as: 'creator' });
      WebsiteAbout.belongsTo(models.User, { foreignKey: 'updatedBy', as: 'updater' });
    }
  }

  WebsiteAbout.init({
    uuid: {
      type: DataTypes.UUID,
      allowNull: false,
      unique: true,
      defaultValue: DataTypes.UUIDV4,
    },
    companyImage: DataTypes.STRING,
    smallHeading: DataTypes.STRING,
    mainHeading: DataTypes.STRING,
    descriptionParagraph1: DataTypes.TEXT,
    descriptionParagraph2: DataTypes.TEXT,
    descriptionParagraph3: DataTypes.TEXT,
    experienceNumber: { type: DataTypes.STRING, defaultValue: '15' },
    experienceSuffix: { type: DataTypes.STRING, defaultValue: '+' },
    experienceLabel: { type: DataTypes.STRING, defaultValue: 'Years of Excellence' },
    status: {
      type: DataTypes.ENUM(...CONTENT_STATUSES),
      allowNull: false,
      defaultValue: 'ACTIVE',
    },
    createdBy: DataTypes.INTEGER,
    updatedBy: DataTypes.INTEGER,
  }, {
    sequelize,
    modelName: 'WebsiteAbout',
    tableName: 'website_about',
    paranoid: true,
    deletedAt: 'deletedAt',
  });

  return WebsiteAbout;
};
