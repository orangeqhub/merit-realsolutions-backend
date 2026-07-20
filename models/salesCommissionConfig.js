'use strict';

const { Model } = require('sequelize');
const { COMMISSION_TYPES } = require('../constants/salesAssignment');

module.exports = (sequelize, DataTypes) => {
  class SalesCommissionConfig extends Model {
    static associate(models) {
      SalesCommissionConfig.belongsTo(models.User, { foreignKey: 'userId', as: 'user' });
      SalesCommissionConfig.belongsTo(models.User, { foreignKey: 'createdBy', as: 'creator' });
    }
  }

  SalesCommissionConfig.init({
    userId: { type: DataTypes.INTEGER, allowNull: false },
    commissionType: {
      type: DataTypes.ENUM(...COMMISSION_TYPES),
      allowNull: false,
    },
    commissionValue: {
      type: DataTypes.DECIMAL(15, 2),
      allowNull: false,
    },
    effectiveFrom: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    effectiveTo: DataTypes.DATE,
    isActive: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
    notes: DataTypes.TEXT,
    createdBy: DataTypes.INTEGER,
  }, {
    sequelize,
    modelName: 'SalesCommissionConfig',
    tableName: 'sales_commission_config',
  });

  return SalesCommissionConfig;
};
