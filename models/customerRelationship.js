'use strict';

const { Model } = require('sequelize');
const {
  CUSTOMER_RELATIONSHIP_TYPES,
} = require('../constants/customerModule');

module.exports = (sequelize, DataTypes) => {
  class CustomerRelationship extends Model {
    static associate(models) {
      CustomerRelationship.belongsTo(models.Customer, {
        foreignKey: 'customerId',
        as: 'customer',
      });
      CustomerRelationship.belongsTo(models.Customer, {
        foreignKey: 'relatedCustomerId',
        as: 'relatedCustomer',
      });
      if (models.User) {
        CustomerRelationship.belongsTo(models.User, {
          foreignKey: 'createdBy',
          as: 'creator',
          constraints: false,
        });
        CustomerRelationship.belongsTo(models.User, {
          foreignKey: 'updatedBy',
          as: 'updater',
          constraints: false,
        });
      }
    }
  }

  CustomerRelationship.init(
    {
      uuid: {
        type: DataTypes.UUID,
        allowNull: false,
        unique: true,
        defaultValue: DataTypes.UUIDV4,
      },
      customerId: { type: DataTypes.INTEGER, allowNull: false },
      relatedCustomerId: DataTypes.INTEGER,
      relationshipType: {
        type: DataTypes.STRING(32),
        allowNull: false,
        validate: {
          isIn: {
            args: [CUSTOMER_RELATIONSHIP_TYPES],
            msg: `relationshipType must be one of: ${CUSTOMER_RELATIONSHIP_TYPES.join(', ')}`,
          },
        },
      },
      relatedDisplayName: DataTypes.STRING(255),
      relatedPhone: DataTypes.STRING(32),
      relatedEmail: DataTypes.STRING(255),
      sharePercent: DataTypes.DECIMAL(5, 2),
      isPrimary: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: false,
      },
      effectiveFrom: DataTypes.DATEONLY,
      effectiveTo: DataTypes.DATEONLY,
      remarks: DataTypes.TEXT,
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
      modelName: 'CustomerRelationship',
      tableName: 'customer_relationships',
      paranoid: true,
      indexes: [
        { fields: ['customerId'], name: 'customer_relationships_customer_id_idx' },
        { fields: ['relatedCustomerId'], name: 'customer_relationships_related_customer_id_idx' },
        { fields: ['relationshipType'], name: 'customer_relationships_type_idx' },
        { fields: ['deletedAt'], name: 'customer_relationships_deleted_at_idx' },
      ],
    }
  );

  CustomerRelationship.TYPES = CUSTOMER_RELATIONSHIP_TYPES;

  return CustomerRelationship;
};
