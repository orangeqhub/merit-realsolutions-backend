'use strict';
const { Model } = require('sequelize');

module.exports = (sequelize, DataTypes) => {
  class PropertyAmenityMaster extends Model {
    static associate(models) {
      PropertyAmenityMaster.belongsTo(models.PropertyType, {
        foreignKey: 'propertyTypeId',
        as: 'propertyType',
      });
      PropertyAmenityMaster.hasMany(models.PropertyAmenityValue, {
        foreignKey: 'amenityId',
        as: 'values',
      });
    }
  }

  PropertyAmenityMaster.init({
    propertyTypeId: {
      type: DataTypes.INTEGER,
      allowNull: false,
    },
    name: {
      type: DataTypes.STRING,
      allowNull: false,
    },
    sortOrder: {
      type: DataTypes.INTEGER,
      defaultValue: 0,
    },
  }, {
    sequelize,
    modelName: 'PropertyAmenityMaster',
    tableName: 'property_amenities_master',
    timestamps: true,
    indexes: [
      {
        unique: true,
        fields: ['propertyTypeId', 'name'],
      },
    ],
  });

  return PropertyAmenityMaster;
};
