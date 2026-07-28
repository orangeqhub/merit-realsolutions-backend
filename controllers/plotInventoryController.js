'use strict';

const plotImportService = require('../services/plotInventory/plotImportService');
const layoutGenerationSaveService = require('../services/plotInventory/layoutGenerationSaveService');
const plotCreationService = require('../services/plotInventory/plotCreationService');

function mapPlotRecord(plot) {
  const [mapped] = plotCreationService.mapToClient([plot]);
  return mapped;
}

class PlotInventoryController {
  async bulkImport(req, res, next) {
    try {
      const result = await plotImportService.bulkImport({
        ...req.body,
        createdBy: req.user?.id || null,
      });

      return res.status(201).json({
        success: true,
        message: `${result.summary.imported} plots imported successfully.`,
        data: {
          plots: result.plots.map(mapPlotRecord),
          summary: result.summary,
          statistics: result.statistics,
          refresh: result.refresh,
        },
      });
    } catch (error) {
      return next(error);
    }
  }

  async saveGeneratedLayout(req, res, next) {
    try {
      const layoutId = req.params.layoutId || req.body.layoutId;
      const result = await layoutGenerationSaveService.saveGeneratedLayout({
        ...req.body,
        layoutId,
        createdBy: req.user?.id || null,
      });

      return res.status(201).json({
        success: true,
        message: `Layout saved with ${result.summary.plots} plots.`,
        data: result,
      });
    } catch (error) {
      return next(error);
    }
  }

  async getGeneratedLayout(req, res, next) {
    try {
      const result = await layoutGenerationSaveService.getGeneratedLayout(req.params.layoutId);
      if (!result) {
        return res.status(404).json({
          success: false,
          message: 'No saved generated layout found for this layout.',
        });
      }

      return res.json({
        success: true,
        data: result,
      });
    } catch (error) {
      return next(error);
    }
  }

  async getLayoutPlots(req, res, next) {
    try {
      const plots = await layoutGenerationSaveService.getGeneratedLayout(req.params.layoutId);
      if (!plots) {
        return res.json({ success: true, data: { plots: [] } });
      }

      return res.json({
        success: true,
        data: {
          plots: plots.plots.map((plot) => mapPlotRecord(plot)),
        },
      });
    } catch (error) {
      return next(error);
    }
  }

  async upsertLayoutProfile(req, res, next) {
    try {
      const { ensureLayoutConfiguration } = require('../services/plotInventory/layoutPublicSupport');
      const layoutDtoMapper = require('../services/plotInventory/layoutDtoMapper');
      const layoutId = req.params.layoutId || req.body.layoutId;
      const body = req.body || {};

      const asNumberOrNull = (value) => {
        if (value === undefined || value === null || value === '') return undefined;
        const n = Number(value);
        return Number.isFinite(n) ? n : undefined;
      };

      const profileFields = {
        layoutType: body.layoutType,
        layoutCode: body.layoutCode ?? body.code,
        layoutNumber: body.layoutNumber ?? body.phase,
        displayOrder: asNumberOrNull(body.displayOrder),
        description: body.description,
        canvasWidth: asNumberOrNull(body.canvasWidth),
        canvasHeight: asNumberOrNull(body.canvasHeight),
        defaultZoom: asNumberOrNull(body.defaultZoom),
        minZoom: asNumberOrNull(body.minZoom),
        maxZoom: asNumberOrNull(body.maxZoom),
        coordinateSystem: body.coordinateSystem,
        rotation: asNumberOrNull(body.rotation),
        scale: asNumberOrNull(body.scale),
        engineMode: body.engineMode,
        lifecycleStatus: body.lifecycleStatus,
        version: asNumberOrNull(body.version),
        revision: asNumberOrNull(body.revision),
        parentLayoutRef: body.parentLayoutRef,
        createdFrom: body.createdFrom,
      };

      // Drop undefined keys so dual-write does not overwrite with undefined.
      Object.keys(profileFields).forEach((key) => {
        if (profileFields[key] === undefined) delete profileFields[key];
      });

      const row = await ensureLayoutConfiguration({
        layoutId,
        layoutName: body.layoutName || body.name,
        ventureId: body.ventureId,
        ventureName: body.ventureName,
        configuration: {
          source: body.source || 'admin',
          phase: body.layoutNumber || body.phase || 'Phase 1',
          description: body.description,
        },
        media: {
          banner: body.banner,
          thumbnail: body.thumbnail,
          layoutPlan: body.layoutPlan,
          masterPlan: body.masterPlan,
          gallery: body.gallery || [],
        },
        amenities: body.amenities || null,
        specifications: body.specifications || null,
        userId: req.user?.id || null,
        profileFields,
      });

      if (body.ventureId) {
        const ventureCatalogService = require('../services/ventureCatalogService');
        await ventureCatalogService.syncFromInventory({
          ventureRef: body.ventureId,
          ventureName: body.ventureName,
        });
      }

      return res.json({
        success: true,
        message: 'Layout profile synced.',
        data: layoutDtoMapper.toAdminLayoutDto(row),
      });
    } catch (error) {
      return next(error);
    }
  }
}

module.exports = new PlotInventoryController();
