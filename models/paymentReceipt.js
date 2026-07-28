'use strict';

const { Model } = require('sequelize');
const {
  RECEIPT_STATUSES,
  DEFAULT_RECEIPT_STATUS,
} = require('../constants/paymentModule');

module.exports = (sequelize, DataTypes) => {
  class PaymentReceipt extends Model {
    static associate(models) {
      PaymentReceipt.belongsTo(models.Payment, {
        foreignKey: 'paymentId',
        as: 'payment',
      });
      PaymentReceipt.belongsTo(models.User, {
        foreignKey: 'issuedBy',
        as: 'issuer',
      });
      PaymentReceipt.belongsTo(models.User, {
        foreignKey: 'voidedBy',
        as: 'voider',
      });
    }
  }

  PaymentReceipt.init(
    {
      uuid: {
        type: DataTypes.UUID,
        allowNull: false,
        unique: true,
        defaultValue: DataTypes.UUIDV4,
      },
      paymentId: { type: DataTypes.INTEGER, allowNull: false },
      receiptNumber: {
        type: DataTypes.STRING(64),
        allowNull: false,
        unique: true,
      },
      receiptStatus: {
        type: DataTypes.STRING(32),
        allowNull: false,
        defaultValue: DEFAULT_RECEIPT_STATUS,
        validate: {
          isIn: {
            args: [RECEIPT_STATUSES],
            msg: `receiptStatus must be one of: ${RECEIPT_STATUSES.join(', ')}`,
          },
        },
      },
      receiptDate: {
        type: DataTypes.DATE,
        allowNull: false,
        defaultValue: DataTypes.NOW,
      },
      bookingSnapshot: {
        type: DataTypes.JSONB,
        allowNull: false,
        defaultValue: {},
      },
      customerSnapshot: {
        type: DataTypes.JSONB,
        allowNull: false,
        defaultValue: {},
      },
      paymentSnapshot: {
        type: DataTypes.JSONB,
        allowNull: false,
        defaultValue: {},
      },
      issuedBy: DataTypes.INTEGER,
      voidedBy: DataTypes.INTEGER,
      voidedAt: DataTypes.DATE,
      voidReason: DataTypes.TEXT,
      version: {
        type: DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 1,
      },
      metadata: {
        type: DataTypes.JSONB,
        allowNull: false,
        defaultValue: {},
      },
      attributes: {
        type: DataTypes.JSONB,
        allowNull: false,
        defaultValue: {},
      },
    },
    {
      sequelize,
      modelName: 'PaymentReceipt',
      tableName: 'payment_receipts',
      // Receipts are never physically deleted
      paranoid: false,
      indexes: [
        { fields: ['paymentId'], name: 'payment_receipts_payment_id_idx' },
        { fields: ['receiptNumber'], name: 'payment_receipts_receipt_number_idx' },
        { fields: ['receiptStatus'], name: 'payment_receipts_status_idx' },
        { fields: ['receiptDate'], name: 'payment_receipts_receipt_date_idx' },
      ],
    }
  );

  PaymentReceipt.STATUSES = RECEIPT_STATUSES;

  return PaymentReceipt;
};
