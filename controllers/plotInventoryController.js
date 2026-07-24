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
}

module.exports = new PlotInventoryController();
