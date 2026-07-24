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

    if (!layoutId) {
      const error = new Error('layoutId is required');
      error.status = 400;
      throw error;
    }

    if (!Array.isArray(plots) || !plots.length) {
      const error = new Error('At least one generated plot is required');
      error.status = 400;
      throw error;
    }

    const transaction = await sequelize.transaction();

    try {
      await PlotInventoryPlot.destroy({ where: { layoutRef: layoutId }, transaction });
      await PlotLayoutBlock.destroy({ where: { layoutRef: layoutId }, transaction });
      await PlotLayoutRoad.destroy({ where: { layoutRef: layoutId }, transaction });
      await PlotLayoutAmenity.destroy({ where: { layoutRef: layoutId }, transaction });

      const configPayload = layoutConfigSaveService.buildConfigurationRecord({
        layoutRef: layoutId,
        layoutName,
        ventureRef: ventureId,
        ventureName,
        configuration,
        userId: createdBy,
      });

      const existingConfig = await PlotLayoutConfiguration.findOne({
        where: { layoutRef: layoutId },
        transaction,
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

      return {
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
      };
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  }

  async getGeneratedLayout(layoutId) {
    if (!layoutId) {
      const error = new Error('layoutId is required');
      error.status = 400;
      throw error;
    }

    const configuration = await PlotLayoutConfiguration.findOne({
      where: { layoutRef: layoutId },
    });

    if (!configuration) {
      return null;
    }

    const [blocks, roads, amenities, plots] = await Promise.all([
      PlotLayoutBlock.findAll({
        where: { layoutRef: layoutId },
        order: [['sortOrder', 'ASC']],
      }),
      PlotLayoutRoad.findAll({ where: { layoutRef: layoutId } }),
      PlotLayoutAmenity.findAll({ where: { layoutRef: layoutId } }),
      PlotInventoryPlot.findAll({ where: { layoutRef: layoutId } }),
    ]);

    return {
      configuration: configuration.configuration,
      layoutId,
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
    };
  }
}

module.exports = new LayoutGenerationSaveService();
