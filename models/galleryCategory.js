'use strict';
const { Model } = require('sequelize');

module.exports = (sequelize, DataTypes) => {
  class GalleryCategory extends Model {
    static associate(models) {
      GalleryCategory.hasMany(models.Gallery, {
        foreignKey: 'categoryId',
        as: 'galleries',
      });
    }
  }

  GalleryCategory.init({
    name: {
      type: DataTypes.STRING,
      allowNull: false,
      unique: true,
    },
    slug: {
      type: DataTypes.STRING,
      allowNull: false,
      unique: true,
    },
    sortOrder: {
      type: DataTypes.INTEGER,
      defaultValue: 0,
    },
    isActive: {
      type: DataTypes.BOOLEAN,
      defaultValue: true,
    },
  }, {
    sequelize,
    modelName: 'GalleryCategory',
    tableName: 'gallery_categories',
    timestamps: true,
  });

  return GalleryCategory;
};
