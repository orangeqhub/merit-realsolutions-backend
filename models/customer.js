'use strict';

const { Model } = require('sequelize');
const {
  CUSTOMER_TYPES,
  CUSTOMER_ENTITY_TYPES,
  CUSTOMER_LIFECYCLE_STATUSES,
  CUSTOMER_PRIORITY_LEVELS,
  DEFAULT_CUSTOMER_TYPE,
  DEFAULT_CUSTOMER_ENTITY_TYPE,
  DEFAULT_CUSTOMER_LIFECYCLE_STATUS,
  DEFAULT_CUSTOMER_PRIORITY,
} = require('../constants/customerModule');

module.exports = (sequelize, DataTypes) => {
  class Customer extends Model {
    static associate(models) {
      if (models.CustomerAddress) {
        Customer.hasMany(models.CustomerAddress, {
          foreignKey: 'customerId',
          as: 'addresses',
        });
      }
      if (models.CustomerDocument) {
        Customer.hasMany(models.CustomerDocument, {
          foreignKey: 'customerId',
          as: 'documents',
        });
      }
      if (models.CustomerKyc) {
        Customer.hasMany(models.CustomerKyc, {
          foreignKey: 'customerId',
          as: 'kycRecords',
        });
      }
      if (models.CustomerRelationship) {
        Customer.hasMany(models.CustomerRelationship, {
          foreignKey: 'customerId',
          as: 'relationships',
        });
        Customer.hasMany(models.CustomerRelationship, {
          foreignKey: 'relatedCustomerId',
          as: 'relatedFrom',
        });
      }
      if (models.CustomerNote) {
        Customer.hasMany(models.CustomerNote, {
          foreignKey: 'customerId',
          as: 'notes',
        });
      }
      if (models.CustomerTimeline) {
        Customer.hasMany(models.CustomerTimeline, {
          foreignKey: 'customerId',
          as: 'timelineEvents',
        });
      }
      if (models.CustomerStatusHistory) {
        Customer.hasMany(models.CustomerStatusHistory, {
          foreignKey: 'customerId',
          as: 'statusHistory',
        });
      }
      if (models.CustomerTag) {
        Customer.hasMany(models.CustomerTag, {
          foreignKey: 'customerId',
          as: 'tags',
        });
      }
      if (models.CustomerRoleAssignment) {
        Customer.hasMany(models.CustomerRoleAssignment, {
          foreignKey: 'customerId',
          as: 'roleAssignments',
        });
      }
      if (models.CustomerPreference) {
        Customer.hasOne(models.CustomerPreference, {
          foreignKey: 'customerId',
          as: 'preferences',
        });
      }
      if (models.CustomerCommunicationPreference) {
        Customer.hasOne(models.CustomerCommunicationPreference, {
          foreignKey: 'customerId',
          as: 'communicationPreferences',
        });
      }
      if (models.CustomerMergeHistory) {
        Customer.hasMany(models.CustomerMergeHistory, {
          foreignKey: 'primaryCustomerId',
          as: 'mergeHistory',
        });
        Customer.hasMany(models.CustomerMergeHistory, {
          foreignKey: 'mergedCustomerId',
          as: 'mergedAsHistory',
        });
      }
      if (models.User) {
        Customer.belongsTo(models.User, {
          foreignKey: 'userId',
          as: 'user',
          constraints: false,
        });
        Customer.belongsTo(models.User, {
          foreignKey: 'approvedBy',
          as: 'approver',
          constraints: false,
        });
        Customer.belongsTo(models.User, {
          foreignKey: 'createdBy',
          as: 'creator',
          constraints: false,
        });
        Customer.belongsTo(models.User, {
          foreignKey: 'updatedBy',
          as: 'updater',
          constraints: false,
        });
      }
    }
  }

  Customer.init(
    {
      uuid: {
        type: DataTypes.UUID,
        allowNull: false,
        unique: true,
        defaultValue: DataTypes.UUIDV4,
      },
      customerRef: {
        type: DataTypes.STRING(64),
        allowNull: false,
        unique: true,
      },
      customerNumber: {
        type: DataTypes.STRING(64),
        allowNull: false,
        unique: true,
      },
      customerType: {
        type: DataTypes.STRING(32),
        allowNull: false,
        defaultValue: DEFAULT_CUSTOMER_TYPE,
        validate: {
          isIn: {
            args: [CUSTOMER_TYPES],
            msg: `customerType must be one of: ${CUSTOMER_TYPES.join(', ')}`,
          },
        },
      },
      entityType: {
        type: DataTypes.STRING(32),
        allowNull: false,
        defaultValue: DEFAULT_CUSTOMER_ENTITY_TYPE,
        validate: {
          isIn: {
            args: [CUSTOMER_ENTITY_TYPES],
            msg: `entityType must be one of: ${CUSTOMER_ENTITY_TYPES.join(', ')}`,
          },
        },
      },
      lifecycleStatus: {
        type: DataTypes.STRING(32),
        allowNull: false,
        defaultValue: DEFAULT_CUSTOMER_LIFECYCLE_STATUS,
        validate: {
          isIn: {
            args: [CUSTOMER_LIFECYCLE_STATUSES],
            msg: `lifecycleStatus must be one of: ${CUSTOMER_LIFECYCLE_STATUSES.join(', ')}`,
          },
        },
      },
      firstName: DataTypes.STRING(128),
      middleName: DataTypes.STRING(128),
      lastName: DataTypes.STRING(128),
      displayName: {
        type: DataTypes.STRING(255),
        allowNull: false,
      },
      organizationName: DataTypes.STRING(255),
      primaryPhone: DataTypes.STRING(32),
      secondaryPhone: DataTypes.STRING(32),
      primaryEmail: DataTypes.STRING(255),
      secondaryEmail: DataTypes.STRING(255),
      dateOfBirth: DataTypes.DATEONLY,
      gender: DataTypes.STRING(32),
      nationality: DataTypes.STRING(64),
      profilePhoto: DataTypes.STRING(512),
      leadSource: DataTypes.STRING(128),
      priority: {
        type: DataTypes.STRING(32),
        allowNull: false,
        defaultValue: DEFAULT_CUSTOMER_PRIORITY,
        validate: {
          isIn: {
            args: [CUSTOMER_PRIORITY_LEVELS],
            msg: `priority must be one of: ${CUSTOMER_PRIORITY_LEVELS.join(', ')}`,
          },
        },
      },
      userId: DataTypes.INTEGER,
      approvedBy: DataTypes.INTEGER,
      approvedAt: DataTypes.DATE,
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
      modelName: 'Customer',
      tableName: 'customers',
      paranoid: true,
      indexes: [
        { fields: ['customerRef'], name: 'customers_customer_ref_idx' },
        { fields: ['customerNumber'], name: 'customers_customer_number_idx' },
        { fields: ['displayName'], name: 'customers_display_name_idx' },
        { fields: ['organizationName'], name: 'customers_organization_name_idx' },
        { fields: ['primaryPhone'], name: 'customers_primary_phone_idx' },
        { fields: ['primaryEmail'], name: 'customers_primary_email_idx' },
        { fields: ['lifecycleStatus'], name: 'customers_lifecycle_status_idx' },
        { fields: ['customerType'], name: 'customers_customer_type_idx' },
        { fields: ['entityType'], name: 'customers_entity_type_idx' },
        { fields: ['userId'], name: 'customers_user_id_idx' },
        { fields: ['createdAt'], name: 'customers_created_at_idx' },
        { fields: ['deletedAt'], name: 'customers_deleted_at_idx' },
        { fields: ['priority'], name: 'customers_priority_idx' },
      ],
    }
  );

  Customer.TYPES = CUSTOMER_TYPES;
  Customer.ENTITY_TYPES = CUSTOMER_ENTITY_TYPES;
  Customer.LIFECYCLE_STATUSES = CUSTOMER_LIFECYCLE_STATUSES;
  Customer.PRIORITY_LEVELS = CUSTOMER_PRIORITY_LEVELS;

  return Customer;
};
