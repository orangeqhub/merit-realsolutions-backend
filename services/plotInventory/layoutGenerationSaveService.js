'use strict';

const {
  sequelize,
  PlotInventoryPlot,
  PlotLayoutConfiguration,
  PlotLayoutBlock,
  PlotLayoutRoad,
  PlotLayoutAmenity,
} = require('../../models');
const layoutConfigSaveService = require('./layoutConfigSaveService');
const layoutValidationService = require('./layoutValidationService');
const layoutLockService = require('./layoutLockService');
const layoutDtoMapper = require('./layoutDtoMapper');
const blockSaveService = require('./blockSaveService');
const roadSaveService = require('./roadSaveService');
const amenitySaveService = require('./amenitySaveService');
const plotSaveService = require('./plotSaveService');
const plotCreationService = require('./plotCreationService');
const mapRefreshService = require('./mapRefreshService');

class LayoutGenerationSaveService {
  async saveGeneratedLayout(payload = {}) {
    const {
      layoutId,
      layoutName,
      ventureId,
      ventureName,
      configuration = {},
      plots = [],
      roads = [],
      amenities = [],
      blockLabels = [],
      createdBy = null,
    } = payload;

    const { layoutRef } = layoutValidationService.validateSaveGeneratedPayload({
      layoutId,
      plots,
    });

    // Persist auto-lock from sales state, then block destructive regenerate.
    await layoutLockService.syncAutoLockFromSales(layoutRef, { userId: createdBy });
    await layoutLockService.assertDestructiveAllowed(layoutRef, 'save_generated');

    const transaction = await sequelize.transaction();

    try {
      await PlotInventoryPlot.destroy({ where: { layoutRef: layoutId }, transaction });
      await PlotLayoutBlock.destroy({ where: { layoutRef: layoutId }, transaction });
      await PlotLayoutRoad.destroy({ where: { layoutRef: layoutId }, transaction });
      await PlotLayoutAmenity.destroy({ where: { layoutRef: layoutId }, transaction });

      const existingConfig = await PlotLayoutConfiguration.findOne({
        where: { layoutRef: layoutId },
        transaction,
      });
      const existingPlain = existingConfig
        ? existingConfig.get({ plain: true })
        : null;

      const nextConfiguration = {
        ...(configuration || {}),
        source: configuration?.source || 'generator',
        media: {
          banner: payload.layout?.banner || payload.banner || configuration?.media?.banner || null,
          thumbnail: payload.layout?.thumbnail || payload.thumbnail || configuration?.media?.thumbnail || null,
          layoutPlan: payload.layout?.layoutPlan || payload.layoutPlan || configuration?.media?.layoutPlan || null,
          masterPlan: payload.layout?.masterPlan || payload.masterPlan || configuration?.media?.masterPlan || null,
          gallery: Array.isArray(payload.layout?.gallery)
            ? payload.layout.gallery
            : (Array.isArray(configuration?.media?.gallery) ? configuration.media.gallery : []),
        },
        amenities: payload.layout?.amenities || configuration?.amenities || null,
        specifications: payload.layout?.specifications || configuration?.specifications || null,
      };

      const generationConfig = configuration?.generationConfig
        || configuration?.generation
        || payload.generationConfig
        || undefined;

      const configPayload = layoutConfigSaveService.buildConfigurationRecord({
        layoutRef: layoutId,
        layoutName,
        ventureRef: ventureId,
        ventureName,
        configuration: nextConfiguration,
        userId: createdBy,
        existing: existingPlain,
        operation: 'generate',
        generationConfig,
        createdFrom: 'GENERATOR',
      });

      if (existingConfig) {
        await existingConfig.update(configPayload, { transaction });
      } else {
        await PlotLayoutConfiguration.create(configPayload, { transaction });
      }

      const blockRecords = blockSaveService.buildRecords({ layoutRef: layoutId, blockLabels });
      const roadRecords = roadSaveService.buildRecords({ layoutRef: layoutId, roads });
      const amenityRecords = amenitySaveService.buildRecords({ layoutRef: layoutId, amenities });
      const createdBlocks = blockRecords.length
        ? await PlotLayoutBlock.bulkCreate(blockRecords, { transaction })
        : [];
      const createdRoads = roadRecords.length
        ? await PlotLayoutRoad.bulkCreate(roadRecords, { transaction })
        : [];
      const createdAmenities = amenityRecords.length
        ? await PlotLayoutAmenity.bulkCreate(amenityRecords, { transaction })
        : [];

      const plotResult = await plotCreationService.createPlots({
        layoutId,
        layoutName,
        ventureId,
        ventureName,
        plots,
        source: plotCreationService.SOURCES.GENERATOR,
        mode: plotCreationService.MODES.APPEND,
        createdBy,
        transaction,
        validateExisting: false,
      });

      if (ventureId) {
        const ventureCatalogService = require('../ventureCatalogService');
        const venture = payload.venture && typeof payload.venture === 'object'
          ? payload.venture
          : null;

        if (venture) {
          await ventureCatalogService.upsertFromAdmin({
            ...venture,
            id: ventureId,
            name: ventureName || venture.name,
          }, { transaction });
        } else {
          await ventureCatalogService.syncFromInventory({
            ventureRef: ventureId,
            ventureName,
            transaction,
          });
        }
      }

      await transaction.commit();

      const summary = {
        blocks: createdBlocks.length,
        roads: createdRoads.length,
        amenities: createdAmenities.length,
        plots: plotResult.plots.length,
        previewObjects:
          createdBlocks.length +
          createdRoads.length +
          createdAmenities.length +
          plotResult.plots.length,
        statistics: plotResult.statistics,
      };

      const savedConfig = await PlotLayoutConfiguration.findOne({
        where: { layoutRef: layoutId },
      });

      return layoutDtoMapper.withAdminLayoutV2({
        configuration: configPayload.configuration,
        blocks: blockSaveService.mapToClient(createdBlocks),
        roads: roadSaveService.mapToClient(createdRoads),
        amenities: amenitySaveService.mapToClient(createdAmenities),
        plots: plotResult.clientPlots,
        summary,
        refresh: mapRefreshService.buildRefreshPayload({
          layoutId,
          ventureId,
          summary,
        }),
      }, savedConfig || configPayload);
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  }

  async getGeneratedLayout(layoutId) {
    const layoutRef = layoutValidationService.requireLayoutRef(layoutId);

    const configuration = await PlotLayoutConfiguration.findOne({
      where: { layoutRef },
    });

    if (!configuration) {
      return null;
    }

    const plain = configuration.get({ plain: true });
    const runtime = layoutConfigSaveService.resolveRuntimeConfig(plain);

    const [blocks, roads, amenities, plots] = await Promise.all([
      PlotLayoutBlock.findAll({
        where: { layoutRef },
        order: [['sortOrder', 'ASC']],
      }),
      PlotLayoutRoad.findAll({ where: { layoutRef } }),
      PlotLayoutAmenity.findAll({ where: { layoutRef } }),
      PlotInventoryPlot.findAll({ where: { layoutRef } }),
    ]);

    return layoutDtoMapper.withAdminLayoutV2({
      // Same response key as before — resolved via modular/legacy fallback.
      configuration: runtime.configuration,
      layoutId: layoutRef,
      layoutName: configuration.layoutName,
      ventureId: configuration.ventureRef,
      ventureName: configuration.ventureName,
      blocks: blockSaveService.mapToClient(blocks),
      roads: roadSaveService.mapToClient(roads),
      amenities: amenitySaveService.mapToClient(amenities),
      plots: plotSaveService.mapToClient(plots),
      summary: {
        blocks: blocks.length,
        roads: roads.length,
        amenities: amenities.length,
        plots: plots.length,
        previewObjects: blocks.length + roads.length + amenities.length + plots.length,
      },
    }, plain);
  }
}

module.exports = new LayoutGenerationSaveService();
