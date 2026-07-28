'use strict';

const { Model } = require('sequelize');
const {
  REPORT_CATEGORIES,
  REPORT_TYPES,
  DEFAULT_REPORT_CATEGORY,
  DEFAULT_REPORT_TYPE,
} = require('../constants/reportsModule');

module.exports = (sequelize, DataTypes) => {
  class ReportDefinition extends Model {
    static associate(models) {
      if (models.SavedReportFilter) {
        ReportDefinition.hasMany(models.SavedReportFilter, {
          foreignKey: 'reportDefinitionId',
          as: 'savedFilters',
        });
      }
      if (models.ReportExecution) {
        ReportDefinition.hasMany(models.ReportExecution, {
          foreignKey: 'reportDefinitionId',
          as: 'executions',
        });
      }
      if (models.User) {
        ReportDefinition.belongsTo(models.User, {
          foreignKey: 'createdBy',
          as: 'creator',
          constraints: false,
        });
        ReportDefinition.belongsTo(models.User, {
          foreignKey: 'updatedBy',
          as: 'updater',
          constraints: false,
        });
      }
    }
  }

  ReportDefinition.init(
    {
      id: {
        type: DataTypes.UUID,
        defaultValue: DataTypes.UUIDV4,
        primaryKey: true,
        allowNull: false,
      },
      reportRef: {
        type: DataTypes.STRING(64),
        allowNull: false,
        unique: true,
      },
      reportCode: {
        type: DataTypes.STRING(64),
        allowNull: false,
      },
      reportName: {
        type: DataTypes.STRING(255),
        allowNull: false,
      },
      category: {
        type: DataTypes.ENUM(...REPORT_CATEGORIES),
        allowNull: false,
        defaultValue: DEFAULT_REPORT_CATEGORY,
      },
      description: DataTypes.TEXT,
      reportType: {
        type: DataTypes.ENUM(...REPORT_TYPES),
        allowNull: false,
        defaultValue: DEFAULT_REPORT_TYPE,
      },
      supportedFilters: {
        type: DataTypes.JSONB,
        allowNull: false,
        defaultValue: [],
      },
      supportedColumns: {
        type: DataTypes.JSONB,
        allowNull: false,
        defaultValue: [],
      },
      defaultSort: DataTypes.STRING(128),
      cacheTtlSeconds: {
        type: DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 0,
      },
      isExportable: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: true,
      },
      isSchedulable: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: false,
      },
      isActive: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: true,
      },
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
      modelName: 'ReportDefinition',
      tableName: 'report_definitions',
      paranoid: true,
      indexes: [
        { fields: ['reportRef'], name: 'report_definitions_report_ref_idx' },
        { fields: ['reportCode'], name: 'report_definitions_report_code_idx' },
        { fields: ['category'], name: 'report_definitions_category_idx' },
        { fields: ['reportType'], name: 'report_definitions_report_type_idx' },
        { fields: ['isActive'], name: 'report_definitions_is_active_idx' },
        { fields: ['deletedAt'], name: 'report_definitions_deleted_at_idx' },
      ],
    }
  );

  ReportDefinition.CATEGORIES = REPORT_CATEGORIES;
  ReportDefinition.TYPES = REPORT_TYPES;

  return ReportDefinition;
};
