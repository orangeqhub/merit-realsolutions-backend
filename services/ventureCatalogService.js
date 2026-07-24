'use strict';

const fs = require('fs');
const path = require('path');
const { Op } = require('sequelize');
const {
  CompanyVenture,
  PlotInventoryPlot,
  PlotLayoutConfiguration,
} = require('../models');

function trimText(value) {
  const text = String(value == null ? '' : value).trim();
  return text || null;
}

function normalizeKey(value) {
  return String(value || '').trim().toLowerCase();
}

const AMENITY_LABELS = {
  roads: 'CC Roads',
  streetLights: 'Street Lights',
  drainage: 'Underground Drainage',
  electricity: 'Electricity',
  water: 'Water Supply',
  clubHouse: 'Club House',
  security: '24/7 Security',
  park: 'Park',
  temple: 'Temple',
  childrenPark: 'Children Park',
  joggingTrack: 'Jogging Track',
};

function isUsableMedia(value) {
  if (!value || typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('blob:')) return false;
  return true;
}

function uniqueMedia(list = []) {
  const seen = new Set();
  const out = [];
  list.forEach((item) => {
    if (!isUsableMedia(item)) return;
    const key = item.trim();
    if (seen.has(key)) return;
    seen.add(key);
    out.push(key);
  });
  return out;
}

function normalizeLandmarks(value) {
  if (!value) return [];
  if (Array.isArray(value)) {
    return value
      .map((item) => {
        if (typeof item === 'string') {
          const text = item.trim();
          if (!text) return null;
          return { name: text, distance: null };
        }
        if (item && typeof item === 'object') {
          const name = trimText(item.name || item.label || item.title);
          if (!name) return null;
          return {
            name,
            distance: trimText(item.distance || item.dist || null),
          };
        }
        return null;
      })
      .filter(Boolean);
  }
  if (typeof value === 'string') {
    return value
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .map((name) => ({ name, distance: null }));
  }
  return [];
}

function normalizeAmenities(value) {
  if (!value) return [];
  if (Array.isArray(value)) {
    return value
      .map((item) => {
        if (typeof item === 'string') return item.trim();
        if (item && typeof item === 'object') return trimText(item.label || item.name || item.key);
        return null;
      })
      .filter(Boolean);
  }
  if (typeof value === 'object') {
    return Object.entries(value)
      .filter(([, enabled]) => enabled === true)
      .map(([key]) => AMENITY_LABELS[key] || key);
  }
  return [];
}

function buildDocuments(meta = {}) {
  const docs = [];
  const pushDoc = (id, name, url, type = null) => {
    if (!isUsableMedia(url)) return;
    docs.push({
      id,
      name,
      url: url.trim(),
      type: type || (String(url).toLowerCase().includes('.pdf') ? 'pdf' : 'file'),
    });
  };

  pushDoc('brochure', 'Brochure', meta.brochure, 'pdf');
  pushDoc('layoutPlan', 'Master Layout / Layout Plan', meta.layoutPlan);
  pushDoc('masterPlan', 'Master Plan', meta.masterPlan);
  pushDoc('dtcpCertificate', 'DTCP Approval', meta.dtcpCertificate || meta.dtcpDocument);
  pushDoc('reraCertificate', 'RERA Certificate', meta.reraCertificate || meta.reraDocument);
  pushDoc('priceList', 'Price List', meta.priceList);

  if (Array.isArray(meta.documents)) {
    meta.documents.forEach((doc, index) => {
      if (!doc) return;
      if (typeof doc === 'string') {
        pushDoc(`doc-${index}`, `Document ${index + 1}`, doc);
        return;
      }
      pushDoc(
        doc.id || `doc-${index}`,
        doc.name || doc.title || `Document ${index + 1}`,
        doc.url || doc.src || doc.path,
        doc.type || null
      );
    });
  }

  return docs;
}

function buildNearbyPlaces(meta = {}) {
  const places = meta.nearbyPlaces && typeof meta.nearbyPlaces === 'object'
    ? meta.nearbyPlaces
    : {};

  const asList = (value) => {
    if (!value) return [];
    if (Array.isArray(value)) return value.map((item) => String(item).trim()).filter(Boolean);
    if (typeof value === 'string' && value.trim()) return [value.trim()];
    return [];
  };

  return {
    schools: asList(places.schools || meta.schools),
    hospitals: asList(places.hospitals || meta.hospitals),
    highway: trimText(places.highway || meta.highway),
    airport: trimText(places.airport || meta.airport),
    railwayStation: trimText(places.railwayStation || places.railway || meta.railwayStation),
    busStand: trimText(places.busStand || places.bus || meta.busStand),
    metro: trimText(places.metro || meta.metro),
    temple: trimText(places.temple || meta.temple),
    shoppingMall: trimText(places.shoppingMall || places.mall || meta.shoppingMall),
  };
}

function buildContact(meta = {}) {
  const source = meta.contact || meta.salesContact || {};
  const phone = trimText(source.phone || source.salesPhone || meta.salesPhone || meta.phone);
  const whatsapp = trimText(source.whatsapp || meta.whatsapp || phone);
  const email = trimText(source.email || meta.email || meta.salesEmail);
  const address = trimText(source.address || source.officeAddress || meta.officeAddress);
  const name = trimText(source.name || meta.salesPerson || meta.contactPerson);
  if (!phone && !whatsapp && !email && !address && !name) return null;
  return { name, phone, whatsapp, email, address };
}

function emptyStats() {
  return {
    totalPlots: 0,
    availablePlots: 0,
    reservedPlots: 0,
    bookedPlots: 0,
    soldPlots: 0,
    blockedPlots: 0,
    registeredPlots: 0,
    startingPrice: 0,
    minRatePerSqYard: 0,
  };
}

class VentureCatalogService {
  resolveVenturesFile() {
    const candidates = [
      path.resolve(__dirname, '../data/ventures.json'),
      path.resolve(__dirname, '../../meritrealsolutions-admin/src/data/ventures.json'),
      path.resolve(__dirname, '../../merit-realsolutions-admin/src/data/ventures.json'),
    ];
    return candidates.find((filePath) => fs.existsSync(filePath)) || candidates[0];
  }

  normalizeLocation(value) {
    return normalizeKey(value);
  }

  mapVentureRecord(item) {
    return {
      refId: item.id || item.refId,
      name: item.name,
      code: item.code || item.shortName || null,
      state: item.state || '—',
      district: item.district || null,
      city: item.city || null,
      locality: item.village || item.locality || null,
      propertyType: item.propertyType || null,
      basePrice: item.basePrice || item.pricePerSqYard || null,
      currentPrice: item.currentPrice || item.pricePerSqYard || item.basePrice || null,
      isActive: item.status !== 'Inactive' && item.isActive !== false,
      metadata: {
        ...(item.metadata && typeof item.metadata === 'object' ? item.metadata : {}),
        ...item,
        syncedFromAdmin: true,
        source: 'admin',
        ignoreSeedProfile: false,
      },
    };
  }

  /**
   * Seed file is reference-only. Never overwrite live admin/inventory-synced rows.
   */
  async seedFromFile() {
    const filePath = this.resolveVenturesFile();
    if (!fs.existsSync(filePath)) {
      console.warn('Venture catalog seed file not found:', filePath);
      return { seeded: 0, skipped: 0 };
    }

    const ventures = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    if (!Array.isArray(ventures) || !ventures.length) {
      return { seeded: 0, skipped: 0 };
    }

    let seeded = 0;
    let skipped = 0;

    for (const item of ventures) {
      if (!item?.id || !item?.name || !item?.state) continue;
      const existing = await CompanyVenture.findOne({ where: { refId: item.id } });
      if (existing) {
        skipped += 1;
        continue;
      }
      const payload = this.mapVentureRecord(item);
      payload.metadata = {
        ...payload.metadata,
        syncedFromAdmin: false,
        source: 'seed',
        ignoreSeedProfile: true,
      };
      await CompanyVenture.create(payload);
      seeded += 1;
    }

    return { seeded, skipped };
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

  /**
   * Upsert catalog row from Admin venture create/update (source of truth for profile fields).
   */
  async upsertFromAdmin(venture = {}, options = {}) {
    const { transaction = null } = options;
    const refId = trimText(venture.id || venture.refId);
    const name = trimText(venture.name);
    if (!refId || !name) {
      const error = new Error('venture id and name are required');
      error.status = 400;
      throw error;
    }

    const payload = this.mapVentureRecord({ ...venture, id: refId, name, refId });
    const existing = await CompanyVenture.findOne({ where: { refId }, transaction });

    if (existing) {
      await existing.update(payload, { transaction });
      await PlotLayoutConfiguration.update(
        { ventureName: name },
        { where: { ventureRef: refId }, transaction }
      );
      await PlotInventoryPlot.update(
        { ventureName: name },
        { where: { ventureRef: refId }, transaction }
      );
      return existing.reload({ transaction });
    }

    return CompanyVenture.create(payload, { transaction });
  }

  async softDeleteByRef(refId) {
    const row = await this.findByRef(refId);
    if (!row) return null;
    await row.update({ isActive: false });
    return row;
  }

  /**
   * Keep company_ventures.name aligned with inventory when layouts/plots are posted.
   * Does not invent location/images — those come from Admin sync.
   */
  async syncFromInventory({
    ventureRef,
    ventureName,
    transaction = null,
  } = {}) {
    const refId = trimText(ventureRef);
    const name = trimText(ventureName);
    if (!refId || !name) return null;

    const existing = await CompanyVenture.findOne({
      where: { refId },
      transaction,
    });

    if (!existing) {
      return CompanyVenture.create({
        refId,
        name,
        state: '—',
        isActive: true,
        metadata: {
          syncedFromAdmin: false,
          source: 'inventory',
          ignoreSeedProfile: true,
        },
      }, { transaction });
    }

    const plain = existing.get({ plain: true });
    const meta = plain.metadata && typeof plain.metadata === 'object' ? { ...plain.metadata } : {};
    const nameChanged = normalizeKey(plain.name) !== normalizeKey(name);
    const trusted = meta.syncedFromAdmin === true || meta.source === 'admin';

    const nextMeta = {
      ...meta,
      name,
      source: trusted ? 'admin' : 'inventory',
      ignoreSeedProfile: trusted ? false : true,
    };

    const patch = {
      name,
      isActive: true,
      metadata: nextMeta,
    };

    // Drop stale seed profile when inventory name diverges and Admin has not synced.
    if (nameChanged && !trusted) {
      patch.city = null;
      patch.district = null;
      patch.locality = null;
      patch.propertyType = plain.propertyType || null;
      patch.basePrice = null;
      patch.currentPrice = null;
      nextMeta.description = null;
      nextMeta.shortDescription = null;
      nextMeta.image = null;
      nextMeta.banner = null;
      nextMeta.thumbnail = null;
      nextMeta.gallery = [];
      nextMeta.logo = null;
      nextMeta.ignoreSeedProfile = true;
    }

    await existing.update(patch, { transaction });
    return existing.reload({ transaction });
  }

  /**
   * One-time/startup reconcile: pull live names from layout configs into catalog.
   */
  async reconcileNamesFromInventory() {
    const configs = await PlotLayoutConfiguration.findAll({
      attributes: ['ventureRef', 'ventureName', 'updatedAt'],
      order: [['updatedAt', 'DESC']],
    });

    const latestNameByRef = new Map();
    configs.forEach((row) => {
      const plain = row.get({ plain: true });
      if (!plain.ventureRef || !trimText(plain.ventureName)) return;
      if (!latestNameByRef.has(plain.ventureRef)) {
        latestNameByRef.set(plain.ventureRef, trimText(plain.ventureName));
      }
    });

    let updated = 0;
    for (const [ventureRef, ventureName] of latestNameByRef.entries()) {
      await this.syncFromInventory({ ventureRef, ventureName });
      updated += 1;
    }
    return { updated };
  }

  async getPlotStatsByVentureRefs(ventureRefs = []) {
    const refs = [...new Set((ventureRefs || []).filter(Boolean))];
    const statsByRef = new Map();
    refs.forEach((refId) => statsByRef.set(refId, emptyStats()));
    if (!refs.length) return statsByRef;

    const plots = await PlotInventoryPlot.findAll({
      where: { ventureRef: { [Op.in]: refs } },
      attributes: ['ventureRef', 'status', 'ratePerSqYard', 'totalPrice'],
    });

    plots.forEach((plot) => {
      const plain = plot.get({ plain: true });
      const bucket = statsByRef.get(plain.ventureRef);
      if (!bucket) return;

      bucket.totalPlots += 1;
      const status = String(plain.status || '').toLowerCase();
      if (status === 'available') bucket.availablePlots += 1;
      else if (status === 'reserved') bucket.reservedPlots += 1;
      else if (status === 'booked') bucket.bookedPlots += 1;
      else if (status === 'sold') bucket.soldPlots += 1;
      else if (status === 'blocked') bucket.blockedPlots += 1;
      else if (status === 'registered') bucket.registeredPlots += 1;

      const rate = Number(plain.ratePerSqYard);
      if (Number.isFinite(rate) && rate > 0) {
        if (!bucket.minRatePerSqYard || rate < bucket.minRatePerSqYard) {
          bucket.minRatePerSqYard = rate;
        }
      }
      const total = Number(plain.totalPrice);
      if (Number.isFinite(total) && total > 0) {
        if (!bucket.startingPrice || total < bucket.startingPrice) {
          bucket.startingPrice = total;
        }
      }
    });

    statsByRef.forEach((bucket) => {
      if (bucket.minRatePerSqYard > 0) {
        bucket.startingPrice = bucket.minRatePerSqYard;
      }
    });

    return statsByRef;
  }

  async getInventoryNameByRefs(ventureRefs = []) {
    const refs = [...new Set((ventureRefs || []).filter(Boolean))];
    const names = new Map();
    if (!refs.length) return names;

    const configs = await PlotLayoutConfiguration.findAll({
      where: { ventureRef: { [Op.in]: refs } },
      attributes: ['ventureRef', 'ventureName', 'updatedAt'],
      order: [['updatedAt', 'DESC']],
    });

    configs.forEach((row) => {
      const plain = row.get({ plain: true });
      if (!names.has(plain.ventureRef) && trimText(plain.ventureName)) {
        names.set(plain.ventureRef, trimText(plain.ventureName));
      }
    });

    const missing = refs.filter((ref) => !names.has(ref));
    if (missing.length) {
      const plots = await PlotInventoryPlot.findAll({
        where: { ventureRef: { [Op.in]: missing } },
        attributes: ['ventureRef', 'ventureName', 'updatedAt'],
        order: [['updatedAt', 'DESC']],
      });
      plots.forEach((row) => {
        const plain = row.get({ plain: true });
        if (!names.has(plain.ventureRef) && trimText(plain.ventureName)) {
          names.set(plain.ventureRef, trimText(plain.ventureName));
        }
      });
    }

    return names;
  }

  /**
   * Public website catalog — built from PostgreSQL plot inventory only.
   * Profile fields (location/images/description) come from company_ventures
   * only when synced from Admin (not stale seed demodata).
   */
  async listPublishedForWebsite() {
    const plotRows = await PlotInventoryPlot.findAll({
      attributes: ['ventureRef'],
      where: { ventureRef: { [Op.ne]: null } },
      raw: true,
    });

    const refs = [...new Set(plotRows.map((row) => row.ventureRef).filter(Boolean))];
    if (!refs.length) return [];

    const [statsByRef, namesByRef, catalogRows] = await Promise.all([
      this.getPlotStatsByVentureRefs(refs),
      this.getInventoryNameByRefs(refs),
      CompanyVenture.findAll({ where: { refId: { [Op.in]: refs } } }),
    ]);

    const catalogByRef = new Map(
      catalogRows.map((row) => {
        const plain = row.get({ plain: true });
        return [plain.refId, { row, plain }];
      })
    );

    return refs
      .map((refId) => {
        const stats = statsByRef.get(refId) || emptyStats();
        if (!stats.totalPlots) return null;

        const catalog = catalogByRef.get(refId);
        if (catalog?.plain && catalog.plain.isActive === false) return null;

        const inventoryName = namesByRef.get(refId) || catalog?.plain?.name || refId;
        return {
          refId,
          inventoryName,
          stats,
          row: catalog?.row || null,
          plain: catalog?.plain || null,
        };
      })
      .filter(Boolean)
      .sort((a, b) => String(a.inventoryName).localeCompare(String(b.inventoryName)));
  }

  async getPublishedForWebsite(refId) {
    const published = await this.listPublishedForWebsite();
    return published.find((item) => item.refId === refId) || null;
  }

  trustCatalogProfile(plain, inventoryName) {
    if (!plain) return false;
    const meta = plain.metadata && typeof plain.metadata === 'object' ? plain.metadata : {};
    if (meta.ignoreSeedProfile === true) return false;
    if (meta.syncedFromAdmin === true || meta.source === 'admin') return true;
    return normalizeKey(plain.name) === normalizeKey(inventoryName);
  }

  toWebsiteDto(item) {
    const stats = item.stats || emptyStats();
    const plain = item.plain || {};
    const meta = plain.metadata && typeof plain.metadata === 'object' ? plain.metadata : {};
    const trusted = this.trustCatalogProfile(plain, item.inventoryName);
    const name = item.inventoryName || plain.name || item.refId;

    const city = trusted ? (plain.city || meta.city || null) : null;
    const state = trusted ? (plain.state && plain.state !== '—' ? plain.state : (meta.state || null)) : null;
    const district = trusted ? (plain.district || meta.district || null) : null;
    const locality = trusted ? (plain.locality || meta.village || meta.locality || null) : null;

    const galleryImages = trusted
      ? uniqueMedia([
        meta.banner,
        meta.thumbnail,
        meta.image,
        ...(Array.isArray(meta.gallery) ? meta.gallery : []),
        meta.layoutPlan,
        meta.masterPlan,
        meta.logo,
      ].filter((url) => {
        if (!isUsableMedia(url)) return false;
        const lower = url.toLowerCase();
        return !lower.includes('.pdf') && !lower.startsWith('data:application/pdf');
      }))
      : [];

    const image = galleryImages[0] || null;
    const catalogRate = trusted
      ? Number(
        meta.pricePerSqYard
          ?? plain.currentPrice
          ?? meta.currentPrice
          ?? plain.basePrice
          ?? meta.basePrice
          ?? 0
      ) || 0
      : 0;
    const startingPrice = catalogRate || stats.minRatePerSqYard || stats.startingPrice || 0;
    const nearbyPlaces = trusted ? buildNearbyPlaces(meta) : buildNearbyPlaces({});
    const hasNearby = Object.values(nearbyPlaces).some((value) => (
      Array.isArray(value) ? value.length > 0 : Boolean(value)
    ));

    const latitude = trusted ? trimText(meta.latitude) : null;
    const longitude = trusted ? trimText(meta.longitude) : null;
    const mapUrl = trusted
      ? (trimText(meta.mapUrl)
        || (latitude && longitude
          ? `https://www.google.com/maps?q=${encodeURIComponent(`${latitude},${longitude}`)}`
          : null))
      : null;

    return {
      id: item.refId,
      refId: item.refId,
      name,
      shortName: trusted ? (meta.shortName || null) : null,
      code: trusted ? (plain.code || meta.code || null) : null,
      developer: trusted ? (meta.developer || null) : null,
      state: state || null,
      district,
      city,
      locality,
      village: locality,
      propertyType: trusted
        ? (plain.propertyType || meta.propertyType || 'Open Plots')
        : 'Open Plots',
      status: trusted
        ? (meta.status || (plain.isActive === false ? 'Inactive' : 'Active'))
        : (plain.isActive === false ? 'Inactive' : 'Active'),
      description: trusted ? (meta.description || null) : null,
      shortDescription: trusted ? (meta.shortDescription || null) : null,
      totalArea: trusted ? (meta.totalArea || meta.totalAreaAcres || null) : null,
      possessionDate: trusted ? (meta.possessionDate || meta.possession || null) : null,
      facing: trusted ? (meta.facing || null) : null,
      developmentStatus: trusted ? (meta.developmentStatus || meta.status || null) : null,
      numberOfBlocks: trusted
        ? (meta.numberOfBlocks || meta.blocks || meta.totalBlocks || null)
        : null,
      highlights: trusted && Array.isArray(meta.highlights)
        ? meta.highlights.filter((item) => typeof item === 'string' && item.trim())
        : [],
      basePrice: trusted
        ? (Number(plain.basePrice ?? meta.basePrice ?? 0) || null)
        : null,
      currentPrice: trusted
        ? (Number(plain.currentPrice ?? meta.currentPrice ?? catalogRate ?? 0) || null)
        : null,
      pricePerSqYard: trusted
        ? (Number(meta.pricePerSqYard ?? catalogRate ?? 0) || null)
        : null,
      registrationCharges: trusted
        ? (Number(meta.registrationCharges ?? 0) || null)
        : null,
      developmentCharges: trusted
        ? (Number(meta.developmentCharges ?? 0) || null)
        : null,
      startingPrice,
      approvalType: trusted ? (meta.approvalType || meta.approval || null) : null,
      approval: trusted ? (meta.approval || meta.approvalType || null) : null,
      dtcpNumber: trusted ? (meta.dtcp || meta.dtcpNumber || null) : null,
      reraNumber: trusted ? (meta.rera || meta.reraNumber || null) : null,
      approvalNumber: trusted ? (meta.approvalNumber || null) : null,
      registration: trusted ? (meta.registration || null) : null,
      readyToRegister: trusted ? Boolean(meta.readyToRegister) : false,
      image,
      banner: trusted && isUsableMedia(meta.banner) ? meta.banner : image,
      thumbnail: trusted && isUsableMedia(meta.thumbnail) ? meta.thumbnail : image,
      logo: trusted && isUsableMedia(meta.logo) ? meta.logo : null,
      gallery: galleryImages,
      videos: trusted ? uniqueMedia(meta.videos || meta.videoGallery || []) : [],
      images360: trusted ? uniqueMedia(meta.images360 || meta.media360 || meta.tour360 || []) : [],
      layoutPlan: trusted && isUsableMedia(meta.layoutPlan) ? meta.layoutPlan : null,
      masterPlan: trusted && isUsableMedia(meta.masterPlan) ? meta.masterPlan : null,
      brochure: trusted && isUsableMedia(meta.brochure) ? meta.brochure : null,
      documents: trusted ? buildDocuments(meta) : [],
      amenities: trusted ? normalizeAmenities(meta.amenities) : [],
      infrastructure: trusted && Array.isArray(meta.infrastructure) ? meta.infrastructure : [],
      landmarks: trusted ? normalizeLandmarks(meta.landmarks) : [],
      nearbyPlaces: hasNearby ? nearbyPlaces : null,
      latitude,
      longitude,
      mapUrl,
      location: [locality, city, district, state].filter(Boolean).join(', ') || null,
      contact: trusted ? buildContact(meta) : null,
      salesContact: trusted ? buildContact(meta) : null,
      totalPlots: stats.totalPlots,
      availablePlots: stats.availablePlots,
      reservedPlots: stats.reservedPlots,
      bookedPlots: stats.bookedPlots,
      soldPlots: stats.soldPlots,
      blockedPlots: stats.blockedPlots,
      minPlotSize: trusted ? (meta.minPlotSize || meta.minimumPlotSize || null) : null,
    };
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
