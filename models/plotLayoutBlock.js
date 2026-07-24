'use strict';

const { Model } = require('sequelize');

module.exports = (sequelize, DataTypes) => {
  class PlotLayoutBlock extends Model {}

  PlotLayoutBlock.init(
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
      blockName: {
        type: DataTypes.STRING,
        allowNull: false,
      },
      label: DataTypes.STRING,
      latitude: DataTypes.DECIMAL(10, 7),
      longitude: DataTypes.DECIMAL(10, 7),
      sortOrder: {
        type: DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 0,
      },
      metadata: {
        type: DataTypes.JSONB,
        allowNull: false,
        defaultValue: {},
      },
    },
    {
      sequelize,
      modelName: 'PlotLayoutBlock',
      tableName: 'plot_layout_blocks',
    }
  );

  return PlotLayoutBlock;
};
