'use strict';

const { Model } = require('sequelize');
const { DEFAULT_CURRENCY } = require('../constants/plot');

module.exports = (sequelize, DataTypes) => {
  class PlotPriceHistory extends Model {
    static associate(models) {
      PlotPriceHistory.belongsTo(models.PlotInventoryPlot, {
        foreignKey: 'plotId',
        targetKey: 'id',
        as: 'plot',
      });
      PlotPriceHistory.belongsTo(models.User, {
        foreignKey: 'createdBy',
        as: 'creator',
      });
      PlotPriceHistory.belongsTo(models.User, {
        foreignKey: 'updatedBy',
        as: 'updater',
      });
      PlotPriceHistory.belongsTo(models.User, {
        foreignKey: 'approvedBy',
        as: 'approver',
      });
    }
  }

  PlotPriceHistory.init(
    {
      uuid: {
        type: DataTypes.UUID,
        allowNull: false,
        unique: true,
        defaultValue: DataTypes.UUIDV4,
      },
      plotRef: { type: DataTypes.STRING(128), allowNull: false },
      plotId: DataTypes.INTEGER,
      priceField: { type: DataTypes.STRING(64), allowNull: false },
      fromAmount: DataTypes.DECIMAL(15, 2),
      toAmount: { type: DataTypes.DECIMAL(15, 2), allowNull: false },
      currency: {
        type: DataTypes.STRING(8),
        allowNull: false,
        defaultValue: DEFAULT_CURRENCY,
      },
      reason: DataTypes.STRING(64),
      notes: DataTypes.TEXT,
      effectiveFrom: {
        type: DataTypes.DATE,
        allowNull: false,
        defaultValue: DataTypes.NOW,
      },
      effectiveTo: DataTypes.DATE,
      approvedBy: DataTypes.INTEGER,
      approvedAt: DataTypes.DATE,
      createdBy: DataTypes.INTEGER,
      updatedBy: DataTypes.INTEGER,
      metadata: {
        type: DataTypes.JSONB,
        allowNull: false,
        defaultValue: {},
      },
      deletedAt: DataTypes.DATE,
    },
    {
      sequelize,
      modelName: 'PlotPriceHistory',
      tableName: 'plot_price_history',
      paranoid: true,
      indexes: [
        { fields: ['plotRef'], name: 'plot_price_history_plot_ref_idx' },
        { fields: ['plotId'], name: 'plot_price_history_plot_id_idx' },
        { fields: ['priceField'], name: 'plot_price_history_field_idx' },
        { fields: ['effectiveFrom'], name: 'plot_price_history_effective_idx' },
      ],
    }
  );

  return PlotPriceHistory;
};
