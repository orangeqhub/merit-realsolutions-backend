'use strict';

const { Model } = require('sequelize');

module.exports = (sequelize, DataTypes) => {
  class PlotStatusHistory extends Model {
    static associate(models) {
      PlotStatusHistory.belongsTo(models.PlotInventoryPlot, { foreignKey: 'plotId', as: 'plot' });
      PlotStatusHistory.belongsTo(models.PlotReservation, { foreignKey: 'reservationId', as: 'reservation' });
      PlotStatusHistory.belongsTo(models.Booking, { foreignKey: 'bookingId', as: 'booking' });
      PlotStatusHistory.belongsTo(models.User, { foreignKey: 'actorUserId', as: 'actor' });
      PlotStatusHistory.belongsTo(models.User, { foreignKey: 'createdBy', as: 'creator' });
      PlotStatusHistory.belongsTo(models.User, { foreignKey: 'updatedBy', as: 'updater' });
    }
  }

  PlotStatusHistory.init(
    {
      uuid: {
        type: DataTypes.UUID,
        allowNull: true,
        defaultValue: DataTypes.UUIDV4,
      },
      plotId: { type: DataTypes.INTEGER, allowNull: false },
      plotRef: { type: DataTypes.STRING, allowNull: false },
      fromStatus: DataTypes.STRING,
      toStatus: { type: DataTypes.STRING, allowNull: false },
      transitionType: {
        type: DataTypes.STRING(32),
        allowNull: true,
        defaultValue: 'LEGACY_STATUS',
      },
      fromLifecycleStatus: DataTypes.STRING(32),
      toLifecycleStatus: DataTypes.STRING(32),
      reservationId: DataTypes.INTEGER,
      bookingId: DataTypes.INTEGER,
      actorUserId: DataTypes.INTEGER,
      reason: DataTypes.STRING,
      metadata: { type: DataTypes.JSONB, allowNull: false, defaultValue: {} },
      createdBy: DataTypes.INTEGER,
      updatedBy: DataTypes.INTEGER,
      deletedAt: DataTypes.DATE,
    },
    {
      sequelize,
      modelName: 'PlotStatusHistory',
      tableName: 'plot_status_history',
      paranoid: false,
    }
  );

  return PlotStatusHistory;
};
