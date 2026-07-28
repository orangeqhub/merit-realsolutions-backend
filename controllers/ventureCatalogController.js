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
    projectCode: plain.code || meta.projectCode || null,
    code: plain.code || meta.projectCode || null, // legacy alias (API BC)
    state: plain.state,
    district: plain.district,
    city: plain.city,
    village: plain.locality || meta.village || null,
    locality: plain.locality || meta.village || null, // legacy alias (API BC)
    projectType: plain.propertyType || meta.projectType || null,
    propertyType: plain.propertyType || meta.projectType || null, // legacy alias (API BC)
    pricePerSqYard: plain.pricePerSqYard != null
      ? Number(plain.pricePerSqYard)
      : (meta.pricePerSqYard != null ? Number(meta.pricePerSqYard) : null),
    basePrice: plain.basePrice != null ? Number(plain.basePrice) : null, // legacy alias
    currentPrice: plain.currentPrice != null ? Number(plain.currentPrice) : null, // legacy alias
    registrationCharges: plain.registrationCharges != null
      ? Number(plain.registrationCharges)
      : null,
    maintenanceCharges: plain.maintenanceCharges != null
      ? Number(plain.maintenanceCharges)
      : null,
    developmentCharges: plain.maintenanceCharges != null
      ? Number(plain.maintenanceCharges)
      : null, // legacy alias
    priceVisibility: plain.priceVisibility || meta.priceVisibility || 'PUBLIC',
    status: plain.lifecycleStatus
      || (plain.isActive ? (meta.status || 'Active') : 'Inactive'),
    publishStatus: plain.publishStatus || meta.publishStatus || null,
    featured: Boolean(plain.featured ?? meta.featured),
    showOnWebsite: plain.showOnWebsite !== false && meta.showOnWebsite !== false,
    displayOrder: Number(plain.displayOrder ?? meta.displayOrder ?? 0) || 0,
    slug: plain.slug || meta.slug || null,
    image: plain.cover || plain.banner || meta.cover || meta.image || meta.bannerImage || meta.thumbnail || meta.banner || null,
    banner: plain.banner || meta.banner || null,
    cover: plain.cover || meta.cover || meta.thumbnail || null,
    thumbnail: plain.cover || meta.cover || meta.thumbnail || null, // legacy alias
    detailedDescription: plain.detailedDescription || meta.detailedDescription || meta.description || null,
    description: plain.detailedDescription || meta.detailedDescription || meta.description || meta.shortDescription || null, // legacy alias
    shortDescription: plain.shortDescription || meta.shortDescription || null,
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

  /** Public website — published catalog ventures (layouts/plots optional). */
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

      const plotInventoryPublicService = require('../services/plotInventory/plotInventoryPublicService');
      let layouts = [];
      try {
        layouts = await plotInventoryPublicService.listLayoutsByVenture(req.params.ventureId);
      } catch (error) {
        // Venture can exist without layouts — never fail the detail page.
        console.warn('[ventureCatalog] layouts for website detail skipped:', error.message);
        layouts = [];
      }

      const dto = ventureCatalogService.toWebsiteDto({
        ...item,
        layoutCount: layouts.length,
        layouts,
      });

      return res.json({
        success: true,
        message: 'Venture retrieved.',
        data: dto,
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

  /** Drop website catalog rows that Admin no longer has locally. */
  async reconcileAdmin(req, res, next) {
    try {
      const ventureIds = Array.isArray(req.body?.ventureIds) ? req.body.ventureIds : [];
      const result = await ventureCatalogService.reconcileAdminCatalog(ventureIds);
      return res.json({
        success: true,
        message: 'Venture catalog reconciled with admin.',
        data: result,
      });
    } catch (error) {
      return next(error);
    }
  }
}

module.exports = new VentureCatalogController();
