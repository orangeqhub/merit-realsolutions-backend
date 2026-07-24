'use strict';

const plotCreationService = require('./plotCreationService');

class PlotSaveService {
  buildRecords(context = {}) {
    const normalized = plotCreationService.normalizePlotBatch(
      context.plots || [],
      plotCreationService.SOURCES.GENERATOR
    );
    return plotCreationService.buildDatabaseRecords(normalized, {
      layoutRef: context.layoutRef,
      layoutName: context.layoutName,
      ventureRef: context.ventureRef,
      ventureName: context.ventureName,
      createdBy: context.createdBy,
      baseIndex: context.baseIndex ?? 0,
      source: plotCreationService.SOURCES.GENERATOR,
    });
  }

  mapToClient(records = []) {
    return plotCreationService.mapToClient(records);
  }
}

module.exports = new PlotSaveService();
