'use strict';
const { Model } = require('sequelize');
const { BOOKING_STATUSES, BOOKING_ENTITY_TYPES } = require('../constants/booking');
const {
  BOOKING_MODULE_STATUSES,
  DEFAULT_BOOKING_MODULE_STATUS,
  DEFAULT_BOOKING_SOURCE,
} = require('../constants/bookingModule');

module.exports = (sequelize, DataTypes) => {
  class Booking extends Model {
    static associate(models) {
      Booking.belongsTo(models.User, {
        foreignKey: 'assigneeUserId',
        as: 'assignee',
      });
      Booking.belongsTo(models.User, {
        foreignKey: 'customerUserId',
        as: 'customer',
      });
      Booking.hasMany(models.Payment, {
        foreignKey: 'bookingId',
        as: 'payments',
      });
      Booking.hasMany(models.BookingInstallment, {
        foreignKey: 'bookingId',
        as: 'installments',
      });
      Booking.hasOne(models.PlotRegistration, {
        foreignKey: 'bookingId',
        as: 'registration',
      });

      if (models.InstallmentSchedule) {
        Booking.hasOne(models.InstallmentSchedule, {
          foreignKey: 'bookingId',
          as: 'installmentSchedule',
        });
      }

      // Booking Module V1 associations
      if (models.BookingParty) {
        Booking.hasMany(models.BookingParty, {
          foreignKey: 'bookingId',
          as: 'parties',
        });
      }
      if (models.BookingTimeline) {
        Booking.hasMany(models.BookingTimeline, {
          foreignKey: 'bookingId',
          as: 'timelineEvents',
        });
      }
      if (models.BookingStatusHistory) {
        Booking.hasMany(models.BookingStatusHistory, {
          foreignKey: 'bookingId',
          as: 'statusHistory',
        });
      }
      if (models.BookingDocument) {
        Booking.hasMany(models.BookingDocument, {
          foreignKey: 'bookingId',
          as: 'documents',
        });
      }
      if (models.BookingNote) {
        Booking.hasMany(models.BookingNote, {
          foreignKey: 'bookingId',
          as: 'notes',
        });
      }
      if (models.BookingPaymentProjection) {
        Booking.hasOne(models.BookingPaymentProjection, {
          foreignKey: 'bookingId',
          as: 'paymentProjection',
        });
      }
      if (models.PlotReservation) {
        Booking.belongsTo(models.PlotReservation, {
          foreignKey: 'reservationId',
          as: 'reservation',
        });
      }
      if (models.PlotInventoryPlot) {
        Booking.belongsTo(models.PlotInventoryPlot, {
          foreignKey: 'plotId',
          as: 'plot',
        });
      }
      if (models.User) {
        Booking.belongsTo(models.User, {
          foreignKey: 'createdBy',
          as: 'creator',
        });
        Booking.belongsTo(models.User, {
          foreignKey: 'updatedBy',
          as: 'updater',
        });
        Booking.belongsTo(models.User, {
          foreignKey: 'transferredBy',
          as: 'transferrer',
        });
      }
    }
  }

  Booking.init({
    uuid: {
      type: DataTypes.UUID,
      allowNull: false,
      unique: true,
      defaultValue: DataTypes.UUIDV4,
    },
    bookingNumber: {
      type: DataTypes.STRING,
      allowNull: false,
      unique: true,
    },
    bookingReference: {
      type: DataTypes.STRING,
      allowNull: false,
      unique: true,
    },
    entityType: {
      type: DataTypes.STRING,
      allowNull: false,
      defaultValue: 'PROPERTY',
      validate: {
        isIn: {
          args: [BOOKING_ENTITY_TYPES],
          msg: `entityType must be one of: ${BOOKING_ENTITY_TYPES.join(', ')}`,
        },
      },
    },
    entityId: {
      type: DataTypes.INTEGER,
      allowNull: false,
    },
    customerName: {
      type: DataTypes.STRING,
      allowNull: false,
    },
    mobile: {
      type: DataTypes.STRING,
      allowNull: false,
    },
    email: DataTypes.STRING,
    visitDate: DataTypes.DATEONLY,
    comments: DataTypes.TEXT,
    amount: {
      type: DataTypes.DECIMAL(15, 2),
      allowNull: false,
      defaultValue: 0,
    },
    gstAmount: {
      type: DataTypes.DECIMAL(15, 2),
      allowNull: false,
      defaultValue: 0,
    },
    otherCharges: {
      type: DataTypes.DECIMAL(15, 2),
      allowNull: false,
      defaultValue: 0,
    },
    discountAmount: {
      type: DataTypes.DECIMAL(15, 2),
      allowNull: false,
      defaultValue: 0,
    },
    lateFeeAmount: {
      type: DataTypes.DECIMAL(15, 2),
      allowNull: false,
      defaultValue: 0,
    },
    registrationCharges: {
      type: DataTypes.DECIMAL(15, 2),
      allowNull: false,
      defaultValue: 0,
    },
    stampDuty: {
      type: DataTypes.DECIMAL(15, 2),
      allowNull: false,
      defaultValue: 0,
    },
    totalAmount: {
      type: DataTypes.DECIMAL(15, 2),
      allowNull: false,
      defaultValue: 0,
    },
    propertyPrice: {
      type: DataTypes.DECIMAL(15, 2),
      allowNull: false,
      defaultValue: 0,
    },
    totalPaid: {
      type: DataTypes.DECIMAL(15, 2),
      allowNull: false,
      defaultValue: 0,
    },
    remainingBalance: {
      type: DataTypes.DECIMAL(15, 2),
      allowNull: false,
      defaultValue: 0,
    },
    // Legacy PG ENUM — unchanged for BC
    status: {
      type: DataTypes.ENUM(...BOOKING_STATUSES),
      allowNull: false,
      defaultValue: 'PAYMENT_PENDING',
    },
    assigneeUserId: DataTypes.INTEGER,
    customerUserId: DataTypes.INTEGER,
    expiresAt: DataTypes.DATE,
    reservationExpiresAt: DataTypes.DATE,
    paidAt: DataTypes.DATE,

    // Booking Module V1 additive columns
    bookingStatus: {
      type: DataTypes.STRING(32),
      allowNull: true,
      defaultValue: DEFAULT_BOOKING_MODULE_STATUS,
      validate: {
        isInOrEmpty(value) {
          if (value == null || value === '') return;
          if (!BOOKING_MODULE_STATUSES.includes(String(value).toUpperCase())
            && !BOOKING_MODULE_STATUSES.includes(value)) {
            throw new Error(
              `bookingStatus must be one of: ${BOOKING_MODULE_STATUSES.join(', ')}`
            );
          }
        },
      },
    },
    reservationId: DataTypes.INTEGER,
    plotId: DataTypes.INTEGER,
    plotRef: DataTypes.STRING(128),
    plotNumber: DataTypes.STRING(64),
    layoutRef: DataTypes.STRING(128),
    layoutName: DataTypes.STRING(255),
    ventureRef: DataTypes.STRING(128),
    ventureName: DataTypes.STRING(255),
    source: {
      type: DataTypes.STRING(32),
      allowNull: true,
      defaultValue: DEFAULT_BOOKING_SOURCE,
    },
    bookedAt: DataTypes.DATE,
    graceEndsAt: DataTypes.DATE,
    cancelledAt: DataTypes.DATE,
    completedAt: DataTypes.DATE,
    transferredAt: DataTypes.DATE,
    transferredBy: DataTypes.INTEGER,
    registrationId: DataTypes.INTEGER,
    registrationRef: DataTypes.STRING(128),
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
  }, {
    sequelize,
    modelName: 'Booking',
    tableName: 'Bookings',
    // Soft-delete remains application-flagged (isDeleted); no paranoid to preserve legacy queries.
  });

  Booking.STATUSES = BOOKING_STATUSES;
  Booking.ENTITY_TYPES = BOOKING_ENTITY_TYPES;
  Booking.MODULE_STATUSES = BOOKING_MODULE_STATUSES;

  return Booking;
};
