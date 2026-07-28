'use strict';

const { Model } = require('sequelize');
const {
  SCHEDULE_STATUSES,
  DEFAULT_SCHEDULE_STATUS,
  DEFAULT_CURRENCY,
} = require('../constants/paymentModule');

module.exports = (sequelize, DataTypes) => {
  class InstallmentSchedule extends Model {
    static associate(models) {
      InstallmentSchedule.belongsTo(models.Booking, {
        foreignKey: 'bookingId',
        as: 'booking',
      });
      InstallmentSchedule.hasMany(models.Installment, {
        foreignKey: 'scheduleId',
        as: 'installments',
      });
      InstallmentSchedule.belongsTo(models.User, {
        foreignKey: 'createdBy',
        as: 'creator',
      });
      InstallmentSchedule.belongsTo(models.User, {
        foreignKey: 'updatedBy',
        as: 'updater',
      });
    }
  }

  InstallmentSchedule.init(
    {
      uuid: {
        type: DataTypes.UUID,
        allowNull: false,
        unique: true,
        defaultValue: DataTypes.UUIDV4,
      },
      bookingId: { type: DataTypes.INTEGER, allowNull: false },
      scheduleNumber: {
        type: DataTypes.STRING(64),
        allowNull: false,
        unique: true,
      },
      totalAmount: {
        type: DataTypes.DECIMAL(15, 2),
        allowNull: false,
        defaultValue: 0,
      },
      outstandingAmount: {
        type: DataTypes.DECIMAL(15, 2),
        allowNull: false,
        defaultValue: 0,
      },
      currency: {
        type: DataTypes.STRING(8),
        allowNull: false,
        defaultValue: DEFAULT_CURRENCY,
      },
      scheduleStatus: {
        type: DataTypes.STRING(32),
        allowNull: false,
        defaultValue: DEFAULT_SCHEDULE_STATUS,
        validate: {
          isIn: {
            args: [SCHEDULE_STATUSES],
            msg: `scheduleStatus must be one of: ${SCHEDULE_STATUSES.join(', ')}`,
          },
        },
      },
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
    },
    {
      sequelize,
      modelName: 'InstallmentSchedule',
      tableName: 'installment_schedules',
      paranoid: true,
      indexes: [
        { fields: ['bookingId'], name: 'installment_schedules_booking_id_idx' },
        { fields: ['scheduleStatus'], name: 'installment_schedules_status_idx' },
        { fields: ['createdAt'], name: 'installment_schedules_created_at_idx' },
      ],
    }
  );

  InstallmentSchedule.STATUSES = SCHEDULE_STATUSES;

  return InstallmentSchedule;
};
