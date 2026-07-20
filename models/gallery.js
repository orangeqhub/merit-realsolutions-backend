'use strict';
const { Model } = require('sequelize');
const { GALLERY_STATUSES } = require('../constants/gallery');

module.exports = (sequelize, DataTypes) => {
  class Gallery extends Model {
    static associate(models) {
      Gallery.belongsTo(models.GalleryCategory, {
        foreignKey: 'categoryId',
        as: 'categoryRef',
      });
      Gallery.belongsTo(models.User, {
        foreignKey: 'createdBy',
        as: 'creator',
      });
      Gallery.belongsTo(models.User, {
        foreignKey: 'updatedBy',
        as: 'updater',
      });
      Gallery.hasMany(models.GalleryMedia, {
        foreignKey: 'galleryId',
        as: 'media',
      });
    }
  }

  Gallery.init({
    uuid: {
      type: DataTypes.UUID,
      allowNull: false,
      unique: true,
      defaultValue: DataTypes.UUIDV4,
    },
    title: {
      type: DataTypes.STRING,
      allowNull: false,
    },
    categoryId: {
      type: DataTypes.INTEGER,
      allowNull: false,
    },
    category: {
      type: DataTypes.STRING,
      allowNull: false,
    },
    description: DataTypes.TEXT,
    coverImage: DataTypes.STRING,
    status: {
      type: DataTypes.ENUM(...GALLERY_STATUSES),
      allowNull: false,
      defaultValue: 'DRAFT',
    },
    displayOrder: {
      type: DataTypes.INTEGER,
      defaultValue: 0,
    },
    createdBy: DataTypes.INTEGER,
    updatedBy: DataTypes.INTEGER,
  }, {
    sequelize,
    modelName: 'Gallery',
    tableName: 'gallery',
    paranoid: true,
    deletedAt: 'deletedAt',
  });

  return Gallery;
};
