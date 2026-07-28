'use strict';

const { Model } = require('sequelize');
const {
  BOOKING_NOTE_TYPES,
  DEFAULT_NOTE_TYPE,
} = require('../constants/bookingModule');

module.exports = (sequelize, DataTypes) => {
  class BookingNote extends Model {
    static associate(models) {
      BookingNote.belongsTo(models.Booking, {
        foreignKey: 'bookingId',
        as: 'booking',
      });
      BookingNote.belongsTo(models.User, {
        foreignKey: 'createdBy',
        as: 'creator',
      });
      BookingNote.belongsTo(models.User, {
        foreignKey: 'updatedBy',
        as: 'updater',
      });
    }
  }

  BookingNote.init(
    {
      uuid: {
        type: DataTypes.UUID,
        allowNull: false,
        unique: true,
        defaultValue: DataTypes.UUIDV4,
      },
      bookingId: { type: DataTypes.INTEGER, allowNull: false },
      noteType: {
        type: DataTypes.STRING(32),
        allowNull: false,
        defaultValue: DEFAULT_NOTE_TYPE,
        validate: {
          isIn: {
            args: [BOOKING_NOTE_TYPES],
            msg: `noteType must be one of: ${BOOKING_NOTE_TYPES.join(', ')}`,
          },
        },
      },
      title: DataTypes.STRING(255),
      body: { type: DataTypes.TEXT, allowNull: false },
      isPinned: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: false,
      },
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
      modelName: 'BookingNote',
      tableName: 'booking_notes',
      paranoid: true,
      indexes: [
        { fields: ['bookingId'], name: 'booking_notes_booking_id_idx' },
        { fields: ['noteType'], name: 'booking_notes_type_idx' },
        { fields: ['bookingId', 'isPinned'], name: 'booking_notes_pinned_idx' },
      ],
    }
  );

  BookingNote.TYPES = BOOKING_NOTE_TYPES;

  return BookingNote;
};
