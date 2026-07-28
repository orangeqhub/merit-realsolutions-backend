'use strict';

const { Model } = require('sequelize');

module.exports = (sequelize, DataTypes) => {
  class DashboardSummary extends Model {
    static associate(models) {
      // Independent aggregate — no required FKs to other report tables.
      if (models.User) {
        DashboardSummary.belongsTo(models.User, {
          foreignKey: 'createdBy',
          as: 'creator',
          constraints: false,
        });
        DashboardSummary.belongsTo(models.User, {
          foreignKey: 'updatedBy',
          as: 'updater',
          constraints: false,
        });
      }
    }
  }

  DashboardSummary.init(
    {
      id: {
        type: DataTypes.UUID,
        defaultValue: DataTypes.UUIDV4,
        primaryKey: true,
        allowNull: false,
      },
      dashboardRef: {
        type: DataTypes.STRING(64),
        allowNull: false,
        unique: true,
      },
      dashboardName: {
        type: DataTypes.STRING(255),
        allowNull: false,
      },
      widgetDefinitions: {
        type: DataTypes.JSONB,
        allowNull: false,
        defaultValue: [],
      },
      layoutConfig: {
        type: DataTypes.JSONB,
        allowNull: false,
        defaultValue: {},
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
      modelName: 'DashboardSummary',
      tableName: 'dashboard_summaries',
      paranoid: true,
      indexes: [
        { fields: ['dashboardRef'], name: 'dashboard_summaries_dashboard_ref_idx' },
        { fields: ['deletedAt'], name: 'dashboard_summaries_deleted_at_idx' },
      ],
    }
  );

  return DashboardSummary;
};
