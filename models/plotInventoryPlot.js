'use strict';

const { Model } = require('sequelize');

const PLOT_STATUSES = ['Available', 'Reserved', 'Booked', 'Registered', 'Sold', 'Blocked'];

module.exports = (sequelize, DataTypes) => {
  class PlotInventoryPlot extends Model {
    static associate(models) {
      PlotInventoryPlot.belongsTo(models.User, {
        foreignKey: 'createdBy',
        as: 'creator',
      });
      PlotInventoryPlot.belongsTo(models.User, {
        foreignKey: 'updatedBy',
        as: 'updater',
      });
    }
  }

  PlotInventoryPlot.init(
    {
      uuid: {
        type: DataTypes.UUID,
        allowNull: false,
        unique: true,
        defaultValue: DataTypes.UUIDV4,
      },
      plotRef: {
        type: DataTypes.STRING,
        allowNull: false,
        unique: true,
      },
      plotNumber: {
        type: DataTypes.STRING,
        allowNull: false,
      },
      layoutRef: {
        type: DataTypes.STRING,
        allowNull: false,
      },
      layoutName: DataTypes.STRING,
      ventureRef: DataTypes.STRING,
      ventureName: DataTypes.STRING,
      areaSqYards: {
        type: DataTypes.DECIMAL(12, 2),
        allowNull: false,
      },
      ratePerSqYard: {
        type: DataTypes.DECIMAL(12, 2),
        allowNull: false,
      },
      totalPrice: {
        type: DataTypes.DECIMAL(15, 2),
        allowNull: false,
        defaultValue: 0,
      },
      status: {
        type: DataTypes.ENUM(...PLOT_STATUSES),
        allowNull: false,
        defaultValue: 'Available',
      },
      facing: DataTypes.STRING,
      shapeType: {
        type: DataTypes.STRING,
        allowNull: false,
        defaultValue: 'POLYGON',
      },
      polygonPoints: {
        type: DataTypes.JSONB,
        allowNull: false,
        defaultValue: [],
      },
      latitude: DataTypes.DECIMAL(10, 7),
      longitude: DataTypes.DECIMAL(10, 7),
      metadata: {
        type: DataTypes.JSONB,
        allowNull: false,
        defaultValue: {},
      },
      activeReservationId: DataTypes.INTEGER,
      activeBookingId: DataTypes.INTEGER,
      statusChangedAt: DataTypes.DATE,
      createdBy: DataTypes.INTEGER,
      updatedBy: DataTypes.INTEGER,
    },
    {
      sequelize,
      modelName: 'PlotInventoryPlot',
      tableName: 'plot_inventory_plots',
      indexes: [
        {
          unique: true,
          fields: ['layoutRef', 'plotNumber'],
          name: 'plot_inventory_plots_layout_plot_number_unique',
        },
        {
          fields: ['layoutRef'],
        },
        {
          fields: ['ventureRef'],
        },
      ],
    }
  );

  return PlotInventoryPlot;
};
