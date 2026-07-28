'use strict';

const { Model } = require('sequelize');
const {
  CUSTOMER_COMMUNICATION_METHODS,
  DEFAULT_COMMUNICATION_METHOD,
} = require('../constants/customerModule');

module.exports = (sequelize, DataTypes) => {
  class CustomerCommunicationPreference extends Model {
    static associate(models) {
      CustomerCommunicationPreference.belongsTo(models.Customer, {
        foreignKey: 'customerId',
        as: 'customer',
      });
      if (models.User) {
        CustomerCommunicationPreference.belongsTo(models.User, {
          foreignKey: 'createdBy',
          as: 'creator',
          constraints: false,
        });
        CustomerCommunicationPreference.belongsTo(models.User, {
          foreignKey: 'updatedBy',
          as: 'updater',
          constraints: false,
        });
      }
    }
  }

  CustomerCommunicationPreference.init(
    {
      uuid: {
        type: DataTypes.UUID,
        allowNull: false,
        unique: true,
        defaultValue: DataTypes.UUIDV4,
      },
      customerId: { type: DataTypes.INTEGER, allowNull: false },
      preferredCommunicationMethod: {
        type: DataTypes.STRING(32),
        allowNull: true,
        validate: {
          isInOrNull(value) {
            if (value == null || value === '') return;
            if (!CUSTOMER_COMMUNICATION_METHODS.includes(value)) {
              throw new Error(
                `preferredCommunicationMethod must be one of: ${CUSTOMER_COMMUNICATION_METHODS.join(', ')}`
              );
            }
          },
        },
      },
      preferredLanguage: DataTypes.STRING(32),
      doNotContact: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: false,
      },
      lastCallAt: DataTypes.DATE,
      lastSmsAt: DataTypes.DATE,
      lastEmailAt: DataTypes.DATE,
      lastWhatsAppAt: DataTypes.DATE,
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
      modelName: 'CustomerCommunicationPreference',
      tableName: 'customer_communication_preferences',
      paranoid: true,
      indexes: [
        { fields: ['customerId'], name: 'customer_communication_preferences_customer_id_idx' },
        { fields: ['doNotContact'], name: 'customer_communication_preferences_dnc_idx' },
        { fields: ['deletedAt'], name: 'customer_communication_preferences_deleted_at_idx' },
      ],
    }
  );

  CustomerCommunicationPreference.METHODS = CUSTOMER_COMMUNICATION_METHODS;
  CustomerCommunicationPreference.DEFAULT_METHOD = DEFAULT_COMMUNICATION_METHOD;

  return CustomerCommunicationPreference;
};
