'use strict';

const fs = require('fs');
const path = require('path');
const { CompanyVenture } = require('../models');
const { ROLES } = require('../constants/hierarchy');

class VentureCatalogService {
  resolveVenturesFile() {
    const candidates = [
      path.resolve(__dirname, '../data/ventures.json'),
      path.resolve(__dirname, '../../meritrealsolutions-admin/src/data/ventures.json'),
    ];
    return candidates.find((filePath) => fs.existsSync(filePath)) || candidates[0];
  }

  normalizeLocation(value) {
    return String(value || '').trim().toLowerCase();
  }

  mapVentureRecord(item) {
    return {
      refId: item.id,
      name: item.name,
      code: item.code || item.shortName || null,
      state: item.state,
      district: item.district || null,
      city: item.city || null,
      locality: item.village || item.locality || null,
      propertyType: item.propertyType || null,
      basePrice: item.basePrice || null,
      currentPrice: item.currentPrice || item.pricePerSqYard || null,
      isActive: item.status !== 'Inactive',
      metadata: item,
    };
  }

  async seedFromFile() {
    const filePath = this.resolveVenturesFile();
    if (!fs.existsSync(filePath)) {
      console.warn('Venture catalog seed file not found:', filePath);
      return { seeded: 0 };
    }

    const ventures = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    let seeded = 0;

    for (const item of ventures) {
      if (!item?.id || !item?.name || !item?.state) continue;
      const payload = this.mapVentureRecord(item);
      const [record, created] = await CompanyVenture.findOrCreate({
        where: { refId: payload.refId },
        defaults: payload,
      });
      if (!created) {
        await record.update(payload);
      }
      seeded += 1;
    }

    return { seeded };
  }

  async listActive() {
    return CompanyVenture.findAll({
      where: { isActive: true },
      order: [['name', 'ASC']],
    });
  }

  async findByRef(refId) {
    return CompanyVenture.findOne({ where: { refId } });
  }

  ventureMatchesArea(venture, area) {
    if (this.normalizeLocation(venture.state) !== this.normalizeLocation(area.state)) return false;
    if (area.city && this.normalizeLocation(venture.city) !== this.normalizeLocation(area.city)) return false;
    if (area.locality) {
      const ventureLocality = venture.locality || venture.metadata?.village;
      if (this.normalizeLocation(ventureLocality) !== this.normalizeLocation(area.locality)) return false;
    }
    return true;
  }
}

module.exports = new VentureCatalogService();
