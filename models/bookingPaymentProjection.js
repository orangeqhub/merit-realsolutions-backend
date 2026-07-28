'use strict';

const { Model } = require('sequelize');
const {
  PAYMENT_PROJECTION_SOURCES,
  DEFAULT_CURRENCY,
  DEFAULT_PROJECTION_SOURCE,
} = require('../constants/bookingModule');

module.exports = (sequelize, DataTypes) => {
  class BookingPaymentProjection extends Model {
    static associate(models) {
      BookingPaymentProjection.belongsTo(models.Booking, {
        foreignKey: 'bookingId',
        as: 'booking',
      });
      BookingPaymentProjection.belongsTo(models.User, {
        foreignKey: 'createdBy',
        as: 'creator',
      });
      BookingPaymentProjection.belongsTo(models.User, {
        foreignKey: 'updatedBy',
        as: 'updater',
      });
    }
  }

  BookingPaymentProjection.init(
    {
      uuid: {
        type: DataTypes.UUID,
        allowNull: false,
        unique: true,
        defaultValue: DataTypes.UUIDV4,
      },
      bookingId: {
        type: DataTypes.INTEGER,
        allowNull: false,
        unique: true,
      },
      currency: {
        type: DataTypes.STRING(8),
        allowNull: false,
        defaultValue: DEFAULT_CURRENCY,
      },
      agreedSaleValue: {
        type: DataTypes.DECIMAL(15, 2),
        allowNull: false,
        defaultValue: 0,
      },
      expectedTotal: {
        type: DataTypes.DECIMAL(15, 2),
        allowNull: false,
        defaultValue: 0,
      },
      totalPaidProjected: {
        type: DataTypes.DECIMAL(15, 2),
        allowNull: false,
        defaultValue: 0,
      },
      remainingBalance: {
        type: DataTypes.DECIMAL(15, 2),
        allowNull: false,
        defaultValue: 0,
      },
      progressPercent: {
        type: DataTypes.DECIMAL(7, 4),
        allowNull: false,
        defaultValue: 0,
      },
      lastPaymentAt: DataTypes.DATE,
      lastProjectedAt: {
        type: DataTypes.DATE,
        allowNull: false,
        defaultValue: DataTypes.NOW,
      },
      projectionSource: {
        type: DataTypes.STRING(32),
        allowNull: false,
        defaultValue: DEFAULT_PROJECTION_SOURCE,
        validate: {
          isIn: {
            args: [PAYMENT_PROJECTION_SOURCES],
            msg: `projectionSource must be one of: ${PAYMENT_PROJECTION_SOURCES.join(', ')}`,
          },
        },
      },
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
      modelName: 'BookingPaymentProjection',
      tableName: 'booking_payment_projection',
      paranoid: true,
      indexes: [
        { fields: ['bookingId'], name: 'booking_payment_projection_booking_id_idx' },
        { fields: ['progressPercent'], name: 'booking_payment_projection_progress_idx' },
      ],
    }
  );

  return BookingPaymentProjection;
};
