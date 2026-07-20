'use strict';

const ventureCatalogService = require('../services/ventureCatalogService');

function formatVenture(row) {
  const plain = row.get ? row.get({ plain: true }) : row;
  const meta = plain.metadata || {};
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
    image: meta.image || meta.bannerImage || meta.thumbnail || null,
    description: meta.description || meta.shortDescription || null,
    location: [plain.locality, plain.city, plain.state].filter(Boolean).join(', '),
  };
}

class VentureCatalogController {
  async list(req, res, next) {
    try {
      const rows = await ventureCatalogService.listActive();
      return res.json({
        success: true,
        message: 'Ventures retrieved.',
        data: rows.map(formatVenture),
      });
    } catch (error) {
      return next(error);
    }
  }
}

module.exports = new VentureCatalogController();
