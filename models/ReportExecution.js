'use strict';

const { Model } = require('sequelize');
const {
  EXECUTION_STATUSES,
  DEFAULT_EXECUTION_STATUS,
} = require('../constants/reportsModule');

module.exports = (sequelize, DataTypes) => {
  class ReportExecution extends Model {
    static associate(models) {
      if (models.ReportDefinition) {
        ReportExecution.belongsTo(models.ReportDefinition, {
          foreignKey: 'reportDefinitionId',
          as: 'reportDefinition',
        });
      }
      if (models.ReportExport) {
        ReportExecution.hasMany(models.ReportExport, {
          foreignKey: 'executionId',
          as: 'exports',
        });
      }
      if (models.User) {
        ReportExecution.belongsTo(models.User, {
          foreignKey: 'requestedBy',
          as: 'requester',
          constraints: false,
        });
        ReportExecution.belongsTo(models.User, {
          foreignKey: 'createdBy',
          as: 'creator',
          constraints: false,
        });
        ReportExecution.belongsTo(models.User, {
          foreignKey: 'updatedBy',
          as: 'updater',
          constraints: false,
        });
      }
    }
  }

  ReportExecution.init(
    {
      id: {
        type: DataTypes.UUID,
        defaultValue: DataTypes.UUIDV4,
        primaryKey: true,
        allowNull: false,
      },
      executionRef: {
        type: DataTypes.STRING(64),
        allowNull: false,
        unique: true,
      },
      reportDefinitionId: {
        type: DataTypes.UUID,
        allowNull: false,
      },
      requestedBy: DataTypes.INTEGER,
      executionStatus: {
        type: DataTypes.ENUM(...EXECUTION_STATUSES),
        allowNull: false,
        defaultValue: DEFAULT_EXECUTION_STATUS,
      },
      startedAt: DataTypes.DATE,
      completedAt: DataTypes.DATE,
      durationMs: DataTypes.INTEGER,
      filtersApplied: {
        type: DataTypes.JSONB,
        allowNull: false,
        defaultValue: {},
      },
      resultSummary: {
        type: DataTypes.JSONB,
        allowNull: false,
        defaultValue: {},
      },
      requestId: DataTypes.STRING(128),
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
      modelName: 'ReportExecution',
      tableName: 'report_executions',
      paranoid: true,
      indexes: [
        { fields: ['executionRef'], name: 'report_executions_execution_ref_idx' },
        { fields: ['reportDefinitionId'], name: 'report_executions_report_definition_id_idx' },
        { fields: ['executionStatus'], name: 'report_executions_execution_status_idx' },
        { fields: ['requestId'], name: 'report_executions_request_id_idx' },
        { fields: ['requestedBy'], name: 'report_executions_requested_by_idx' },
        { fields: ['startedAt'], name: 'report_executions_started_at_idx' },
        { fields: ['deletedAt'], name: 'report_executions_deleted_at_idx' },
      ],
    }
  );

  ReportExecution.STATUSES = EXECUTION_STATUSES;

  return ReportExecution;
};
