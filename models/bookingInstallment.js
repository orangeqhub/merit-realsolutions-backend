'use strict';

const { Model } = require('sequelize');
const { INSTALLMENT_STATUSES } = require('../constants/finance');

module.exports = (sequelize, DataTypes) => {
  class BookingInstallment extends Model {
    static associate(models) {
      BookingInstallment.belongsTo(models.Booking, { foreignKey: 'bookingId', as: 'booking' });
      BookingInstallment.belongsTo(models.Payment, { foreignKey: 'paymentId', as: 'payment' });
      BookingInstallment.belongsTo(models.User, { foreignKey: 'createdByUserId', as: 'createdBy' });
      BookingInstallment.belongsTo(models.User, { foreignKey: 'updatedByUserId', as: 'updatedBy' });
    }
  }

  BookingInstallment.init({
    uuid: {
      type: DataTypes.UUID,
      allowNull: false,
      unique: true,
      defaultValue: DataTypes.UUIDV4,
    },
    bookingId: {
      type: DataTypes.INTEGER,
      allowNull: false,
    },
    installmentNumber: {
      type: DataTypes.INTEGER,
      allowNull: false,
    },
    dueDate: DataTypes.DATEONLY,
    amount: {
      type: DataTypes.DECIMAL(15, 2),
      allowNull: false,
      defaultValue: 0,
    },
    paidAmount: {
      type: DataTypes.DECIMAL(15, 2),
      allowNull: false,
      defaultValue: 0,
    },
    pendingAmount: {
      type: DataTypes.DECIMAL(15, 2),
      allowNull: false,
      defaultValue: 0,
    },
    paidDate: DataTypes.DATE,
    paymentMethod: DataTypes.STRING,
    receiptNumber: DataTypes.STRING,
    paymentId: DataTypes.INTEGER,
    status: {
      type: DataTypes.STRING(32),
      allowNull: false,
      defaultValue: 'PENDING',
      validate: { isIn: [INSTALLMENT_STATUSES] },
    },
    remarks: DataTypes.TEXT,
    metadata: {
      type: DataTypes.JSONB,
      allowNull: false,
      defaultValue: {},
    },
    createdByUserId: DataTypes.INTEGER,
    updatedByUserId: DataTypes.INTEGER,
    deletedAt: DataTypes.DATE,
  }, {
    sequelize,
    modelName: 'BookingInstallment',
    tableName: 'booking_installments',
    paranoid: true,
    deletedAt: 'deletedAt',
  });

  return BookingInstallment;
};
