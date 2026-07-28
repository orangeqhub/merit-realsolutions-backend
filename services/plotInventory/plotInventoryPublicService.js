'use strict';

const {
  PlotInventoryPlot,
  PlotLayoutConfiguration,
  CompanyVenture,
} = require('../../models');
const layoutGenerationSaveService = require('./layoutGenerationSaveService');
const layoutStatisticsService = require('./layoutStatisticsService');
const layoutConfigSaveService = require('./layoutConfigSaveService');
const layoutDtoMapper = require('./layoutDtoMapper');
const {
  resolveLayoutsForVenture,
  extractLayoutMarketing,
  ensureLayoutConfiguration,
} = require('./layoutPublicSupport');
const { isWebsiteVisibleLifecycle } = require('../../constants/layout');

function mapLayoutSummary(config, stats, marketing = {}) {
  const plain = config.get ? config.get({ plain: true }) : config;
  return layoutDtoMapper.withPublicLayoutV2({
    id: plain.layoutRef,
    layoutId: plain.layoutRef,
    name: plain.layoutName || plain.layoutRef,
    ventureId: plain.ventureRef,
    ventureName: plain.ventureName,
    image: marketing.image || null,
    banner: marketing.banner || null,
    thumbnail: marketing.thumbnail || null,
    gallery: marketing.gallery || [],
    layoutPlan: marketing.layoutPlan || null,
    masterPlan: marketing.masterPlan || null,
    amenityLabels: marketing.amenities || [],
    specifications: marketing.specifications || [],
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
  }, plain);
}

function isPubliclyVisibleLayout(plain = {}) {
  // Soft-map / older rows may lack lifecycleStatus — treat as visible for BC.
  if (plain.lifecycleStatus == null || plain.lifecycleStatus === '') return true;
  return isWebsiteVisibleLifecycle(plain.lifecycleStatus);
}

class PlotInventoryPublicService {
  /**
   * Prefer an active company_ventures row; otherwise allow inventory-backed ventures
   * that already have plots (so Excel imports still work before full admin sync).
   */
  async assertActiveVenture(ventureRef) {
    const venture = await CompanyVenture.findOne({
      where: { refId: ventureRef, isActive: true },
    });
    if (venture) return venture;

    const plotCount = await PlotInventoryPlot.count({ where: { ventureRef } });
    if (plotCount > 0) {
      return { refId: ventureRef, isActive: true, inventoryOnly: true };
    }

    const error = new Error('Venture not found');
    error.status = 404;
    throw error;
  }

  async listLayoutsByVenture(ventureRef) {
    await this.assertActiveVenture(ventureRef);

    const configs = await resolveLayoutsForVenture(ventureRef);

    const layouts = await Promise.all(
      configs.map(async (config) => {
        const plain = config.get ? config.get({ plain: true }) : config;
        if (!isPubliclyVisibleLayout(plain)) return null;
        const plots = await PlotInventoryPlot.findAll({
          where: { layoutRef: plain.layoutRef },
          attributes: ['status', 'areaSqYards', 'totalPrice'],
        });
        const plainPlots = plots.map((plot) => plot.get({ plain: true }));
        const stats = layoutStatisticsService.computeFromPlots(plainPlots);
        const marketing = extractLayoutMarketing(plain);
        return mapLayoutSummary(config, stats, marketing);
      })
    );

    // Return website-visible layout configs — plots are optional enrichment.
    return layouts.filter(Boolean);
  }

  async getLayoutDetail(layoutId) {
    let config = await PlotLayoutConfiguration.findOne({
      where: { layoutRef: layoutId },
    });

    if (!config) {
      const samplePlot = await PlotInventoryPlot.findOne({
        where: { layoutRef: layoutId },
      });
      if (!samplePlot) {
        const error = new Error('Layout not found');
        error.status = 404;
        throw error;
      }
      const plainPlot = samplePlot.get({ plain: true });
      config = await ensureLayoutConfiguration({
        layoutId,
        layoutName: plainPlot.layoutName || layoutId,
        ventureId: plainPlot.ventureRef,
        ventureName: plainPlot.ventureName,
        configuration: { source: plainPlot.metadata?.source || 'excel' },
      });
    }

    const plainConfig = config.get({ plain: true });
    if (!isPubliclyVisibleLayout(plainConfig)) {
      const error = new Error('Layout not found');
      error.status = 404;
      throw error;
    }
    if (plainConfig.ventureRef) {
      await this.assertActiveVenture(plainConfig.ventureRef);
    }

    let layout = await layoutGenerationSaveService.getGeneratedLayout(layoutId);
    if (!layout) {
      const plots = await PlotInventoryPlot.findAll({ where: { layoutRef: layoutId } });
      const runtime = layoutConfigSaveService.resolveRuntimeConfig(plainConfig);
      layout = {
        layoutId,
        layoutName: plainConfig.layoutName,
        ventureId: plainConfig.ventureRef,
        ventureName: plainConfig.ventureName,
        configuration: runtime.configuration,
        blocks: [],
        roads: [],
        amenities: [],
        plots: plots.map((plot) => {
          const plain = plot.get({ plain: true });
          return {
            id: plain.plotRef,
            plotRef: plain.plotRef,
            plotNumber: plain.plotNumber,
            layoutId: plain.layoutRef,
            layoutName: plain.layoutName,
            ventureId: plain.ventureRef,
            ventureName: plain.ventureName,
            areaSqYards: Number(plain.areaSqYards),
            ratePerSqYard: Number(plain.ratePerSqYard),
            totalPrice: Number(plain.totalPrice),
            finalPrice: Number(plain.totalPrice),
            status: plain.status,
            facing: plain.facing,
            shapeType: plain.shapeType,
            polygonPoints: plain.polygonPoints || [],
            latitude: plain.latitude != null ? Number(plain.latitude) : null,
            longitude: plain.longitude != null ? Number(plain.longitude) : null,
            metadata: plain.metadata || {},
          };
        }),
        summary: {
          blocks: 0,
          roads: 0,
          amenities: 0,
          plots: plots.length,
          previewObjects: plots.length,
        },
      };
    }

    const stats = layoutStatisticsService.computeFromPlots(layout.plots || []);
    const marketing = extractLayoutMarketing(plainConfig);
    const runtime = layoutConfigSaveService.resolveRuntimeConfig(plainConfig);

    return layoutDtoMapper.withPublicLayoutV2({
      layoutId: layout.layoutId,
      id: layout.layoutId,
      name: layout.layoutName,
      ventureId: layout.ventureId,
      ventureName: layout.ventureName,
      configuration: runtime.configuration,
      blocks: layout.blocks,
      roads: layout.roads,
      amenities: layout.amenities,
      amenityLabels: marketing.amenities,
      specifications: marketing.specifications,
      image: marketing.image,
      banner: marketing.banner,
      thumbnail: marketing.thumbnail,
      gallery: marketing.gallery,
      layoutPlan: marketing.layoutPlan,
      masterPlan: marketing.masterPlan,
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
    }, plainConfig);
  }
}

module.exports = new PlotInventoryPublicService();
