'use strict';
const { Model } = require('sequelize');

module.exports = (sequelize, DataTypes) => {
  class PropertySpecificationMaster extends Model {
    static associate(models) {
      PropertySpecificationMaster.belongsTo(models.PropertyType, {
        foreignKey: 'propertyTypeId',
        as: 'propertyType',
      });
      PropertySpecificationMaster.hasMany(models.PropertySpecificationValue, {
        foreignKey: 'specificationId',
        as: 'values',
      });
    }
  }

  PropertySpecificationMaster.init({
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
    modelName: 'PropertySpecificationMaster',
    tableName: 'property_specifications_master',
    timestamps: true,
    indexes: [
      {
        unique: true,
        fields: ['propertyTypeId', 'name'],
      },
    ],
  });

  return PropertySpecificationMaster;
};
