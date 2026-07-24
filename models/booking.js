'use strict';
const { Model } = require('sequelize');
const { BOOKING_STATUSES, BOOKING_ENTITY_TYPES } = require('../constants/booking');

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
        as: 'payments'
      });
      Booking.hasMany(models.BookingInstallment, {
        foreignKey: 'bookingId',
        as: 'installments',
      });
      Booking.hasOne(models.PlotRegistration, {
        foreignKey: 'bookingId',
        as: 'registration',
      });
    }
  }

  Booking.init({
    uuid: {
      type: DataTypes.UUID,
      allowNull: false,
      unique: true,
      defaultValue: DataTypes.UUIDV4
    },
    bookingNumber: {
      type: DataTypes.STRING,
      allowNull: false,
      unique: true
    },
    bookingReference: {
      type: DataTypes.STRING,
      allowNull: false,
      unique: true
    },
    entityType: {
      type: DataTypes.STRING,
      allowNull: false,
      defaultValue: 'PROPERTY',
      validate: {
        isIn: {
          args: [BOOKING_ENTITY_TYPES],
          msg: `entityType must be one of: ${BOOKING_ENTITY_TYPES.join(', ')}`
        }
      }
    },
    entityId: {
      type: DataTypes.INTEGER,
      allowNull: false
    },
    customerName: {
      type: DataTypes.STRING,
      allowNull: false
    },
    mobile: {
      type: DataTypes.STRING,
      allowNull: false
    },
    email: DataTypes.STRING,
    visitDate: DataTypes.DATEONLY,
    comments: DataTypes.TEXT,
    amount: {
      type: DataTypes.DECIMAL(15, 2),
      allowNull: false,
      defaultValue: 0
    },
    gstAmount: {
      type: DataTypes.DECIMAL(15, 2),
      allowNull: false,
      defaultValue: 0
    },
    otherCharges: {
      type: DataTypes.DECIMAL(15, 2),
      allowNull: false,
      defaultValue: 0
    },
    discountAmount: {
      type: DataTypes.DECIMAL(15, 2),
      allowNull: false,
      defaultValue: 0
    },
    lateFeeAmount: {
      type: DataTypes.DECIMAL(15, 2),
      allowNull: false,
      defaultValue: 0
    },
    registrationCharges: {
      type: DataTypes.DECIMAL(15, 2),
      allowNull: false,
      defaultValue: 0
    },
    stampDuty: {
      type: DataTypes.DECIMAL(15, 2),
      allowNull: false,
      defaultValue: 0
    },
    totalAmount: {
      type: DataTypes.DECIMAL(15, 2),
      allowNull: false,
      defaultValue: 0
    },
    propertyPrice: {
      type: DataTypes.DECIMAL(15, 2),
      allowNull: false,
      defaultValue: 0
    },
    totalPaid: {
      type: DataTypes.DECIMAL(15, 2),
      allowNull: false,
      defaultValue: 0
    },
    remainingBalance: {
      type: DataTypes.DECIMAL(15, 2),
      allowNull: false,
      defaultValue: 0
    },
    status: {
      type: DataTypes.ENUM(...BOOKING_STATUSES),
      allowNull: false,
      defaultValue: 'PAYMENT_PENDING'
    },
    assigneeUserId: DataTypes.INTEGER,
    customerUserId: DataTypes.INTEGER,
    expiresAt: DataTypes.DATE,
    reservationExpiresAt: DataTypes.DATE,
    paidAt: DataTypes.DATE
  }, {
    sequelize,
    modelName: 'Booking',
    tableName: 'Bookings'
  });

  Booking.STATUSES = BOOKING_STATUSES;
  Booking.ENTITY_TYPES = BOOKING_ENTITY_TYPES;

  return Booking;
};
