'use strict';

const { Model } = require('sequelize');
const {
  INSTALLMENT_MODULE_STATUSES,
  ALLOCATION_TYPES,
  DEFAULT_INSTALLMENT_STATUS,
} = require('../constants/paymentModule');

module.exports = (sequelize, DataTypes) => {
  class Installment extends Model {
    static associate(models) {
      Installment.belongsTo(models.InstallmentSchedule, {
        foreignKey: 'scheduleId',
        as: 'schedule',
      });
      Installment.hasMany(models.PaymentAllocation, {
        foreignKey: 'installmentId',
        as: 'allocations',
      });
      Installment.belongsTo(models.User, {
        foreignKey: 'createdBy',
        as: 'creator',
      });
      Installment.belongsTo(models.User, {
        foreignKey: 'updatedBy',
        as: 'updater',
      });
    }
  }

  Installment.init(
    {
      uuid: {
        type: DataTypes.UUID,
        allowNull: false,
        unique: true,
        defaultValue: DataTypes.UUIDV4,
      },
      scheduleId: { type: DataTypes.INTEGER, allowNull: false },
      installmentNumber: {
        type: DataTypes.INTEGER,
        allowNull: false,
      },
      dueDate: DataTypes.DATEONLY,
      expectedAmount: {
        type: DataTypes.DECIMAL(15, 2),
        allowNull: false,
        defaultValue: 0,
      },
      allocatedAmount: {
        type: DataTypes.DECIMAL(15, 2),
        allowNull: false,
        defaultValue: 0,
      },
      outstandingAmount: {
        type: DataTypes.DECIMAL(15, 2),
        allowNull: false,
        defaultValue: 0,
      },
      installmentStatus: {
        type: DataTypes.STRING(32),
        allowNull: false,
        defaultValue: DEFAULT_INSTALLMENT_STATUS,
        validate: {
          isIn: {
            args: [INSTALLMENT_MODULE_STATUSES],
            msg: `installmentStatus must be one of: ${INSTALLMENT_MODULE_STATUSES.join(', ')}`,
          },
        },
      },
      allocationType: {
        type: DataTypes.STRING(32),
        allowNull: true,
        validate: {
          isIn: {
            args: [ALLOCATION_TYPES],
            msg: `allocationType must be one of: ${ALLOCATION_TYPES.join(', ')}`,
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
      modelName: 'Installment',
      tableName: 'installments',
      paranoid: true,
      indexes: [
        { fields: ['scheduleId'], name: 'installments_schedule_id_idx' },
        { fields: ['installmentStatus'], name: 'installments_status_idx' },
        { fields: ['dueDate'], name: 'installments_due_date_idx' },
      ],
    }
  );

  Installment.STATUSES = INSTALLMENT_MODULE_STATUSES;

  return Installment;
};
