'use strict';

const { Model } = require('sequelize');
const { ADJUSTMENT_TYPES } = require('../constants/paymentModule');

module.exports = (sequelize, DataTypes) => {
  class PaymentAdjustment extends Model {
    static associate(models) {
      PaymentAdjustment.belongsTo(models.Payment, {
        foreignKey: 'paymentId',
        as: 'payment',
      });
      PaymentAdjustment.belongsTo(models.User, {
        foreignKey: 'approvedBy',
        as: 'approver',
      });
      PaymentAdjustment.belongsTo(models.User, {
        foreignKey: 'createdBy',
        as: 'creator',
      });
      PaymentAdjustment.belongsTo(models.User, {
        foreignKey: 'updatedBy',
        as: 'updater',
      });
    }
  }

  PaymentAdjustment.init(
    {
      uuid: {
        type: DataTypes.UUID,
        allowNull: false,
        unique: true,
        defaultValue: DataTypes.UUIDV4,
      },
      paymentId: { type: DataTypes.INTEGER, allowNull: false },
      adjustmentType: {
        type: DataTypes.STRING(32),
        allowNull: false,
        validate: {
          isIn: {
            args: [ADJUSTMENT_TYPES],
            msg: `adjustmentType must be one of: ${ADJUSTMENT_TYPES.join(', ')}`,
          },
        },
      },
      amount: {
        type: DataTypes.DECIMAL(15, 2),
        allowNull: false,
        defaultValue: 0,
      },
      reason: {
        type: DataTypes.TEXT,
        allowNull: false,
      },
      approvedBy: DataTypes.INTEGER,
      approvedAt: DataTypes.DATE,
      createdBy: DataTypes.INTEGER,
      updatedBy: DataTypes.INTEGER,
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
      modelName: 'PaymentAdjustment',
      tableName: 'payment_adjustments',
      indexes: [
        { fields: ['paymentId'], name: 'payment_adjustments_payment_id_idx' },
        { fields: ['adjustmentType'], name: 'payment_adjustments_type_idx' },
        { fields: ['createdAt'], name: 'payment_adjustments_created_at_idx' },
      ],
    }
  );

  PaymentAdjustment.TYPES = ADJUSTMENT_TYPES;

  return PaymentAdjustment;
};
