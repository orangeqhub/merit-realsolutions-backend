'use strict';

const { Model } = require('sequelize');

module.exports = (sequelize, DataTypes) => {
  class PlotStatusHistory extends Model {
    static associate(models) {
      PlotStatusHistory.belongsTo(models.PlotInventoryPlot, { foreignKey: 'plotId', as: 'plot' });
      PlotStatusHistory.belongsTo(models.PlotReservation, { foreignKey: 'reservationId', as: 'reservation' });
      PlotStatusHistory.belongsTo(models.Booking, { foreignKey: 'bookingId', as: 'booking' });
      PlotStatusHistory.belongsTo(models.User, { foreignKey: 'actorUserId', as: 'actor' });
    }
  }

  PlotStatusHistory.init(
    {
      plotId: { type: DataTypes.INTEGER, allowNull: false },
      plotRef: { type: DataTypes.STRING, allowNull: false },
      fromStatus: DataTypes.STRING,
      toStatus: { type: DataTypes.STRING, allowNull: false },
      reservationId: DataTypes.INTEGER,
      bookingId: DataTypes.INTEGER,
      actorUserId: DataTypes.INTEGER,
      reason: DataTypes.STRING,
      metadata: { type: DataTypes.JSONB, allowNull: false, defaultValue: {} },
    },
    {
      sequelize,
      modelName: 'PlotStatusHistory',
      tableName: 'plot_status_history',
    }
  );

  return PlotStatusHistory;
};
