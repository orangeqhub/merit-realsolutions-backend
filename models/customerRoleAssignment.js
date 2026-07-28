'use strict';

const { Model } = require('sequelize');
const {
  CUSTOMER_ROLE_TYPES,
  DEFAULT_CUSTOMER_TYPE,
} = require('../constants/customerModule');

module.exports = (sequelize, DataTypes) => {
  class CustomerRoleAssignment extends Model {
    static associate(models) {
      CustomerRoleAssignment.belongsTo(models.Customer, {
        foreignKey: 'customerId',
        as: 'customer',
      });
      if (models.User) {
        CustomerRoleAssignment.belongsTo(models.User, {
          foreignKey: 'createdBy',
          as: 'creator',
          constraints: false,
        });
        CustomerRoleAssignment.belongsTo(models.User, {
          foreignKey: 'updatedBy',
          as: 'updater',
          constraints: false,
        });
      }
    }
  }

  CustomerRoleAssignment.init(
    {
      uuid: {
        type: DataTypes.UUID,
        allowNull: false,
        unique: true,
        defaultValue: DataTypes.UUIDV4,
      },
      customerId: { type: DataTypes.INTEGER, allowNull: false },
      role: {
        type: DataTypes.STRING(32),
        allowNull: false,
        defaultValue: DEFAULT_CUSTOMER_TYPE,
        validate: {
          isIn: {
            args: [CUSTOMER_ROLE_TYPES],
            msg: `role must be one of: ${CUSTOMER_ROLE_TYPES.join(', ')}`,
          },
        },
      },
      isPrimary: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: false,
      },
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
      modelName: 'CustomerRoleAssignment',
      tableName: 'customer_role_assignments',
      paranoid: true,
      indexes: [
        { fields: ['customerId'], name: 'customer_role_assignments_customer_id_idx' },
        { fields: ['role'], name: 'customer_role_assignments_role_idx' },
        { fields: ['deletedAt'], name: 'customer_role_assignments_deleted_at_idx' },
      ],
    }
  );

  CustomerRoleAssignment.ROLES = CUSTOMER_ROLE_TYPES;

  return CustomerRoleAssignment;
};
