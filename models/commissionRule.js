'use strict';

const { Model } = require('sequelize');

module.exports = (sequelize, DataTypes) => {
  class CommissionRule extends Model {
    static associate(models) {
      CommissionRule.belongsTo(models.User, { foreignKey: 'employeeId', as: 'employee' });
      CommissionRule.belongsTo(models.User, { foreignKey: 'createdBy', as: 'creator' });
      CommissionRule.belongsTo(models.User, { foreignKey: 'updatedBy', as: 'updater' });
    }
  }

  CommissionRule.init({
    employeeId: { type: DataTypes.INTEGER, allowNull: false },
    role: { type: DataTypes.STRING, allowNull: false },
    commissionType: { type: DataTypes.ENUM('PERCENTAGE', 'FIXED_AMOUNT'), allowNull: false },
    commissionValue: { type: DataTypes.DECIMAL(15, 2), allowNull: false },
    effectiveFrom: { type: DataTypes.DATEONLY, allowNull: false },
    effectiveTo: { type: DataTypes.DATEONLY, allowNull: true },
    priority: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 1 },
    status: { type: DataTypes.ENUM('ACTIVE', 'INACTIVE', 'SCHEDULED', 'EXPIRED'), allowNull: false, defaultValue: 'ACTIVE' },
    notes: DataTypes.TEXT,
    createdBy: DataTypes.INTEGER,
    updatedBy: DataTypes.INTEGER,
  }, {
    sequelize,
    modelName: 'CommissionRule',
    tableName: 'commission_rules',
  });

  return CommissionRule;
};
