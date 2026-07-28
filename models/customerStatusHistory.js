'use strict';

const { Model } = require('sequelize');
const {
  CUSTOMER_LIFECYCLE_STATUSES,
  CUSTOMER_STATUS_TRANSITION_TYPES,
} = require('../constants/customerModule');

module.exports = (sequelize, DataTypes) => {
  class CustomerStatusHistory extends Model {
    static associate(models) {
      CustomerStatusHistory.belongsTo(models.Customer, {
        foreignKey: 'customerId',
        as: 'customer',
      });
      if (models.User) {
        CustomerStatusHistory.belongsTo(models.User, {
          foreignKey: 'actorUserId',
          as: 'actor',
          constraints: false,
        });
        CustomerStatusHistory.belongsTo(models.User, {
          foreignKey: 'createdBy',
          as: 'creator',
          constraints: false,
        });
        CustomerStatusHistory.belongsTo(models.User, {
          foreignKey: 'updatedBy',
          as: 'updater',
          constraints: false,
        });
      }
    }
  }

  CustomerStatusHistory.init(
    {
      uuid: {
        type: DataTypes.UUID,
        allowNull: false,
        unique: true,
        defaultValue: DataTypes.UUIDV4,
      },
      customerId: { type: DataTypes.INTEGER, allowNull: false },
      fromStatus: {
        type: DataTypes.STRING(32),
        allowNull: true,
        validate: {
          isInOrNull(value) {
            if (value == null || value === '') return;
            if (!CUSTOMER_LIFECYCLE_STATUSES.includes(value)) {
              throw new Error(`fromStatus must be one of: ${CUSTOMER_LIFECYCLE_STATUSES.join(', ')}`);
            }
          },
        },
      },
      toStatus: {
        type: DataTypes.STRING(32),
        allowNull: false,
        validate: {
          isIn: {
            args: [CUSTOMER_LIFECYCLE_STATUSES],
            msg: `toStatus must be one of: ${CUSTOMER_LIFECYCLE_STATUSES.join(', ')}`,
          },
        },
      },
      transitionType: {
        type: DataTypes.STRING(32),
        allowNull: true,
        validate: {
          isInOrNull(value) {
            if (value == null || value === '') return;
            if (!CUSTOMER_STATUS_TRANSITION_TYPES.includes(value)) {
              throw new Error(
                `transitionType must be one of: ${CUSTOMER_STATUS_TRANSITION_TYPES.join(', ')}`
              );
            }
          },
        },
      },
      actorUserId: DataTypes.INTEGER,
      reason: DataTypes.TEXT,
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
      createdBy: DataTypes.INTEGER,
      updatedBy: DataTypes.INTEGER,
      deletedAt: DataTypes.DATE,
    },
    {
      sequelize,
      modelName: 'CustomerStatusHistory',
      tableName: 'customer_status_history',
      paranoid: true,
      indexes: [
        { fields: ['customerId'], name: 'customer_status_history_customer_id_idx' },
        { fields: ['toStatus'], name: 'customer_status_history_to_status_idx' },
        { fields: ['createdAt'], name: 'customer_status_history_created_at_idx' },
        { fields: ['deletedAt'], name: 'customer_status_history_deleted_at_idx' },
      ],
    }
  );

  CustomerStatusHistory.TRANSITION_TYPES = CUSTOMER_STATUS_TRANSITION_TYPES;

  return CustomerStatusHistory;
};
