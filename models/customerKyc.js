'use strict';

const { Model } = require('sequelize');
const {
  CUSTOMER_KYC_ID_TYPES,
  CUSTOMER_KYC_VERIFICATION_STATUSES,
  DEFAULT_KYC_VERIFICATION_STATUS,
} = require('../constants/customerModule');

module.exports = (sequelize, DataTypes) => {
  class CustomerKyc extends Model {
    static associate(models) {
      CustomerKyc.belongsTo(models.Customer, {
        foreignKey: 'customerId',
        as: 'customer',
      });
      if (models.CustomerDocument) {
        CustomerKyc.belongsTo(models.CustomerDocument, {
          foreignKey: 'documentId',
          as: 'document',
        });
      }
      if (models.User) {
        CustomerKyc.belongsTo(models.User, {
          foreignKey: 'verifiedBy',
          as: 'verifier',
          constraints: false,
        });
        CustomerKyc.belongsTo(models.User, {
          foreignKey: 'createdBy',
          as: 'creator',
          constraints: false,
        });
        CustomerKyc.belongsTo(models.User, {
          foreignKey: 'updatedBy',
          as: 'updater',
          constraints: false,
        });
      }
    }
  }

  CustomerKyc.init(
    {
      uuid: {
        type: DataTypes.UUID,
        allowNull: false,
        unique: true,
        defaultValue: DataTypes.UUIDV4,
      },
      customerId: { type: DataTypes.INTEGER, allowNull: false },
      idType: {
        type: DataTypes.STRING(32),
        allowNull: false,
        validate: {
          isIn: {
            args: [CUSTOMER_KYC_ID_TYPES],
            msg: `idType must be one of: ${CUSTOMER_KYC_ID_TYPES.join(', ')}`,
          },
        },
      },
      idNumber: DataTypes.STRING(128),
      verificationStatus: {
        type: DataTypes.STRING(32),
        allowNull: false,
        defaultValue: DEFAULT_KYC_VERIFICATION_STATUS,
        validate: {
          isIn: {
            args: [CUSTOMER_KYC_VERIFICATION_STATUSES],
            msg: `verificationStatus must be one of: ${CUSTOMER_KYC_VERIFICATION_STATUSES.join(', ')}`,
          },
        },
      },
      verifiedBy: DataTypes.INTEGER,
      verifiedAt: DataTypes.DATE,
      expiresAt: DataTypes.DATE,
      remarks: DataTypes.TEXT,
      documentId: DataTypes.INTEGER,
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
      modelName: 'CustomerKyc',
      tableName: 'customer_kyc',
      paranoid: true,
      indexes: [
        { fields: ['customerId'], name: 'customer_kyc_customer_id_idx' },
        { fields: ['idType'], name: 'customer_kyc_id_type_idx' },
        { fields: ['verificationStatus'], name: 'customer_kyc_verification_status_idx' },
        { fields: ['idNumber'], name: 'customer_kyc_id_number_idx' },
        { fields: ['deletedAt'], name: 'customer_kyc_deleted_at_idx' },
      ],
    }
  );

  CustomerKyc.ID_TYPES = CUSTOMER_KYC_ID_TYPES;
  CustomerKyc.VERIFICATION_STATUSES = CUSTOMER_KYC_VERIFICATION_STATUSES;

  return CustomerKyc;
};
