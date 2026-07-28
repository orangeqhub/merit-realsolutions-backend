'use strict';

const { Model } = require('sequelize');
const {
  EXPORT_STATUSES,
  EXPORT_FORMATS,
  DEFAULT_EXPORT_STATUS,
  DEFAULT_EXPORT_FORMAT,
} = require('../constants/reportsModule');

module.exports = (sequelize, DataTypes) => {
  class ReportExport extends Model {
    static associate(models) {
      if (models.ReportExecution) {
        ReportExport.belongsTo(models.ReportExecution, {
          foreignKey: 'executionId',
          as: 'execution',
        });
      }
      if (models.User) {
        ReportExport.belongsTo(models.User, {
          foreignKey: 'requestedBy',
          as: 'requester',
          constraints: false,
        });
        ReportExport.belongsTo(models.User, {
          foreignKey: 'createdBy',
          as: 'creator',
          constraints: false,
        });
        ReportExport.belongsTo(models.User, {
          foreignKey: 'updatedBy',
          as: 'updater',
          constraints: false,
        });
      }
    }
  }

  ReportExport.init(
    {
      id: {
        type: DataTypes.UUID,
        defaultValue: DataTypes.UUIDV4,
        primaryKey: true,
        allowNull: false,
      },
      exportRef: {
        type: DataTypes.STRING(64),
        allowNull: false,
        unique: true,
      },
      executionId: {
        type: DataTypes.UUID,
        allowNull: false,
      },
      exportFormat: {
        type: DataTypes.ENUM(...EXPORT_FORMATS),
        allowNull: false,
        defaultValue: DEFAULT_EXPORT_FORMAT,
      },
      exportStatus: {
        type: DataTypes.ENUM(...EXPORT_STATUSES),
        allowNull: false,
        defaultValue: DEFAULT_EXPORT_STATUS,
      },
      fileName: DataTypes.STRING(512),
      requestedBy: DataTypes.INTEGER,
      expiresAt: DataTypes.DATE,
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
      modelName: 'ReportExport',
      tableName: 'report_exports',
      paranoid: true,
      indexes: [
        { fields: ['exportRef'], name: 'report_exports_export_ref_idx' },
        { fields: ['executionId'], name: 'report_exports_execution_id_idx' },
        { fields: ['exportStatus'], name: 'report_exports_export_status_idx' },
        { fields: ['exportFormat'], name: 'report_exports_export_format_idx' },
        { fields: ['requestedBy'], name: 'report_exports_requested_by_idx' },
        { fields: ['expiresAt'], name: 'report_exports_expires_at_idx' },
        { fields: ['deletedAt'], name: 'report_exports_deleted_at_idx' },
      ],
    }
  );

  ReportExport.STATUSES = EXPORT_STATUSES;
  ReportExport.FORMATS = EXPORT_FORMATS;

  return ReportExport;
};
