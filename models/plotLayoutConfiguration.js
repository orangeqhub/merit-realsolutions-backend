'use strict';

const { Model } = require('sequelize');

module.exports = (sequelize, DataTypes) => {
  class PlotLayoutConfiguration extends Model {}

  PlotLayoutConfiguration.init(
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
        unique: true,
      },
      layoutName: DataTypes.STRING,
      ventureRef: DataTypes.STRING,
      ventureName: DataTypes.STRING,
      configuration: {
        type: DataTypes.JSONB,
        allowNull: false,
        defaultValue: {},
      },
      createdBy: DataTypes.INTEGER,
      updatedBy: DataTypes.INTEGER,
    },
    {
      sequelize,
      modelName: 'PlotLayoutConfiguration',
      tableName: 'plot_layout_configurations',
    }
  );

  return PlotLayoutConfiguration;
};
