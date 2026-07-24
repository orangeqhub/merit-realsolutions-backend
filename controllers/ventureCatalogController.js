'use strict';

const ventureCatalogService = require('../services/ventureCatalogService');

function formatCatalogRow(row, stats = null) {
  const plain = row.get ? row.get({ plain: true }) : row;
  const meta = plain.metadata || {};
  const plotStats = stats || {
    totalPlots: 0,
    availablePlots: 0,
    reservedPlots: 0,
    bookedPlots: 0,
    soldPlots: 0,
    blockedPlots: 0,
    startingPrice: 0,
    minRatePerSqYard: 0,
  };

  return {
    id: plain.refId,
    refId: plain.refId,
    name: plain.name,
    code: plain.code,
    state: plain.state,
    district: plain.district,
    city: plain.city,
    locality: plain.locality,
    propertyType: plain.propertyType,
    basePrice: plain.basePrice != null ? Number(plain.basePrice) : null,
    currentPrice: plain.currentPrice != null ? Number(plain.currentPrice) : null,
    status: plain.isActive ? (meta.status || 'Active') : 'Inactive',
    image: meta.image || meta.bannerImage || meta.thumbnail || meta.banner || null,
    description: meta.description || meta.shortDescription || null,
    location: [plain.locality, plain.city, plain.state].filter(Boolean).join(', '),
    totalPlots: plotStats.totalPlots,
    availablePlots: plotStats.availablePlots,
  };
}

class VentureCatalogController {
  /** Full active catalog (admin / sales CRM). */
  async list(req, res, next) {
    try {
      const rows = await ventureCatalogService.listActive();
      const refs = rows.map((row) => (row.get ? row.get({ plain: true }) : row).refId);
      const statsByRef = await ventureCatalogService.getPlotStatsByVentureRefs(refs);

      return res.json({
        success: true,
        message: 'Ventures retrieved.',
        data: rows.map((row) => {
          const plain = row.get ? row.get({ plain: true }) : row;
          return formatCatalogRow(row, statsByRef.get(plain.refId));
        }),
      });
    } catch (error) {
      return next(error);
    }
  }

  /** Public website — inventory-backed ventures only. */
  async listWebsite(req, res, next) {
    try {
      const published = await ventureCatalogService.listPublishedForWebsite();
      return res.json({
        success: true,
        message: 'Ventures retrieved.',
        data: published.map((item) => ventureCatalogService.toWebsiteDto(item)),
      });
    } catch (error) {
      return next(error);
    }
  }

  async getWebsite(req, res, next) {
    try {
      const item = await ventureCatalogService.getPublishedForWebsite(req.params.ventureId);
      if (!item) {
        return res.status(404).json({
          success: false,
          message: 'Venture not found.',
        });
      }
      return res.json({
        success: true,
        message: 'Venture retrieved.',
        data: ventureCatalogService.toWebsiteDto(item),
      });
    } catch (error) {
      return next(error);
    }
  }

  async upsertAdmin(req, res, next) {
    try {
      const row = await ventureCatalogService.upsertFromAdmin(req.body || {});
      return res.json({
        success: true,
        message: 'Venture catalog synced.',
        data: formatCatalogRow(row),
      });
    } catch (error) {
      return next(error);
    }
  }

  async removeAdmin(req, res, next) {
    try {
      const row = await ventureCatalogService.softDeleteByRef(req.params.ventureId);
      if (!row) {
        return res.status(404).json({ success: false, message: 'Venture not found.' });
      }
      return res.json({
        success: true,
        message: 'Venture deactivated.',
        data: { id: req.params.ventureId },
      });
    } catch (error) {
      return next(error);
    }
  }
}

module.exports = new VentureCatalogController();
