'use strict';

const { Model } = require('sequelize');
const {
  CUSTOMER_ADDRESS_TYPES,
  DEFAULT_ADDRESS_TYPE,
  DEFAULT_COUNTRY,
} = require('../constants/customerModule');

module.exports = (sequelize, DataTypes) => {
  class CustomerAddress extends Model {
    static associate(models) {
      CustomerAddress.belongsTo(models.Customer, {
        foreignKey: 'customerId',
        as: 'customer',
      });
      if (models.User) {
        CustomerAddress.belongsTo(models.User, {
          foreignKey: 'createdBy',
          as: 'creator',
          constraints: false,
        });
        CustomerAddress.belongsTo(models.User, {
          foreignKey: 'updatedBy',
          as: 'updater',
          constraints: false,
        });
      }
    }
  }

  CustomerAddress.init(
    {
      uuid: {
        type: DataTypes.UUID,
        allowNull: false,
        unique: true,
        defaultValue: DataTypes.UUIDV4,
      },
      customerId: { type: DataTypes.INTEGER, allowNull: false },
      addressType: {
        type: DataTypes.STRING(32),
        allowNull: false,
        defaultValue: DEFAULT_ADDRESS_TYPE,
        validate: {
          isIn: {
            args: [CUSTOMER_ADDRESS_TYPES],
            msg: `addressType must be one of: ${CUSTOMER_ADDRESS_TYPES.join(', ')}`,
          },
        },
      },
      addressLine1: DataTypes.STRING(255),
      addressLine2: DataTypes.STRING(255),
      addressLine3: DataTypes.STRING(255),
      city: DataTypes.STRING(128),
      district: DataTypes.STRING(128),
      state: DataTypes.STRING(128),
      country: {
        type: DataTypes.STRING(128),
        allowNull: false,
        defaultValue: DEFAULT_COUNTRY,
      },
      postalCode: DataTypes.STRING(32),
      latitude: DataTypes.DECIMAL(10, 7),
      longitude: DataTypes.DECIMAL(10, 7),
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
      modelName: 'CustomerAddress',
      tableName: 'customer_addresses',
      paranoid: true,
      indexes: [
        { fields: ['customerId'], name: 'customer_addresses_customer_id_idx' },
        { fields: ['addressType'], name: 'customer_addresses_type_idx' },
        { fields: ['city'], name: 'customer_addresses_city_idx' },
        { fields: ['state'], name: 'customer_addresses_state_idx' },
        { fields: ['postalCode'], name: 'customer_addresses_postal_code_idx' },
        { fields: ['deletedAt'], name: 'customer_addresses_deleted_at_idx' },
      ],
    }
  );

  CustomerAddress.TYPES = CUSTOMER_ADDRESS_TYPES;

  return CustomerAddress;
};
