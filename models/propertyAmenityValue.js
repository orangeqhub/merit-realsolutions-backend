'use strict';
const { Model } = require('sequelize');

module.exports = (sequelize, DataTypes) => {
  class PropertyAmenityValue extends Model {
    static associate(models) {
      PropertyAmenityValue.belongsTo(models.Property, {
        foreignKey: 'propertyId',
        as: 'property',
      });
      PropertyAmenityValue.belongsTo(models.PropertyAmenityMaster, {
        foreignKey: 'amenityId',
        as: 'amenity',
      });
    }
  }

  PropertyAmenityValue.init({
    propertyId: {
      type: DataTypes.INTEGER,
      allowNull: false,
    },
    amenityId: {
      type: DataTypes.INTEGER,
      allowNull: false,
    },
  }, {
    sequelize,
    modelName: 'PropertyAmenityValue',
    tableName: 'property_amenity_values',
    timestamps: true,
    indexes: [
      {
        unique: true,
        fields: ['propertyId', 'amenityId'],
      },
    ],
  });

  return PropertyAmenityValue;
};
