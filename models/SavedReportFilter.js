'use strict';

const { Model } = require('sequelize');

module.exports = (sequelize, DataTypes) => {
  class SavedReportFilter extends Model {
    static associate(models) {
      if (models.ReportDefinition) {
        SavedReportFilter.belongsTo(models.ReportDefinition, {
          foreignKey: 'reportDefinitionId',
          as: 'reportDefinition',
        });
      }
      if (models.User) {
        SavedReportFilter.belongsTo(models.User, {
          foreignKey: 'ownerUserId',
          as: 'owner',
          constraints: false,
        });
        SavedReportFilter.belongsTo(models.User, {
          foreignKey: 'createdBy',
          as: 'creator',
          constraints: false,
        });
        SavedReportFilter.belongsTo(models.User, {
          foreignKey: 'updatedBy',
          as: 'updater',
          constraints: false,
        });
      }
    }
  }

  SavedReportFilter.init(
    {
      id: {
        type: DataTypes.UUID,
        defaultValue: DataTypes.UUIDV4,
        primaryKey: true,
        allowNull: false,
      },
      filterRef: {
        type: DataTypes.STRING(64),
        allowNull: false,
        unique: true,
      },
      reportDefinitionId: {
        type: DataTypes.UUID,
        allowNull: false,
      },
      filterName: {
        type: DataTypes.STRING(255),
        allowNull: false,
      },
      filterConfig: {
        type: DataTypes.JSONB,
        allowNull: false,
        defaultValue: {},
      },
      isDefault: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: false,
      },
      ownerUserId: DataTypes.INTEGER,
      version: {
        type: DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 1,
      },
      metadata: {
        type: DataTypes.JSONB,
        allowNull: false,
        defaultValue: {},
      },
      attributes: {
        type: DataTypes.JSONB,
        allowNull: false,
        defaultValue: {},
      },
      createdBy: DataTypes.INTEGER,
      updatedBy: DataTypes.INTEGER,
      deletedAt: DataTypes.DATE,
    },
    {
      sequelize,
      modelName: 'SavedReportFilter',
      tableName: 'saved_report_filters',
      paranoid: true,
      indexes: [
        { fields: ['filterRef'], name: 'saved_report_filters_filter_ref_idx' },
        { fields: ['reportDefinitionId'], name: 'saved_report_filters_report_definition_id_idx' },
        { fields: ['ownerUserId'], name: 'saved_report_filters_owner_user_id_idx' },
        { fields: ['deletedAt'], name: 'saved_report_filters_deleted_at_idx' },
      ],
    }
  );

  return SavedReportFilter;
};
