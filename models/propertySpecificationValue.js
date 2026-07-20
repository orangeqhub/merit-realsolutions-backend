'use strict';
const { Model } = require('sequelize');

module.exports = (sequelize, DataTypes) => {
  class PropertySpecificationValue extends Model {
    static associate(models) {
      PropertySpecificationValue.belongsTo(models.Property, {
        foreignKey: 'propertyId',
        as: 'property',
      });
      PropertySpecificationValue.belongsTo(models.PropertySpecificationMaster, {
        foreignKey: 'specificationId',
        as: 'specification',
      });
    }
  }

  PropertySpecificationValue.init({
    propertyId: {
      type: DataTypes.INTEGER,
      allowNull: false,
    },
    specificationId: {
      type: DataTypes.INTEGER,
      allowNull: false,
    },
    value: {
      type: DataTypes.TEXT,
      allowNull: false,
      defaultValue: '',
    },
  }, {
    sequelize,
    modelName: 'PropertySpecificationValue',
    tableName: 'property_specification_values',
    timestamps: true,
    indexes: [
      {
        unique: true,
        fields: ['propertyId', 'specificationId'],
      },
    ],
  });

  return PropertySpecificationValue;
};
