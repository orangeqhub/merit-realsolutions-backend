'use strict';

const { Model } = require('sequelize');

module.exports = (sequelize, DataTypes) => {
  class CustomerMergeHistory extends Model {
    static associate(models) {
      CustomerMergeHistory.belongsTo(models.Customer, {
        foreignKey: 'primaryCustomerId',
        as: 'primaryCustomer',
      });
      CustomerMergeHistory.belongsTo(models.Customer, {
        foreignKey: 'mergedCustomerId',
        as: 'mergedCustomer',
      });
      if (models.User) {
        CustomerMergeHistory.belongsTo(models.User, {
          foreignKey: 'mergedBy',
          as: 'merger',
          constraints: false,
        });
        CustomerMergeHistory.belongsTo(models.User, {
          foreignKey: 'createdBy',
          as: 'creator',
          constraints: false,
        });
        CustomerMergeHistory.belongsTo(models.User, {
          foreignKey: 'updatedBy',
          as: 'updater',
          constraints: false,
        });
      }
    }
  }

  CustomerMergeHistory.init(
    {
      uuid: {
        type: DataTypes.UUID,
        allowNull: false,
        unique: true,
        defaultValue: DataTypes.UUIDV4,
      },
      primaryCustomerId: { type: DataTypes.INTEGER, allowNull: false },
      mergedCustomerId: { type: DataTypes.INTEGER, allowNull: false },
      mergedBy: DataTypes.INTEGER,
      mergedAt: {
        type: DataTypes.DATE,
        allowNull: false,
        defaultValue: DataTypes.NOW,
      },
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
      modelName: 'CustomerMergeHistory',
      tableName: 'customer_merge_history',
      paranoid: true,
      indexes: [
        { fields: ['primaryCustomerId'], name: 'customer_merge_history_primary_customer_id_idx' },
        { fields: ['mergedCustomerId'], name: 'customer_merge_history_merged_customer_id_idx' },
        { fields: ['mergedAt'], name: 'customer_merge_history_merged_at_idx' },
        { fields: ['deletedAt'], name: 'customer_merge_history_deleted_at_idx' },
      ],
    }
  );

  return CustomerMergeHistory;
};
