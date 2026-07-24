'use strict';

const {
  PlotInventoryPlot,
  PlotLayoutConfiguration,
  CompanyVenture,
} = require('../../models');
const layoutGenerationSaveService = require('./layoutGenerationSaveService');
const layoutStatisticsService = require('./layoutStatisticsService');

function mapLayoutSummary(config, stats) {
  const plain = config.get ? config.get({ plain: true }) : config;
  return {
    id: plain.layoutRef,
    layoutId: plain.layoutRef,
    name: plain.layoutName || plain.layoutRef,
    ventureId: plain.ventureRef,
    ventureName: plain.ventureName,
    totalAreaSqYards: stats.totalAreaSqYards,
    statistics: stats,
    stats: {
      total: stats.totalPlots,
      available: stats.available,
      reserved: stats.reserved,
      booked: stats.booked,
      sold: stats.sold,
      blocked: stats.blocked,
    },
  };
}

class PlotInventoryPublicService {
  async assertActiveVenture(ventureRef) {
    const venture = await CompanyVenture.findOne({
      where: { refId: ventureRef, isActive: true },
    });
    if (!venture) {
      const error = new Error('Venture not found');
      error.status = 404;
      throw error;
    }
    return venture;
  }

  async listLayoutsByVenture(ventureRef) {
    await this.assertActiveVenture(ventureRef);

    const configs = await PlotLayoutConfiguration.findAll({
      where: { ventureRef },
      order: [['layoutName', 'ASC']],
    });

    const layouts = await Promise.all(
      configs.map(async (config) => {
        const plain = config.get({ plain: true });
        const plots = await PlotInventoryPlot.findAll({
          where: { layoutRef: plain.layoutRef },
          attributes: ['status', 'areaSqYards', 'totalPrice'],
        });
        const plainPlots = plots.map((plot) => plot.get({ plain: true }));
        const stats = layoutStatisticsService.computeFromPlots(plainPlots);
        return mapLayoutSummary(config, stats);
      })
    );

    return layouts.filter((layout) => layout.stats.total > 0);
  }

  async getLayoutDetail(layoutId) {
    const config = await PlotLayoutConfiguration.findOne({
      where: { layoutRef: layoutId },
    });

    if (!config) {
      const error = new Error('Layout not found');
      error.status = 404;
      throw error;
    }

    const plainConfig = config.get({ plain: true });
    await this.assertActiveVenture(plainConfig.ventureRef);

    const layout = await layoutGenerationSaveService.getGeneratedLayout(layoutId);
    if (!layout) {
      const error = new Error('Layout not found');
      error.status = 404;
      throw error;
    }

    const stats = layoutStatisticsService.computeFromPlots(layout.plots || []);

    return {
      layoutId: layout.layoutId,
      id: layout.layoutId,
      name: layout.layoutName,
      ventureId: layout.ventureId,
      ventureName: layout.ventureName,
      configuration: layout.configuration,
      blocks: layout.blocks,
      roads: layout.roads,
      amenities: layout.amenities,
      plots: layout.plots,
      summary: layout.summary,
      statistics: stats,
      stats: {
        total: stats.totalPlots,
        available: stats.available,
        reserved: stats.reserved,
        booked: stats.booked,
        sold: stats.sold,
        blocked: stats.blocked,
      },
      totalAreaSqYards: stats.totalAreaSqYards,
    };
  }
}

module.exports = new PlotInventoryPublicService();
