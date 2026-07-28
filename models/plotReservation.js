'use strict';

const { Model } = require('sequelize');
const { RESERVATION_STATUS, RESERVATION_SOURCES } = require('../services/plotSalesEngine/constants');

const STATUS_VALUES = Object.values(RESERVATION_STATUS);
const SOURCE_VALUES = RESERVATION_SOURCES;

module.exports = (sequelize, DataTypes) => {
  class PlotReservation extends Model {
    static associate(models) {
      PlotReservation.belongsTo(models.PlotInventoryPlot, { foreignKey: 'plotId', as: 'plot' });
      PlotReservation.belongsTo(models.Booking, { foreignKey: 'bookingId', as: 'booking' });
      PlotReservation.belongsTo(models.User, { foreignKey: 'assigneeUserId', as: 'assignee' });
      PlotReservation.belongsTo(models.User, { foreignKey: 'customerUserId', as: 'customer' });
      PlotReservation.belongsTo(models.User, { foreignKey: 'approvedBy', as: 'approver' });
      PlotReservation.belongsTo(models.User, { foreignKey: 'createdBy', as: 'creator' });
      PlotReservation.belongsTo(models.User, { foreignKey: 'updatedBy', as: 'updater' });
      if (models.Booking) {
        PlotReservation.hasMany(models.Booking, {
          foreignKey: 'reservationId',
          as: 'derivedBookings',
        });
      }
    }
  }

  PlotReservation.init(
    {
      uuid: {
        type: DataTypes.UUID,
        allowNull: false,
        unique: true,
        defaultValue: DataTypes.UUIDV4,
      },
      reservationNumber: { type: DataTypes.STRING, allowNull: false, unique: true },
      plotId: { type: DataTypes.INTEGER, allowNull: false },
      plotRef: { type: DataTypes.STRING, allowNull: false },
      plotNumber: { type: DataTypes.STRING, allowNull: false },
      layoutRef: { type: DataTypes.STRING, allowNull: false },
      layoutName: DataTypes.STRING,
      ventureRef: DataTypes.STRING,
      ventureName: DataTypes.STRING,
      customerName: { type: DataTypes.STRING, allowNull: false },
      mobile: { type: DataTypes.STRING, allowNull: false },
      email: DataTypes.STRING,
      tokenAmount: { type: DataTypes.DECIMAL(15, 2), allowNull: false, defaultValue: 0 },
      reservationDate: { type: DataTypes.DATEONLY, allowNull: false },
      expiryDate: { type: DataTypes.DATE, allowNull: false },
      assigneeUserId: DataTypes.INTEGER,
      customerUserId: DataTypes.INTEGER,
      bookingId: DataTypes.INTEGER,
      status: {
        type: DataTypes.ENUM(...STATUS_VALUES),
        allowNull: false,
        defaultValue: RESERVATION_STATUS.PENDING_APPROVAL,
      },
      source: {
        type: DataTypes.ENUM(...SOURCE_VALUES),
        allowNull: false,
        defaultValue: 'WEBSITE',
      },
      approvedBy: DataTypes.INTEGER,
      approvedAt: DataTypes.DATE,
      createdBy: DataTypes.INTEGER,
      metadata: { type: DataTypes.JSONB, allowNull: false, defaultValue: {} },

      // Booking Module V1 additive columns
      reservationStatus: {
        type: DataTypes.STRING(32),
        allowNull: true,
      },
      graceEndsAt: DataTypes.DATE,
      cancelledAt: DataTypes.DATE,
      expiredAt: DataTypes.DATE,
      updatedBy: DataTypes.INTEGER,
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
      attributes: {
        type: DataTypes.JSONB,
        allowNull: false,
        defaultValue: {},
      },
    },
    {
      sequelize,
      modelName: 'PlotReservation',
      tableName: 'plot_reservations',
      // Soft-delete remains application-flagged; no paranoid for BC query behavior.
    }
  );

  return PlotReservation;
};
