'use strict';

const { Model } = require('sequelize');
const {
  PAYMENT_ENGINE_STATUSES,
  PAYMENT_STATUS_TRANSITION_TYPES,
} = require('../constants/paymentModule');

module.exports = (sequelize, DataTypes) => {
  class PaymentStatusHistory extends Model {
    static associate(models) {
      PaymentStatusHistory.belongsTo(models.Payment, {
        foreignKey: 'paymentId',
        as: 'payment',
      });
      PaymentStatusHistory.belongsTo(models.User, {
        foreignKey: 'actorUserId',
        as: 'actor',
      });
      PaymentStatusHistory.belongsTo(models.User, {
        foreignKey: 'createdBy',
        as: 'creator',
      });
    }
  }

  PaymentStatusHistory.init(
    {
      uuid: {
        type: DataTypes.UUID,
        allowNull: false,
        unique: true,
        defaultValue: DataTypes.UUIDV4,
      },
      paymentId: { type: DataTypes.INTEGER, allowNull: false },
      fromStatus: {
        type: DataTypes.STRING(32),
        allowNull: true,
        validate: {
          isInOrNull(value) {
            if (value == null || value === '') return;
            if (!PAYMENT_ENGINE_STATUSES.includes(value)) {
              throw new Error(
                `fromStatus must be one of: ${PAYMENT_ENGINE_STATUSES.join(', ')}`
              );
            }
          },
        },
      },
      toStatus: {
        type: DataTypes.STRING(32),
        allowNull: false,
        validate: {
          isIn: {
            args: [PAYMENT_ENGINE_STATUSES],
            msg: `toStatus must be one of: ${PAYMENT_ENGINE_STATUSES.join(', ')}`,
          },
        },
      },
      fromLegacyStatus: DataTypes.STRING(32),
      toLegacyStatus: DataTypes.STRING(32),
      transitionType: {
        type: DataTypes.STRING(32),
        allowNull: true,
        validate: {
          isIn: {
            args: [PAYMENT_STATUS_TRANSITION_TYPES],
            msg: `transitionType must be one of: ${PAYMENT_STATUS_TRANSITION_TYPES.join(', ')}`,
          },
        },
      },
      reason: DataTypes.TEXT,
      actorUserId: DataTypes.INTEGER,
      createdBy: DataTypes.INTEGER,
      metadata: {
        type: DataTypes.JSONB,
        allowNull: false,
        defaultValue: {},
      },
    },
    {
      sequelize,
      modelName: 'PaymentStatusHistory',
      tableName: 'payment_status_history',
      indexes: [
        { fields: ['paymentId'], name: 'payment_status_history_payment_id_idx' },
        { fields: ['toStatus'], name: 'payment_status_history_to_status_idx' },
        { fields: ['createdAt'], name: 'payment_status_history_created_at_idx' },
      ],
    }
  );

  return PaymentStatusHistory;
};
