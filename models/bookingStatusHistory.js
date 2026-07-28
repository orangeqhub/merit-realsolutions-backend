'use strict';

const { Model } = require('sequelize');
const {
  BOOKING_STATUS_TRANSITION_TYPES,
} = require('../constants/bookingModule');

module.exports = (sequelize, DataTypes) => {
  class BookingStatusHistory extends Model {
    static associate(models) {
      BookingStatusHistory.belongsTo(models.Booking, {
        foreignKey: 'bookingId',
        as: 'booking',
      });
      BookingStatusHistory.belongsTo(models.PlotReservation, {
        foreignKey: 'reservationId',
        as: 'reservation',
      });
      BookingStatusHistory.belongsTo(models.User, {
        foreignKey: 'actorUserId',
        as: 'actor',
      });
      BookingStatusHistory.belongsTo(models.User, {
        foreignKey: 'createdBy',
        as: 'creator',
      });
      BookingStatusHistory.belongsTo(models.User, {
        foreignKey: 'updatedBy',
        as: 'updater',
      });
    }
  }

  BookingStatusHistory.init(
    {
      uuid: {
        type: DataTypes.UUID,
        allowNull: false,
        unique: true,
        defaultValue: DataTypes.UUIDV4,
      },
      bookingId: { type: DataTypes.INTEGER, allowNull: false },
      fromStatus: DataTypes.STRING(32),
      toStatus: { type: DataTypes.STRING(32), allowNull: false },
      fromLegacyStatus: DataTypes.STRING(64),
      toLegacyStatus: DataTypes.STRING(64),
      transitionType: {
        type: DataTypes.STRING(32),
        allowNull: false,
        defaultValue: 'BOOKING',
        validate: {
          isIn: {
            args: [BOOKING_STATUS_TRANSITION_TYPES],
            msg: `transitionType must be one of: ${BOOKING_STATUS_TRANSITION_TYPES.join(', ')}`,
          },
        },
      },
      reason: DataTypes.TEXT,
      actorUserId: DataTypes.INTEGER,
      reservationId: DataTypes.INTEGER,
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
      modelName: 'BookingStatusHistory',
      tableName: 'booking_status_history',
      paranoid: true,
      indexes: [
        { fields: ['bookingId'], name: 'booking_status_history_booking_id_idx' },
        { fields: ['toStatus'], name: 'booking_status_history_to_status_idx' },
        { fields: ['createdAt'], name: 'booking_status_history_created_idx' },
      ],
    }
  );

  return BookingStatusHistory;
};
