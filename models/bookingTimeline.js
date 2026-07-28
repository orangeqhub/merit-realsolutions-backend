'use strict';

const { Model } = require('sequelize');

module.exports = (sequelize, DataTypes) => {
  class BookingTimeline extends Model {
    static associate(models) {
      BookingTimeline.belongsTo(models.Booking, {
        foreignKey: 'bookingId',
        as: 'booking',
      });
      BookingTimeline.belongsTo(models.PlotReservation, {
        foreignKey: 'reservationId',
        as: 'reservation',
      });
      BookingTimeline.belongsTo(models.User, {
        foreignKey: 'actorUserId',
        as: 'actor',
      });
      BookingTimeline.belongsTo(models.User, {
        foreignKey: 'createdBy',
        as: 'creator',
      });
      BookingTimeline.belongsTo(models.User, {
        foreignKey: 'updatedBy',
        as: 'updater',
      });
    }
  }

  BookingTimeline.init(
    {
      uuid: {
        type: DataTypes.UUID,
        allowNull: false,
        unique: true,
        defaultValue: DataTypes.UUIDV4,
      },
      bookingId: { type: DataTypes.INTEGER, allowNull: false },
      reservationId: DataTypes.INTEGER,
      eventType: { type: DataTypes.STRING(64), allowNull: false },
      title: { type: DataTypes.STRING(255), allowNull: false },
      description: DataTypes.TEXT,
      actorUserId: DataTypes.INTEGER,
      visibleToCustomer: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: false,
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
      modelName: 'BookingTimeline',
      tableName: 'booking_timeline',
      paranoid: true,
      indexes: [
        { fields: ['bookingId'], name: 'booking_timeline_booking_id_idx' },
        { fields: ['eventType'], name: 'booking_timeline_event_type_idx' },
        { fields: ['createdAt'], name: 'booking_timeline_created_idx' },
        { fields: ['reservationId'], name: 'booking_timeline_reservation_id_idx' },
      ],
    }
  );

  return BookingTimeline;
};
