'use strict';

const { Model } = require('sequelize');
const { PAYMENT_STATUSES } = require('../constants/booking');
const {
  PAYMENT_ENGINE_STATUSES,
  PAYMENT_MODULE_METHODS,
  DEFAULT_PAYMENT_ENGINE_STATUS,
  DEFAULT_CURRENCY,
  DEFAULT_PAYMENT_METHOD,
  DEFAULT_RECEIPT_TYPE,
} = require('../constants/paymentModule');

module.exports = (sequelize, DataTypes) => {
  class Payment extends Model {
    static associate(models) {
      Payment.belongsTo(models.Booking, {
        foreignKey: 'bookingId',
        as: 'booking',
      });
      Payment.belongsTo(models.User, {
        foreignKey: 'customerId',
        as: 'customer',
      });
      Payment.belongsTo(models.User, {
        foreignKey: 'submittedByUserId',
        as: 'submittedBy',
      });
      // Legacy BC alias used by paymentRepository / financialSummaryService
      Payment.belongsTo(models.User, {
        foreignKey: 'approvedByUserId',
        as: 'approvedBy',
      });
      Payment.belongsTo(models.User, {
        foreignKey: 'rejectedByUserId',
        as: 'rejectedBy',
      });
      Payment.belongsTo(models.User, {
        foreignKey: 'verifiedBy',
        as: 'verifier',
      });
      Payment.belongsTo(models.User, {
        foreignKey: 'postedBy',
        as: 'poster',
      });
      Payment.belongsTo(models.User, {
        foreignKey: 'receivedBy',
        as: 'receiver',
      });
      Payment.belongsTo(models.User, {
        foreignKey: 'createdBy',
        as: 'creator',
      });
      Payment.belongsTo(models.User, {
        foreignKey: 'updatedBy',
        as: 'updater',
      });

      if (models.PaymentReceipt) {
        Payment.hasMany(models.PaymentReceipt, {
          foreignKey: 'paymentId',
          as: 'receipts',
        });
      }
      if (models.PaymentTimeline) {
        Payment.hasMany(models.PaymentTimeline, {
          foreignKey: 'paymentId',
          as: 'timelineEvents',
        });
      }
      if (models.PaymentStatusHistory) {
        Payment.hasMany(models.PaymentStatusHistory, {
          foreignKey: 'paymentId',
          as: 'statusHistory',
        });
      }
      if (models.PaymentAdjustment) {
        Payment.hasMany(models.PaymentAdjustment, {
          foreignKey: 'paymentId',
          as: 'adjustments',
        });
      }
      if (models.PaymentAllocation) {
        Payment.hasMany(models.PaymentAllocation, {
          foreignKey: 'paymentId',
          as: 'allocations',
        });
      }
      if (models.BookingInstallment) {
        Payment.hasMany(models.BookingInstallment, {
          foreignKey: 'paymentId',
          as: 'legacyInstallments',
        });
      }
    }
  }

  Payment.init(
    {
      uuid: {
        type: DataTypes.UUID,
        allowNull: false,
        unique: true,
        defaultValue: DataTypes.UUIDV4,
      },
      paymentNumber: {
        type: DataTypes.STRING,
        allowNull: true,
        unique: true,
      },
      bookingId: {
        type: DataTypes.INTEGER,
        allowNull: false,
      },
      customerId: DataTypes.INTEGER,
      amount: {
        type: DataTypes.DECIMAL(15, 2),
        allowNull: false,
      },
      expectedAmount: DataTypes.DECIMAL(15, 2),
      receivedAmount: DataTypes.DECIMAL(15, 2),
      verifiedAmount: DataTypes.DECIMAL(15, 2),
      currency: {
        type: DataTypes.STRING,
        allowNull: false,
        defaultValue: DEFAULT_CURRENCY,
      },
      paymentMethod: {
        type: DataTypes.STRING,
        allowNull: true,
        defaultValue: DEFAULT_PAYMENT_METHOD,
      },
      // Legacy ENUM status (BC)
      status: {
        type: DataTypes.ENUM(...PAYMENT_STATUSES),
        allowNull: false,
        defaultValue: 'INITIATED',
      },
      // Canonical VARCHAR lifecycle (null allowed for legacy rows pending soft-map)
      paymentStatus: {
        type: DataTypes.STRING(32),
        allowNull: true,
        defaultValue: DEFAULT_PAYMENT_ENGINE_STATUS,
      },
      paymentReference: DataTypes.STRING,
      transactionReference: DataTypes.STRING,
      transactionId: DataTypes.STRING,
      referenceNumber: DataTypes.STRING(128),
      proofOfPaymentUrl: DataTypes.STRING,
      receiptNumber: {
        type: DataTypes.STRING,
        allowNull: true,
        unique: true,
      },
      receiptType: {
        type: DataTypes.STRING(32),
        allowNull: true,
        defaultValue: DEFAULT_RECEIPT_TYPE,
      },
      remarks: DataTypes.TEXT,
      adminRemarks: DataTypes.TEXT,
      verificationNotes: DataTypes.TEXT,
      submittedByUserId: DataTypes.INTEGER,
      approvedByUserId: DataTypes.INTEGER,
      // DB also has additive "approvedBy" / "rejectedBy" INTEGER columns (M1 soft-map).
      // Not declared here — would collide with legacy User associations `as: 'approvedBy'|'rejectedBy'`.
      approvedAt: DataTypes.DATE,
      rejectedByUserId: DataTypes.INTEGER,
      rejectedAt: DataTypes.DATE,
      verifiedBy: DataTypes.INTEGER,
      verifiedAt: DataTypes.DATE,
      postedBy: DataTypes.INTEGER,
      postedAt: DataTypes.DATE,
      receivedBy: DataTypes.INTEGER,
      gatewayPayload: {
        type: DataTypes.JSONB,
        defaultValue: {},
      },
      paidAt: DataTypes.DATE,
      version: {
        type: DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 1,
      },
      isDeleted: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: false,
      },
      deletedAt: DataTypes.DATE,
      deletedByUserId: DataTypes.INTEGER,
      createdBy: DataTypes.INTEGER,
      updatedBy: DataTypes.INTEGER,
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
    },
    {
      sequelize,
      modelName: 'Payment',
      tableName: 'Payments',
      paranoid: true,
      deletedAt: 'deletedAt',
      indexes: [
        { fields: ['bookingId'], name: 'payments_booking_id_idx' },
        { fields: ['paymentStatus'], name: 'payments_payment_status_idx' },
        { fields: ['paymentNumber'], name: 'payments_payment_number_idx' },
        { fields: ['referenceNumber'], name: 'payments_reference_number_idx' },
        { fields: ['postedAt'], name: 'payments_posted_at_idx' },
        { fields: ['isDeleted'], name: 'payments_is_deleted_idx' },
      ],
    }
  );

  Payment.STATUSES = PAYMENT_STATUSES;
  Payment.ENGINE_STATUSES = PAYMENT_ENGINE_STATUSES;
  Payment.METHODS = PAYMENT_MODULE_METHODS;

  return Payment;
};
