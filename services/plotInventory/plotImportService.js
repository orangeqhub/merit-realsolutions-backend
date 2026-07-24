'use strict';

const plotCreationService = require('./plotCreationService');

class PlotImportService {
  async bulkImport(payload = {}) {
    const {
      layoutId,
      layoutName,
      ventureId,
      ventureName,
      rows = [],
      createdBy = null,
    } = payload;

    const result = await plotCreationService.createPlots({
      layoutId,
      layoutName,
      ventureId,
      ventureName,
      plots: rows,
      source: plotCreationService.SOURCES.EXCEL,
      mode: plotCreationService.MODES.APPEND,
      createdBy,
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
        });
      } else {
        await ventureCatalogService.syncFromInventory({
          ventureRef: ventureId,
          ventureName,
        });
      }
    }

    return {
      plots: result.plots,
      summary: result.summary,
      statistics: result.statistics,
      refresh: result.refresh,
    };
  }
}

module.exports = new PlotImportService();
