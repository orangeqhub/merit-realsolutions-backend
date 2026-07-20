'use strict';

const { Model } = require('sequelize');
const { COMMISSION_TYPES, COMMISSION_TRANSACTION_STATUSES } = require('../constants/salesAssignment');

module.exports = (sequelize, DataTypes) => {
  class SalesCommissionTransaction extends Model {
    static associate(models) {
      SalesCommissionTransaction.belongsTo(models.User, { foreignKey: 'userId', as: 'user' });
      SalesCommissionTransaction.belongsTo(models.Booking, { foreignKey: 'bookingId', as: 'booking' });
      SalesCommissionTransaction.belongsTo(models.Payment, { foreignKey: 'paymentId', as: 'payment' });
      SalesCommissionTransaction.belongsTo(models.Property, { foreignKey: 'propertyId', as: 'property' });
      SalesCommissionTransaction.belongsTo(models.User, { foreignKey: 'verifiedBy', as: 'verifier' });
    }
  }

  SalesCommissionTransaction.init({
    userId: { type: DataTypes.INTEGER, allowNull: false },
    bookingId: { type: DataTypes.INTEGER, allowNull: false },
    paymentId: { type: DataTypes.INTEGER, allowNull: false, unique: true },
    propertyId: DataTypes.INTEGER,
    commissionType: {
      type: DataTypes.ENUM(...COMMISSION_TYPES),
      allowNull: false,
    },
    commissionValue: { type: DataTypes.DECIMAL(15, 2), allowNull: false },
    baseAmount: { type: DataTypes.DECIMAL(15, 2), allowNull: false },
    calculatedAmount: { type: DataTypes.DECIMAL(15, 2), allowNull: false },
    status: {
      type: DataTypes.ENUM(...COMMISSION_TRANSACTION_STATUSES),
      allowNull: false,
      defaultValue: 'VERIFIED',
    },
    verifiedAt: DataTypes.DATE,
    verifiedBy: DataTypes.INTEGER,
    notes: DataTypes.TEXT,
  }, {
    sequelize,
    modelName: 'SalesCommissionTransaction',
    tableName: 'sales_commission_transactions',
  });

  return SalesCommissionTransaction;
};
