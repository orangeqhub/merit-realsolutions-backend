'use strict';

const { Model } = require('sequelize');

module.exports = (sequelize, DataTypes) => {
  class PlotDocument extends Model {
    static associate(models) {
      PlotDocument.belongsTo(models.PlotInventoryPlot, {
        foreignKey: 'plotId',
        targetKey: 'id',
        as: 'plot',
      });
      PlotDocument.belongsTo(models.User, {
        foreignKey: 'createdBy',
        as: 'creator',
      });
      PlotDocument.belongsTo(models.User, {
        foreignKey: 'updatedBy',
        as: 'updater',
      });
      PlotDocument.belongsTo(models.User, {
        foreignKey: 'uploadedBy',
        as: 'uploader',
      });
      PlotDocument.belongsTo(models.User, {
        foreignKey: 'approvedBy',
        as: 'approver',
      });
    }
  }

  PlotDocument.init(
    {
      uuid: {
        type: DataTypes.UUID,
        allowNull: false,
        unique: true,
        defaultValue: DataTypes.UUIDV4,
      },
      plotRef: { type: DataTypes.STRING(128), allowNull: false },
      plotId: DataTypes.INTEGER,
      documentType: { type: DataTypes.STRING(64), allowNull: false },
      title: { type: DataTypes.STRING(255), allowNull: false },
      fileUrl: { type: DataTypes.STRING(1024), allowNull: false },
      mimeType: DataTypes.STRING(128),
      fileSizeBytes: DataTypes.INTEGER,
      isPrimary: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: false,
      },
      visibleToCustomer: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: false,
      },
      uploadedBy: DataTypes.INTEGER,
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
      modelName: 'PlotDocument',
      tableName: 'plot_documents',
      paranoid: true,
      indexes: [
        { fields: ['plotRef'], name: 'plot_documents_plot_ref_idx' },
        { fields: ['documentType'], name: 'plot_documents_type_idx' },
      ],
    }
  );

  return PlotDocument;
};
