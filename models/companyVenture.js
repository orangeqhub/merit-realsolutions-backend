'use strict';

const { Model } = require('sequelize');

module.exports = (sequelize, DataTypes) => {
  class CompanyVenture extends Model {
    static associate(models) {
      CompanyVenture.belongsTo(models.User, { foreignKey: 'createdBy', as: 'creator' });
    }
  }

  CompanyVenture.init({
    refId: { type: DataTypes.STRING, allowNull: false, unique: true },
    name: { type: DataTypes.STRING, allowNull: false },
    code: DataTypes.STRING,
    state: { type: DataTypes.STRING, allowNull: false },
    district: DataTypes.STRING,
    city: DataTypes.STRING,
    locality: DataTypes.STRING,
    propertyType: DataTypes.STRING,
    basePrice: DataTypes.DECIMAL(15, 2),
    currentPrice: DataTypes.DECIMAL(15, 2),
    isActive: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
    metadata: { type: DataTypes.JSONB, defaultValue: {} },
    createdBy: DataTypes.INTEGER,
  }, {
    sequelize,
    modelName: 'CompanyVenture',
    tableName: 'company_ventures',
  });

  return CompanyVenture;
};
