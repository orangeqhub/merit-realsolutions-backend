'use strict';
const { Model } = require('sequelize');
const { GALLERY_MEDIA_TYPES } = require('../constants/gallery');

module.exports = (sequelize, DataTypes) => {
  class GalleryMedia extends Model {
    static associate(models) {
      GalleryMedia.belongsTo(models.Gallery, {
        foreignKey: 'galleryId',
        as: 'gallery',
      });
    }
  }

  GalleryMedia.init({
    galleryId: {
      type: DataTypes.INTEGER,
      allowNull: false,
    },
    mediaType: {
      type: DataTypes.ENUM(...GALLERY_MEDIA_TYPES),
      allowNull: false,
      defaultValue: 'IMAGE',
    },
    imageUrl: DataTypes.STRING,
    videoUrl: DataTypes.STRING,
    sortOrder: {
      type: DataTypes.INTEGER,
      defaultValue: 0,
    },
  }, {
    sequelize,
    modelName: 'GalleryMedia',
    tableName: 'gallery_media',
    timestamps: true,
  });

  return GalleryMedia;
};
