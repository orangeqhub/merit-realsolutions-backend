'use strict';

const { Model } = require('sequelize');
const {
  BOOKING_DOCUMENT_TYPES,
  DEFAULT_DOCUMENT_TYPE,
} = require('../constants/bookingModule');

module.exports = (sequelize, DataTypes) => {
  class BookingDocument extends Model {
    static associate(models) {
      BookingDocument.belongsTo(models.Booking, {
        foreignKey: 'bookingId',
        as: 'booking',
      });
      if (models.Payment) {
        BookingDocument.belongsTo(models.Payment, {
          foreignKey: 'sourcePaymentId',
          as: 'sourcePayment',
        });
      }
      BookingDocument.belongsTo(models.User, {
        foreignKey: 'uploadedBy',
        as: 'uploader',
      });
      BookingDocument.belongsTo(models.User, {
        foreignKey: 'approvedBy',
        as: 'approver',
      });
      BookingDocument.belongsTo(models.User, {
        foreignKey: 'createdBy',
        as: 'creator',
      });
      BookingDocument.belongsTo(models.User, {
        foreignKey: 'updatedBy',
        as: 'updater',
      });
    }
  }

  BookingDocument.init(
    {
      uuid: {
        type: DataTypes.UUID,
        allowNull: false,
        unique: true,
        defaultValue: DataTypes.UUIDV4,
      },
      bookingId: { type: DataTypes.INTEGER, allowNull: false },
      documentType: {
        type: DataTypes.STRING(64),
        allowNull: false,
        defaultValue: DEFAULT_DOCUMENT_TYPE,
        validate: {
          isIn: {
            args: [BOOKING_DOCUMENT_TYPES],
            msg: `documentType must be one of: ${BOOKING_DOCUMENT_TYPES.join(', ')}`,
          },
        },
      },
      title: { type: DataTypes.STRING(255), allowNull: false },
      fileUrl: { type: DataTypes.STRING(1024), allowNull: false },
      mimeType: DataTypes.STRING(128),
      fileSizeBytes: DataTypes.INTEGER,
      version: {
        type: DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 1,
      },
      isPrimary: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: false,
      },
      visibleToCustomer: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: false,
      },
      sourcePaymentId: DataTypes.INTEGER,
      uploadedBy: DataTypes.INTEGER,
      approvedBy: DataTypes.INTEGER,
      approvedAt: DataTypes.DATE,
      createdBy: DataTypes.INTEGER,
      updatedBy: DataTypes.INTEGER,
      metadata: {
        type: DataTypes.JSONB,
        allowNull: false,
        defaultValue: {},
      },
      deletedAt: DataTypes.DATE,
    },
    {
      sequelize,
      modelName: 'BookingDocument',
      tableName: 'booking_documents',
      paranoid: true,
      indexes: [
        { fields: ['bookingId'], name: 'booking_documents_booking_id_idx' },
        { fields: ['documentType'], name: 'booking_documents_type_idx' },
        { fields: ['bookingId', 'isPrimary'], name: 'booking_documents_primary_idx' },
      ],
    }
  );

  BookingDocument.TYPES = BOOKING_DOCUMENT_TYPES;

  return BookingDocument;
};
