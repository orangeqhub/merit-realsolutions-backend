'use strict';

const { Model } = require('sequelize');

module.exports = (sequelize, DataTypes) => {
  class PlotLayoutRoad extends Model {}

  PlotLayoutRoad.init(
    {
      uuid: {
        type: DataTypes.UUID,
        allowNull: false,
        unique: true,
        defaultValue: DataTypes.UUIDV4,
      },
      layoutRef: {
        type: DataTypes.STRING,
        allowNull: false,
      },
      name: {
        type: DataTypes.STRING,
        allowNull: false,
      },
      roadType: {
        type: DataTypes.STRING,
        allowNull: false,
      },
      widthFeet: {
        type: DataTypes.DECIMAL(10, 2),
        allowNull: false,
        defaultValue: 0,
      },
      label: DataTypes.STRING,
      polygonPoints: {
        type: DataTypes.JSONB,
        allowNull: false,
        defaultValue: [],
      },
    },
    {
      sequelize,
      modelName: 'PlotLayoutRoad',
      tableName: 'plot_layout_roads',
    }
  );

  return PlotLayoutRoad;
};
