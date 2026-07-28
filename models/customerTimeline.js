'use strict';

const { Model } = require('sequelize');

module.exports = (sequelize, DataTypes) => {
  class CustomerTimeline extends Model {
    static associate(models) {
      CustomerTimeline.belongsTo(models.Customer, {
        foreignKey: 'customerId',
        as: 'customer',
      });
      if (models.User) {
        CustomerTimeline.belongsTo(models.User, {
          foreignKey: 'actorUserId',
          as: 'actor',
          constraints: false,
        });
        CustomerTimeline.belongsTo(models.User, {
          foreignKey: 'createdBy',
          as: 'creator',
          constraints: false,
        });
        CustomerTimeline.belongsTo(models.User, {
          foreignKey: 'updatedBy',
          as: 'updater',
          constraints: false,
        });
      }
    }
  }

  CustomerTimeline.init(
    {
      uuid: {
        type: DataTypes.UUID,
        allowNull: false,
        unique: true,
        defaultValue: DataTypes.UUIDV4,
      },
      customerId: { type: DataTypes.INTEGER, allowNull: false },
      eventType: {
        type: DataTypes.STRING(64),
        allowNull: false,
      },
      actorUserId: DataTypes.INTEGER,
      remarks: DataTypes.TEXT,
      title: DataTypes.STRING(255),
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
      modelName: 'CustomerTimeline',
      tableName: 'customer_timeline',
      paranoid: true,
      indexes: [
        { fields: ['customerId'], name: 'customer_timeline_customer_id_idx' },
        { fields: ['eventType'], name: 'customer_timeline_event_type_idx' },
        { fields: ['createdAt'], name: 'customer_timeline_created_at_idx' },
        { fields: ['deletedAt'], name: 'customer_timeline_deleted_at_idx' },
      ],
    }
  );

  return CustomerTimeline;
};
