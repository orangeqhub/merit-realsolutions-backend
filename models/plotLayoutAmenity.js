'use strict';

const { Model } = require('sequelize');

module.exports = (sequelize, DataTypes) => {
  class PlotLayoutAmenity extends Model {}

  PlotLayoutAmenity.init(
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
      amenityType: {
        type: DataTypes.STRING,
        allowNull: false,
      },
      polygonPoints: {
        type: DataTypes.JSONB,
        allowNull: false,
        defaultValue: [],
      },
      style: {
        type: DataTypes.JSONB,
        allowNull: false,
        defaultValue: {},
      },
    },
    {
      sequelize,
      modelName: 'PlotLayoutAmenity',
      tableName: 'plot_layout_amenities',
    }
  );

  return PlotLayoutAmenity;
};
