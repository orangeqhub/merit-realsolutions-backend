'use strict';

const { Model } = require('sequelize');
const { DEFAULT_OWNERSHIP_TYPE } = require('../constants/plot');

module.exports = (sequelize, DataTypes) => {
  class PlotOwnershipRecord extends Model {
    static associate(models) {
      PlotOwnershipRecord.belongsTo(models.PlotInventoryPlot, {
        foreignKey: 'plotId',
        targetKey: 'id',
        as: 'plot',
      });
      PlotOwnershipRecord.belongsTo(models.User, {
        foreignKey: 'createdBy',
        as: 'creator',
      });
      PlotOwnershipRecord.belongsTo(models.User, {
        foreignKey: 'updatedBy',
        as: 'updater',
      });
      PlotOwnershipRecord.belongsTo(models.User, {
        foreignKey: 'transferredBy',
        as: 'transferrer',
      });
    }
  }

  PlotOwnershipRecord.init(
    {
      uuid: {
        type: DataTypes.UUID,
        allowNull: false,
        unique: true,
        defaultValue: DataTypes.UUIDV4,
      },
      plotRef: { type: DataTypes.STRING(128), allowNull: false },
      plotId: DataTypes.INTEGER,
      ownershipType: {
        type: DataTypes.STRING(32),
        allowNull: false,
        defaultValue: DEFAULT_OWNERSHIP_TYPE,
      },
      ownerRef: DataTypes.STRING(128),
      ownerName: DataTypes.STRING(255),
      sharePercent: DataTypes.DECIMAL(7, 4),
      isCurrent: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: true,
      },
      startedAt: {
        type: DataTypes.DATE,
        allowNull: false,
        defaultValue: DataTypes.NOW,
      },
      endedAt: DataTypes.DATE,
      transferredBy: DataTypes.INTEGER,
      transferredAt: DataTypes.DATE,
      notes: DataTypes.TEXT,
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
      modelName: 'PlotOwnershipRecord',
      tableName: 'plot_ownership_records',
      paranoid: true,
      indexes: [
        { fields: ['plotRef'], name: 'plot_ownership_plot_ref_idx' },
        { fields: ['ownerRef'], name: 'plot_ownership_owner_ref_idx' },
        { fields: ['ownershipType'], name: 'plot_ownership_type_idx' },
        { fields: ['plotRef', 'isCurrent'], name: 'plot_ownership_current_idx' },
      ],
    }
  );

  return PlotOwnershipRecord;
};
