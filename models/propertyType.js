'use strict';
const { Model } = require('sequelize');

module.exports = (sequelize, DataTypes) => {
  class PropertyType extends Model {
    static associate(models) {
      PropertyType.hasMany(models.PropertySpecificationMaster, {
        foreignKey: 'propertyTypeId',
        as: 'specifications',
      });
      PropertyType.hasMany(models.PropertyAmenityMaster, {
        foreignKey: 'propertyTypeId',
        as: 'amenities',
      });
      PropertyType.hasMany(models.Property, {
        foreignKey: 'propertyTypeId',
        as: 'properties',
      });
    }
  }

  PropertyType.init({
    name: {
      type: DataTypes.STRING,
      allowNull: false,
      unique: true,
    },
    category: {
      type: DataTypes.STRING,
      allowNull: false,
    },
  }, {
    sequelize,
    modelName: 'PropertyType',
    tableName: 'property_types',
    timestamps: true,
  });

  return PropertyType;
};
