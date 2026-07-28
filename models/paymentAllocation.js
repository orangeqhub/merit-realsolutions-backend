'use strict';

const { Model } = require('sequelize');
const {
  ALLOCATION_TYPES,
  DEFAULT_ALLOCATION_TYPE,
} = require('../constants/paymentModule');

module.exports = (sequelize, DataTypes) => {
  class PaymentAllocation extends Model {
    static associate(models) {
      PaymentAllocation.belongsTo(models.Payment, {
        foreignKey: 'paymentId',
        as: 'payment',
      });
      PaymentAllocation.belongsTo(models.Installment, {
        foreignKey: 'installmentId',
        as: 'installment',
      });
      PaymentAllocation.belongsTo(models.User, {
        foreignKey: 'createdBy',
        as: 'creator',
      });
      PaymentAllocation.belongsTo(models.User, {
        foreignKey: 'updatedBy',
        as: 'updater',
      });
    }
  }

  PaymentAllocation.init(
    {
      uuid: {
        type: DataTypes.UUID,
        allowNull: false,
        unique: true,
        defaultValue: DataTypes.UUIDV4,
      },
      paymentId: { type: DataTypes.INTEGER, allowNull: false },
      installmentId: DataTypes.INTEGER,
      allocatedAmount: {
        type: DataTypes.DECIMAL(15, 2),
        allowNull: false,
        defaultValue: 0,
      },
      allocationOrder: {
        type: DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 1,
      },
      allocationType: {
        type: DataTypes.STRING(32),
        allowNull: false,
        defaultValue: DEFAULT_ALLOCATION_TYPE,
        validate: {
          isIn: {
            args: [ALLOCATION_TYPES],
            msg: `allocationType must be one of: ${ALLOCATION_TYPES.join(', ')}`,
          },
        },
      },
      createdBy: DataTypes.INTEGER,
      updatedBy: DataTypes.INTEGER,
      metadata: {
        type: DataTypes.JSONB,
        allowNull: false,
        defaultValue: {},
      },
    },
    {
      sequelize,
      modelName: 'PaymentAllocation',
      tableName: 'payment_allocations',
      indexes: [
        { fields: ['paymentId'], name: 'payment_allocations_payment_id_idx' },
        { fields: ['installmentId'], name: 'payment_allocations_installment_id_idx' },
        { fields: ['allocationType'], name: 'payment_allocations_type_idx' },
      ],
    }
  );

  PaymentAllocation.TYPES = ALLOCATION_TYPES;

  return PaymentAllocation;
};
