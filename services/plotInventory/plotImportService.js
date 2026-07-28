'use strict';

const plotCreationService = require('./plotCreationService');
const { ensureLayoutConfiguration } = require('./layoutPublicSupport');

class PlotImportService {
  async bulkImport(payload = {}) {
    const {
      layoutId,
      layoutName,
      ventureId,
      ventureName,
      rows = [],
      createdBy = null,
      layout = null,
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

    const media = layout && typeof layout === 'object'
      ? {
          banner: layout.banner || layout.thumbnail || null,
          thumbnail: layout.thumbnail || layout.banner || null,
          layoutPlan: layout.layoutPlan || null,
          masterPlan: layout.masterPlan || null,
          gallery: Array.isArray(layout.gallery) ? layout.gallery : [],
        }
      : null;

    await ensureLayoutConfiguration({
      layoutId,
      layoutName,
      ventureId,
      ventureName,
      configuration: {
        source: 'excel',
        phase: layout?.phase || 'Phase 1',
      },
      media,
      amenities: layout?.amenities || null,
      specifications: layout?.specifications || null,
      userId: createdBy,
      operation: 'import',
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
