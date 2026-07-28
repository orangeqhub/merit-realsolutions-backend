'use strict';

const { Model } = require('sequelize');

module.exports = (sequelize, DataTypes) => {
  class PlotNote extends Model {
    static associate(models) {
      PlotNote.belongsTo(models.PlotInventoryPlot, {
        foreignKey: 'plotId',
        targetKey: 'id',
        as: 'plot',
      });
      PlotNote.belongsTo(models.User, {
        foreignKey: 'createdBy',
        as: 'creator',
      });
      PlotNote.belongsTo(models.User, {
        foreignKey: 'updatedBy',
        as: 'updater',
      });
    }
  }

  PlotNote.init(
    {
      uuid: {
        type: DataTypes.UUID,
        allowNull: false,
        unique: true,
        defaultValue: DataTypes.UUIDV4,
      },
      plotRef: { type: DataTypes.STRING(128), allowNull: false },
      plotId: DataTypes.INTEGER,
      noteType: {
        type: DataTypes.STRING(32),
        allowNull: false,
        defaultValue: 'GENERAL',
      },
      title: DataTypes.STRING(255),
      body: { type: DataTypes.TEXT, allowNull: false },
      isPinned: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: false,
      },
      visibleToCustomer: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: false,
      },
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
      modelName: 'PlotNote',
      tableName: 'plot_notes',
      paranoid: true,
      indexes: [
        { fields: ['plotRef'], name: 'plot_notes_plot_ref_idx' },
        { fields: ['noteType'], name: 'plot_notes_type_idx' },
      ],
    }
  );

  return PlotNote;
};
