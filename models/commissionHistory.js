'use strict';
const { Model } = require('sequelize');
module.exports = (sequelize, DataTypes) => {
  class CommissionHistory extends Model { static associate(models) { CommissionHistory.belongsTo(models.CommissionLedger, { foreignKey: 'commissionLedgerId', as: 'ledger' }); CommissionHistory.belongsTo(models.User, { foreignKey: 'updatedBy', as: 'updater' }); } }
  CommissionHistory.init({ commissionLedgerId: { type: DataTypes.INTEGER, allowNull: false }, previousAmount: DataTypes.DECIMAL(15, 2), newAmount: DataTypes.DECIMAL(15, 2), reason: { type: DataTypes.STRING(255), allowNull: false }, updatedBy: DataTypes.INTEGER, updatedTime: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW } }, { sequelize, modelName: 'CommissionHistory', tableName: 'commission_history' });
  return CommissionHistory;
};
