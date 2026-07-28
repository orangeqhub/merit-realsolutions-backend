'use strict';
const { Model } = require('sequelize');
const { BUILDER_STATUSES } = require('../constants/builder');

module.exports = (sequelize, DataTypes) => {
  class Builder extends Model {
    static associate(models) {
      Builder.hasMany(models.Property, {
        foreignKey: 'builderId',
        as: 'properties',
      });
      Builder.belongsTo(models.User, {
        foreignKey: 'createdBy',
        as: 'creator',
      });
      Builder.belongsTo(models.User, {
        foreignKey: 'updatedBy',
        as: 'updater',
      });
    }
  }

  Builder.init({
    uuid: {
      type: DataTypes.UUID,
      allowNull: false,
      unique: true,
      defaultValue: DataTypes.UUIDV4,
    },
    builderCode: {
      type: DataTypes.STRING,
      allowNull: false,
      unique: true,
    },
    builderName: {
      type: DataTypes.STRING,
      allowNull: false,
    },
    // This is intentionally independent from the builder/company classification.
    salesPartnershipType: {
      type: DataTypes.ENUM('FULL_TIME', 'PART_TIME'),
      allowNull: true,
    },
    logo: DataTypes.STRING,
    coverImage: DataTypes.STRING,
    description: DataTypes.TEXT,
    about: DataTypes.TEXT,
    establishedYear: DataTypes.INTEGER,
    contactPerson: DataTypes.STRING,
    mobile: DataTypes.STRING,
    email: DataTypes.STRING,
    website: DataTypes.STRING,
    officeAddress: DataTypes.TEXT,
    operatingCities: {
      type: DataTypes.JSONB,
      defaultValue: [],
    },
    completedProjects: {
      type: DataTypes.INTEGER,
      defaultValue: 0,
    },
    ongoingProjects: {
      type: DataTypes.INTEGER,
      defaultValue: 0,
    },
    upcomingProjects: {
      type: DataTypes.INTEGER,
      defaultValue: 0,
    },
    reraNumber: DataTypes.STRING,
    facebook: DataTypes.STRING,
    instagram: DataTypes.STRING,
    linkedin: DataTypes.STRING,
    youtube: DataTypes.STRING,
    metaTitle: DataTypes.STRING,
    metaDescription: DataTypes.TEXT,
    status: {
      type: DataTypes.ENUM(...BUILDER_STATUSES),
      allowNull: false,
      defaultValue: 'ACTIVE',
    },
    createdBy: DataTypes.INTEGER,
    updatedBy: DataTypes.INTEGER,
  }, {
    sequelize,
    modelName: 'Builder',
    tableName: 'builders',
    paranoid: true,
    deletedAt: 'deletedAt',
  });

  return Builder;
};
