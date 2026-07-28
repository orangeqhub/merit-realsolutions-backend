'use strict';

const { Model } = require('sequelize');
const {
  DEFAULT_ENGINE_MODE,
  DEFAULT_LAYOUT_TYPE,
  DEFAULT_CREATED_FROM,
  DEFAULT_BACKGROUND_TYPE,
  DEFAULT_COORDINATE_SYSTEM,
} = require('../constants/layout');

module.exports = (sequelize, DataTypes) => {
  class PlotLayoutConfiguration extends Model {}

  PlotLayoutConfiguration.init(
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
        unique: true,
      },
      layoutName: DataTypes.STRING,
      ventureRef: DataTypes.STRING,
      ventureName: DataTypes.STRING,

      /** Legacy combined JSON blob — retained for backward compatibility. */
      configuration: {
        type: DataTypes.JSONB,
        allowNull: false,
        defaultValue: {},
      },

      // General / classification
      layoutCode: DataTypes.STRING(64),
      layoutNumber: DataTypes.STRING(64),
      layoutType: {
        type: DataTypes.STRING(32),
        allowNull: true,
        defaultValue: DEFAULT_LAYOUT_TYPE,
      },
      description: DataTypes.TEXT,
      displayOrder: {
        type: DataTypes.INTEGER,
        allowNull: true,
        defaultValue: 0,
      },
      lifecycleStatus: {
        type: DataTypes.STRING(32),
        allowNull: true,
      },

      // Versioning
      version: {
        type: DataTypes.INTEGER,
        allowNull: true,
        defaultValue: 1,
      },
      revision: {
        type: DataTypes.INTEGER,
        allowNull: true,
        defaultValue: 0,
      },
      parentLayoutRef: DataTypes.STRING(128),
      createdFrom: {
        type: DataTypes.STRING(32),
        allowNull: true,
        defaultValue: DEFAULT_CREATED_FROM,
      },

      // Locking
      isLocked: {
        type: DataTypes.BOOLEAN,
        allowNull: true,
        defaultValue: false,
      },
      lockedAt: DataTypes.DATE,
      lockedReason: DataTypes.STRING(255),
      lockedBy: DataTypes.INTEGER,

      // Canvas / future SVG readiness
      canvasWidth: DataTypes.INTEGER,
      canvasHeight: DataTypes.INTEGER,
      defaultZoom: DataTypes.DECIMAL(8, 4),
      minZoom: DataTypes.DECIMAL(8, 4),
      maxZoom: DataTypes.DECIMAL(8, 4),
      backgroundType: {
        type: DataTypes.STRING(32),
        allowNull: true,
        defaultValue: DEFAULT_BACKGROUND_TYPE,
      },
      backgroundFile: DataTypes.STRING(512),
      thumbnail: DataTypes.STRING(512),
      northDirection: DataTypes.DECIMAL(8, 4),
      coordinateSystem: {
        type: DataTypes.STRING(64),
        allowNull: true,
        defaultValue: DEFAULT_COORDINATE_SYSTEM,
      },
      rotation: {
        type: DataTypes.DECIMAL(10, 4),
        allowNull: true,
        defaultValue: 0,
      },
      scale: DataTypes.DECIMAL(16, 6),
      viewport: DataTypes.JSONB,
      layers: DataTypes.JSONB,
      backgrounds: DataTypes.JSONB,

      // Rendering engine
      engineMode: {
        type: DataTypes.STRING(32),
        allowNull: true,
        defaultValue: DEFAULT_ENGINE_MODE,
      },

      // Modular configuration sections
      generationConfig: DataTypes.JSONB,
      renderConfig: DataTypes.JSONB,
      editorConfig: DataTypes.JSONB,
      legacyConfig: DataTypes.JSONB,

      // Typed file URL columns
      masterPlanPdf: DataTypes.STRING(512),
      masterPlanImage: DataTypes.STRING(512),
      websiteImage: DataTypes.STRING(512),
      svgFile: DataTypes.STRING(512),
      cadExport: DataTypes.STRING(512),

      // Extended audit
      approvedBy: DataTypes.INTEGER,
      approvedAt: DataTypes.DATE,
      lastGeneratedBy: DataTypes.INTEGER,
      lastGeneratedAt: DataTypes.DATE,
      lastPublishedBy: DataTypes.INTEGER,
      lastPublishedAt: DataTypes.DATE,

      createdBy: DataTypes.INTEGER,
      updatedBy: DataTypes.INTEGER,
    },
    {
      sequelize,
      modelName: 'PlotLayoutConfiguration',
      tableName: 'plot_layout_configurations',
    }
  );

  return PlotLayoutConfiguration;
};
