'use strict';

const { Model } = require('sequelize');
const { BOOKING_PARTY_ROLES, DEFAULT_PARTY_ROLE } = require('../constants/bookingModule');

module.exports = (sequelize, DataTypes) => {
  class BookingParty extends Model {
    static associate(models) {
      BookingParty.belongsTo(models.Booking, {
        foreignKey: 'bookingId',
        as: 'booking',
      });
      BookingParty.belongsTo(models.User, {
        foreignKey: 'userId',
        as: 'user',
      });
      BookingParty.belongsTo(models.User, {
        foreignKey: 'createdBy',
        as: 'creator',
      });
      BookingParty.belongsTo(models.User, {
        foreignKey: 'updatedBy',
        as: 'updater',
      });
    }
  }

  BookingParty.init(
    {
      uuid: {
        type: DataTypes.UUID,
        allowNull: false,
        unique: true,
        defaultValue: DataTypes.UUIDV4,
      },
      bookingId: { type: DataTypes.INTEGER, allowNull: false },
      role: {
        type: DataTypes.STRING(32),
        allowNull: false,
        defaultValue: DEFAULT_PARTY_ROLE,
        validate: {
          isIn: {
            args: [BOOKING_PARTY_ROLES],
            msg: `role must be one of: ${BOOKING_PARTY_ROLES.join(', ')}`,
          },
        },
      },
      userId: DataTypes.INTEGER,
      displayName: DataTypes.STRING(255),
      mobile: DataTypes.STRING(32),
      email: DataTypes.STRING(255),
      companyRef: DataTypes.STRING(128),
      sharePercent: DataTypes.DECIMAL(7, 4),
      isPrimary: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: false,
      },
      startedAt: {
        type: DataTypes.DATE,
        allowNull: false,
        defaultValue: DataTypes.NOW,
      },
      endedAt: DataTypes.DATE,
      notes: DataTypes.TEXT,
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
      modelName: 'BookingParty',
      tableName: 'booking_parties',
      paranoid: true,
      indexes: [
        { fields: ['bookingId'], name: 'booking_parties_booking_id_idx' },
        { fields: ['role'], name: 'booking_parties_role_idx' },
        { fields: ['userId'], name: 'booking_parties_user_id_idx' },
        { fields: ['bookingId', 'isPrimary'], name: 'booking_parties_primary_idx' },
      ],
    }
  );

  BookingParty.ROLES = BOOKING_PARTY_ROLES;

  return BookingParty;
};
