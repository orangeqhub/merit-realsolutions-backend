'use strict';

const { Model } = require('sequelize');

module.exports = (sequelize, DataTypes) => {
  class CustomerPreference extends Model {
    static associate(models) {
      CustomerPreference.belongsTo(models.Customer, {
        foreignKey: 'customerId',
        as: 'customer',
      });
      if (models.User) {
        CustomerPreference.belongsTo(models.User, {
          foreignKey: 'createdBy',
          as: 'creator',
          constraints: false,
        });
        CustomerPreference.belongsTo(models.User, {
          foreignKey: 'updatedBy',
          as: 'updater',
          constraints: false,
        });
      }
    }
  }

  CustomerPreference.init(
    {
      uuid: {
        type: DataTypes.UUID,
        allowNull: false,
        unique: true,
        defaultValue: DataTypes.UUIDV4,
      },
      customerId: { type: DataTypes.INTEGER, allowNull: false },
      preferredLanguage: DataTypes.STRING(32),
      preferredLocations: {
        type: DataTypes.JSONB,
        allowNull: false,
        defaultValue: [],
      },
      budgetMin: DataTypes.DECIMAL(15, 2),
      budgetMax: DataTypes.DECIMAL(15, 2),
      preferredPropertyType: DataTypes.STRING(64),
      preferredPlotSizeMin: DataTypes.DECIMAL(12, 2),
      preferredPlotSizeMax: DataTypes.DECIMAL(12, 2),
      interestedVentureRefs: {
        type: DataTypes.JSONB,
        allowNull: false,
        defaultValue: [],
      },
      interestedLayoutRefs: {
        type: DataTypes.JSONB,
        allowNull: false,
        defaultValue: [],
      },
      notificationPreferences: {
        type: DataTypes.JSONB,
        allowNull: false,
        defaultValue: {},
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
      modelName: 'CustomerPreference',
      tableName: 'customer_preferences',
      paranoid: true,
      indexes: [
        { fields: ['customerId'], name: 'customer_preferences_customer_id_idx' },
        { fields: ['deletedAt'], name: 'customer_preferences_deleted_at_idx' },
      ],
    }
  );

  return CustomerPreference;
};
