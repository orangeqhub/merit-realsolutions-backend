'use strict';

const { Model } = require('sequelize');
const {
  CUSTOMER_NOTE_VISIBILITY,
  CUSTOMER_NOTE_TYPES,
  DEFAULT_NOTE_VISIBILITY,
  DEFAULT_NOTE_TYPE,
} = require('../constants/customerModule');

module.exports = (sequelize, DataTypes) => {
  class CustomerNote extends Model {
    static associate(models) {
      CustomerNote.belongsTo(models.Customer, {
        foreignKey: 'customerId',
        as: 'customer',
      });
      if (models.User) {
        CustomerNote.belongsTo(models.User, {
          foreignKey: 'createdBy',
          as: 'creator',
          constraints: false,
        });
        CustomerNote.belongsTo(models.User, {
          foreignKey: 'updatedBy',
          as: 'updater',
          constraints: false,
        });
      }
    }
  }

  CustomerNote.init(
    {
      uuid: {
        type: DataTypes.UUID,
        allowNull: false,
        unique: true,
        defaultValue: DataTypes.UUIDV4,
      },
      customerId: { type: DataTypes.INTEGER, allowNull: false },
      title: DataTypes.STRING(255),
      body: { type: DataTypes.TEXT, allowNull: false },
      visibility: {
        type: DataTypes.STRING(32),
        allowNull: false,
        defaultValue: DEFAULT_NOTE_VISIBILITY,
        validate: {
          isIn: {
            args: [CUSTOMER_NOTE_VISIBILITY],
            msg: `visibility must be one of: ${CUSTOMER_NOTE_VISIBILITY.join(', ')}`,
          },
        },
      },
      noteType: {
        type: DataTypes.STRING(32),
        allowNull: false,
        defaultValue: DEFAULT_NOTE_TYPE,
        validate: {
          isIn: {
            args: [CUSTOMER_NOTE_TYPES],
            msg: `noteType must be one of: ${CUSTOMER_NOTE_TYPES.join(', ')}`,
          },
        },
      },
      isPinned: {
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
      modelName: 'CustomerNote',
      tableName: 'customer_notes',
      paranoid: true,
      indexes: [
        { fields: ['customerId'], name: 'customer_notes_customer_id_idx' },
        { fields: ['visibility'], name: 'customer_notes_visibility_idx' },
        { fields: ['createdAt'], name: 'customer_notes_created_at_idx' },
        { fields: ['deletedAt'], name: 'customer_notes_deleted_at_idx' },
      ],
    }
  );

  CustomerNote.VISIBILITY = CUSTOMER_NOTE_VISIBILITY;
  CustomerNote.TYPES = CUSTOMER_NOTE_TYPES;

  return CustomerNote;
};
