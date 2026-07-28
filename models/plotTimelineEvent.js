'use strict';

const { Model } = require('sequelize');

module.exports = (sequelize, DataTypes) => {
  class PlotTimelineEvent extends Model {
    static associate(models) {
      PlotTimelineEvent.belongsTo(models.PlotInventoryPlot, { foreignKey: 'plotId', as: 'plot' });
      PlotTimelineEvent.belongsTo(models.PlotReservation, { foreignKey: 'reservationId', as: 'reservation' });
      PlotTimelineEvent.belongsTo(models.Booking, { foreignKey: 'bookingId', as: 'booking' });
      PlotTimelineEvent.belongsTo(models.User, { foreignKey: 'actorUserId', as: 'actor' });
      PlotTimelineEvent.belongsTo(models.User, { foreignKey: 'createdBy', as: 'creator' });
      PlotTimelineEvent.belongsTo(models.User, { foreignKey: 'updatedBy', as: 'updater' });
    }
  }

  PlotTimelineEvent.init(
    {
      uuid: {
        type: DataTypes.UUID,
        allowNull: true,
        defaultValue: DataTypes.UUIDV4,
      },
      plotId: { type: DataTypes.INTEGER, allowNull: false },
      plotRef: { type: DataTypes.STRING, allowNull: false },
      reservationId: DataTypes.INTEGER,
      bookingId: DataTypes.INTEGER,
      eventType: { type: DataTypes.STRING(48), allowNull: false },
      title: { type: DataTypes.STRING, allowNull: false },
      description: DataTypes.TEXT,
      actorUserId: DataTypes.INTEGER,
      metadata: { type: DataTypes.JSONB, allowNull: false, defaultValue: {} },
      visibleToCustomer: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: true,
      },
      createdBy: DataTypes.INTEGER,
      updatedBy: DataTypes.INTEGER,
      deletedAt: DataTypes.DATE,
    },
    {
      sequelize,
      modelName: 'PlotTimelineEvent',
      tableName: 'plot_timeline_events',
      paranoid: false,
    }
  );

  return PlotTimelineEvent;
};
