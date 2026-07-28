'use strict';

/**
 * Phase 2 Layout module — additive columns only.
 * Does not drop or alter the existing `configuration` JSONB column.
 * Uses VARCHAR status fields (not PG ENUMs) for Hostinger-safe migrations.
 */
module.exports = {
  async up(queryInterface, Sequelize) {
    const table = 'plot_layout_configurations';
    const desc = await queryInterface.describeTable(table).catch(() => null);
    if (!desc) return;

    const add = async (column, definition) => {
      if (desc[column]) return;
      await queryInterface.addColumn(table, column, definition);
      desc[column] = true;
    };

    // General identity / classification
    await add('layoutCode', { type: Sequelize.STRING(64), allowNull: true });
    await add('layoutNumber', { type: Sequelize.STRING(64), allowNull: true });
    await add('layoutType', {
      type: Sequelize.STRING(32),
      allowNull: true,
      defaultValue: 'CUSTOM',
    });
    await add('description', { type: Sequelize.TEXT, allowNull: true });
    await add('displayOrder', {
      type: Sequelize.INTEGER,
      allowNull: true,
      defaultValue: 0,
    });
    // Nullable: soft-map existing rows to PUBLISHED; app sets DRAFT on new creates later.
    await add('lifecycleStatus', {
      type: Sequelize.STRING(32),
      allowNull: true,
    });

    // Versioning
    await add('version', {
      type: Sequelize.INTEGER,
      allowNull: true,
      defaultValue: 1,
    });
    await add('revision', {
      type: Sequelize.INTEGER,
      allowNull: true,
      defaultValue: 0,
    });
    await add('parentLayoutRef', { type: Sequelize.STRING(128), allowNull: true });
    await add('createdFrom', {
      type: Sequelize.STRING(32),
      allowNull: true,
      defaultValue: 'MANUAL',
    });

    // Locking
    await add('isLocked', {
      type: Sequelize.BOOLEAN,
      allowNull: true,
      defaultValue: false,
    });
    await add('lockedAt', { type: Sequelize.DATE, allowNull: true });
    await add('lockedReason', { type: Sequelize.STRING(255), allowNull: true });
    await add('lockedBy', { type: Sequelize.INTEGER, allowNull: true });

    // Canvas / future SVG readiness (Leaflet remains default)
    await add('canvasWidth', { type: Sequelize.INTEGER, allowNull: true });
    await add('canvasHeight', { type: Sequelize.INTEGER, allowNull: true });
    await add('defaultZoom', { type: Sequelize.DECIMAL(8, 4), allowNull: true });
    await add('minZoom', { type: Sequelize.DECIMAL(8, 4), allowNull: true });
    await add('maxZoom', { type: Sequelize.DECIMAL(8, 4), allowNull: true });
    await add('backgroundType', {
      type: Sequelize.STRING(32),
      allowNull: true,
      defaultValue: 'NONE',
    });
    await add('backgroundFile', { type: Sequelize.STRING(512), allowNull: true });
    await add('thumbnail', { type: Sequelize.STRING(512), allowNull: true });
    await add('northDirection', { type: Sequelize.DECIMAL(8, 4), allowNull: true });
    await add('coordinateSystem', {
      type: Sequelize.STRING(64),
      allowNull: true,
      defaultValue: 'WGS84',
    });
    await add('rotation', { type: Sequelize.DECIMAL(10, 4), allowNull: true, defaultValue: 0 });
    await add('scale', { type: Sequelize.DECIMAL(16, 6), allowNull: true });
    await add('viewport', { type: Sequelize.JSONB, allowNull: true, defaultValue: null });
    await add('layers', { type: Sequelize.JSONB, allowNull: true, defaultValue: null });
    await add('backgrounds', { type: Sequelize.JSONB, allowNull: true, defaultValue: null });

    // Rendering engine
    await add('engineMode', {
      type: Sequelize.STRING(32),
      allowNull: true,
      defaultValue: 'LEAFLET',
    });

    // Modular configuration sections
    await add('generationConfig', { type: Sequelize.JSONB, allowNull: true, defaultValue: null });
    await add('renderConfig', { type: Sequelize.JSONB, allowNull: true, defaultValue: null });
    await add('editorConfig', { type: Sequelize.JSONB, allowNull: true, defaultValue: null });
    await add('legacyConfig', { type: Sequelize.JSONB, allowNull: true, defaultValue: null });

    // Typed file columns (URLs)
    await add('masterPlanPdf', { type: Sequelize.STRING(512), allowNull: true });
    await add('masterPlanImage', { type: Sequelize.STRING(512), allowNull: true });
    await add('websiteImage', { type: Sequelize.STRING(512), allowNull: true });
    await add('svgFile', { type: Sequelize.STRING(512), allowNull: true });
    await add('cadExport', { type: Sequelize.STRING(512), allowNull: true });

    // Extended audit
    await add('approvedBy', { type: Sequelize.INTEGER, allowNull: true });
    await add('approvedAt', { type: Sequelize.DATE, allowNull: true });
    await add('lastGeneratedBy', { type: Sequelize.INTEGER, allowNull: true });
    await add('lastGeneratedAt', { type: Sequelize.DATE, allowNull: true });
    await add('lastPublishedBy', { type: Sequelize.INTEGER, allowNull: true });
    await add('lastPublishedAt', { type: Sequelize.DATE, allowNull: true });

    await queryInterface.sequelize.query(`
      CREATE INDEX IF NOT EXISTS plot_layout_cfg_venture_display_idx
        ON plot_layout_configurations ("ventureRef", "displayOrder");
      CREATE INDEX IF NOT EXISTS plot_layout_cfg_lifecycle_idx
        ON plot_layout_configurations ("lifecycleStatus");
      CREATE INDEX IF NOT EXISTS plot_layout_cfg_parent_idx
        ON plot_layout_configurations ("parentLayoutRef");
      CREATE INDEX IF NOT EXISTS plot_layout_cfg_locked_idx
        ON plot_layout_configurations ("isLocked");
      CREATE INDEX IF NOT EXISTS plot_layout_cfg_engine_idx
        ON plot_layout_configurations ("engineMode");
    `);

    // Soft-map existing layouts once (migration runs once). Preserve website visibility.
    await queryInterface.sequelize.query(`
      UPDATE plot_layout_configurations
      SET
        "legacyConfig" = COALESCE("legacyConfig", configuration),
        "engineMode" = COALESCE(NULLIF("engineMode", ''), 'LEAFLET'),
        "coordinateSystem" = COALESCE(NULLIF("coordinateSystem", ''), 'WGS84'),
        "backgroundType" = COALESCE(NULLIF("backgroundType", ''), 'NONE'),
        "createdFrom" = COALESCE(NULLIF("createdFrom", ''), 'MANUAL'),
        version = COALESCE(version, 1),
        revision = COALESCE(revision, 0),
        "displayOrder" = COALESCE("displayOrder", 0),
        "isLocked" = COALESCE("isLocked", false),
        "layoutNumber" = COALESCE(
          NULLIF("layoutNumber", ''),
          NULLIF(configuration->>'phase', '')
        ),
        "layoutType" = COALESCE(
          NULLIF("layoutType", ''),
          CASE
            WHEN NULLIF(configuration->>'phase', '') IS NOT NULL THEN 'PHASE'
            ELSE 'CUSTOM'
          END
        ),
        thumbnail = COALESCE(
          NULLIF(thumbnail, ''),
          NULLIF(configuration->'media'->>'thumbnail', ''),
          NULLIF(configuration->'media'->>'banner', '')
        ),
        "websiteImage" = COALESCE(
          NULLIF("websiteImage", ''),
          NULLIF(configuration->'media'->>'banner', '')
        ),
        "masterPlanImage" = COALESCE(
          NULLIF("masterPlanImage", ''),
          NULLIF(configuration->'media'->>'masterPlan', ''),
          NULLIF(configuration->'media'->>'layoutPlan', '')
        ),
        "lifecycleStatus" = CASE
          WHEN "lifecycleStatus" IS NULL OR NULLIF("lifecycleStatus", '') IS NULL THEN 'PUBLISHED'
          WHEN "lifecycleStatus" = 'DRAFT' AND "approvedAt" IS NULL THEN 'PUBLISHED'
          ELSE "lifecycleStatus"
        END,
        "lastPublishedAt" = CASE
          WHEN "lifecycleStatus" IS NULL
            OR NULLIF("lifecycleStatus", '') IS NULL
            OR ("lifecycleStatus" = 'DRAFT' AND "approvedAt" IS NULL)
            OR "lifecycleStatus" IN ('PUBLISHED', 'ACTIVE')
            THEN COALESCE("lastPublishedAt", "updatedAt")
          ELSE "lastPublishedAt"
        END,
        "renderConfig" = COALESCE(
          "renderConfig",
          jsonb_build_object(
            'engineMode', 'LEAFLET',
            'showAmenities', true,
            'showLabels', true
          )
        )
    `);

    await queryInterface.sequelize.query(`
      UPDATE plot_layout_configurations plc
      SET
        "isLocked" = true,
        "lockedAt" = COALESCE(plc."lockedAt", NOW()),
        "lockedReason" = COALESCE(plc."lockedReason", 'AUTO_SALES_STATE')
      WHERE COALESCE(plc."isLocked", false) = false
        AND EXISTS (
          SELECT 1
          FROM plot_inventory_plots p
          WHERE p."layoutRef" = plc."layoutRef"
            AND p.status IN ('Reserved', 'Booked', 'Sold', 'Registered')
        )
    `).catch(() => undefined);
  },

  async down(queryInterface) {
    const table = 'plot_layout_configurations';
    const desc = await queryInterface.describeTable(table).catch(() => null);
    if (!desc) return;

    const columns = [
      'layoutCode', 'layoutNumber', 'layoutType', 'description', 'displayOrder', 'lifecycleStatus',
      'version', 'revision', 'parentLayoutRef', 'createdFrom',
      'isLocked', 'lockedAt', 'lockedReason', 'lockedBy',
      'canvasWidth', 'canvasHeight', 'defaultZoom', 'minZoom', 'maxZoom',
      'backgroundType', 'backgroundFile', 'thumbnail', 'northDirection', 'coordinateSystem',
      'rotation', 'scale', 'viewport', 'layers', 'backgrounds',
      'engineMode',
      'generationConfig', 'renderConfig', 'editorConfig', 'legacyConfig',
      'masterPlanPdf', 'masterPlanImage', 'websiteImage', 'svgFile', 'cadExport',
      'approvedBy', 'approvedAt', 'lastGeneratedBy', 'lastGeneratedAt',
      'lastPublishedBy', 'lastPublishedAt',
    ];

    for (const column of columns) {
      if (desc[column]) {
        // eslint-disable-next-line no-await-in-loop
        await queryInterface.removeColumn(table, column);
      }
    }
  },
};
