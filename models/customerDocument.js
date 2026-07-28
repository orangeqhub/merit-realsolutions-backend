'use strict';

const { Model } = require('sequelize');
const {
  CUSTOMER_DOCUMENT_CATEGORIES,
  CUSTOMER_DOCUMENT_APPROVAL_STATUSES,
  CUSTOMER_DOCUMENT_VISIBILITY,
  DEFAULT_DOCUMENT_CATEGORY,
  DEFAULT_DOCUMENT_APPROVAL_STATUS,
  DEFAULT_DOCUMENT_VISIBILITY,
} = require('../constants/customerModule');

module.exports = (sequelize, DataTypes) => {
  class CustomerDocument extends Model {
    static associate(models) {
      CustomerDocument.belongsTo(models.Customer, {
        foreignKey: 'customerId',
        as: 'customer',
      });
      if (models.CustomerKyc) {
        CustomerDocument.hasMany(models.CustomerKyc, {
          foreignKey: 'documentId',
          as: 'kycRecords',
        });
      }
      if (models.User) {
        CustomerDocument.belongsTo(models.User, {
          foreignKey: 'createdBy',
          as: 'creator',
          constraints: false,
        });
        CustomerDocument.belongsTo(models.User, {
          foreignKey: 'updatedBy',
          as: 'updater',
          constraints: false,
        });
      }
    }
  }

  CustomerDocument.init(
    {
      uuid: {
        type: DataTypes.UUID,
        allowNull: false,
        unique: true,
        defaultValue: DataTypes.UUIDV4,
      },
      customerId: { type: DataTypes.INTEGER, allowNull: false },
      documentCategory: {
        type: DataTypes.STRING(32),
        allowNull: false,
        defaultValue: DEFAULT_DOCUMENT_CATEGORY,
        validate: {
          isIn: {
            args: [CUSTOMER_DOCUMENT_CATEGORIES],
            msg: `documentCategory must be one of: ${CUSTOMER_DOCUMENT_CATEGORIES.join(', ')}`,
          },
        },
      },
      documentNumber: DataTypes.STRING(128),
      storageRef: DataTypes.STRING(1024),
      fileName: DataTypes.STRING(255),
      mimeType: DataTypes.STRING(128),
      documentVersion: {
        type: DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 1,
      },
      approvalStatus: {
        type: DataTypes.STRING(32),
        allowNull: false,
        defaultValue: DEFAULT_DOCUMENT_APPROVAL_STATUS,
        validate: {
          isIn: {
            args: [CUSTOMER_DOCUMENT_APPROVAL_STATUSES],
            msg: `approvalStatus must be one of: ${CUSTOMER_DOCUMENT_APPROVAL_STATUSES.join(', ')}`,
          },
        },
      },
      visibility: {
        type: DataTypes.STRING(32),
        allowNull: false,
        defaultValue: DEFAULT_DOCUMENT_VISIBILITY,
        validate: {
          isIn: {
            args: [CUSTOMER_DOCUMENT_VISIBILITY],
            msg: `visibility must be one of: ${CUSTOMER_DOCUMENT_VISIBILITY.join(', ')}`,
          },
        },
      },
      title: DataTypes.STRING(255),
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
      modelName: 'CustomerDocument',
      tableName: 'customer_documents',
      paranoid: true,
      indexes: [
        { fields: ['customerId'], name: 'customer_documents_customer_id_idx' },
        { fields: ['documentCategory'], name: 'customer_documents_category_idx' },
        { fields: ['approvalStatus'], name: 'customer_documents_approval_status_idx' },
        { fields: ['documentNumber'], name: 'customer_documents_document_number_idx' },
        { fields: ['deletedAt'], name: 'customer_documents_deleted_at_idx' },
      ],
    }
  );

  CustomerDocument.CATEGORIES = CUSTOMER_DOCUMENT_CATEGORIES;
  CustomerDocument.APPROVAL_STATUSES = CUSTOMER_DOCUMENT_APPROVAL_STATUSES;
  CustomerDocument.VISIBILITY = CUSTOMER_DOCUMENT_VISIBILITY;

  return CustomerDocument;
};
