'use strict';

const { Model } = require('sequelize');

module.exports = (sequelize, DataTypes) => {
  class CustomerTag extends Model {
    static associate(models) {
      CustomerTag.belongsTo(models.Customer, {
        foreignKey: 'customerId',
        as: 'customer',
      });
      if (models.User) {
        CustomerTag.belongsTo(models.User, {
          foreignKey: 'createdBy',
          as: 'creator',
          constraints: false,
        });
        CustomerTag.belongsTo(models.User, {
          foreignKey: 'updatedBy',
          as: 'updater',
          constraints: false,
        });
      }
    }
  }

  CustomerTag.init(
    {
      uuid: {
        type: DataTypes.UUID,
        allowNull: false,
        unique: true,
        defaultValue: DataTypes.UUIDV4,
      },
      customerId: { type: DataTypes.INTEGER, allowNull: false },
      tagName: {
        type: DataTypes.STRING(128),
        allowNull: false,
      },
      color: DataTypes.STRING(32),
      description: DataTypes.TEXT,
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
      modelName: 'CustomerTag',
      tableName: 'customer_tags',
      paranoid: true,
      indexes: [
        { fields: ['customerId'], name: 'customer_tags_customer_id_idx' },
        { fields: ['tagName'], name: 'customer_tags_tag_name_idx' },
        { fields: ['deletedAt'], name: 'customer_tags_deleted_at_idx' },
      ],
    }
  );

  return CustomerTag;
};
