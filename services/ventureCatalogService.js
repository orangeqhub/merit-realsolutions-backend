'use strict';

const fs = require('fs');
const path = require('path');
const { Op } = require('sequelize');
const {
  CompanyVenture,
  PlotInventoryPlot,
  PlotLayoutConfiguration,
} = require('../models');
const { extractLayoutMarketing } = require('./plotInventory/layoutPublicSupport');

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

function isPlaceholderMedia(value) {
  if (!value || typeof value !== 'string') return true;
  const trimmed = value.trim().toLowerCase();
  if (!trimmed) return true;
  if (trimmed.startsWith('blob:')) return true;
  if (trimmed.includes('ui-avatars.com')) return true;
  if (trimmed.includes('placeholder')) return true;
  if (trimmed.includes('via.placeholder')) return true;
  return false;
}

function isUsableMedia(value) {
  if (!value || typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed) return false;
  if (isPlaceholderMedia(trimmed)) return false;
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

  toDecimal(value) {
    if (value == null || value === '') return null;
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  }

  toBool(value, fallback = false) {
    if (value === true || value === 'true' || value === 1 || value === '1') return true;
    if (value === false || value === 'false' || value === 0 || value === '0') return false;
    return fallback;
  }

  slugify(value) {
    return String(value || '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 180) || null;
  }

  /**
   * Normalize Admin / seed payloads into typed columns + lean metadata.
   * Incoming legacy aliases are accepted here (API boundary).
   * Metadata stores Phase 1 names + non-column extras only (no dual-write aliases).
   * Legacy DB columns (code, locality, propertyType, basePrice, currentPrice) remain populated for schema BC.
   */
  mapVentureRecord(item = {}) {
    const priorMeta = item.metadata && typeof item.metadata === 'object' ? item.metadata : {};
    const refId = trimText(item.id || item.refId);
    const name = trimText(item.name);

    const projectType = trimText(item.projectType || item.propertyType) || null;
    const village = trimText(item.village || item.locality || item.cityVillage) || null;
    const pricePerSqYard = this.toDecimal(
      item.pricePerSqYard ?? item.currentPrice ?? item.basePrice ?? priorMeta.pricePerSqYard
    );
    const registrationCharges = this.toDecimal(
      item.registrationCharges ?? priorMeta.registrationCharges
    );
    const maintenanceCharges = this.toDecimal(
      item.maintenanceCharges ?? item.developmentCharges ?? priorMeta.maintenanceCharges ?? priorMeta.developmentCharges
    );

    const shortDescription = trimText(item.shortDescription ?? priorMeta.shortDescription);
    const detailedDescription = trimText(
      item.detailedDescription ?? item.description ?? priorMeta.detailedDescription ?? priorMeta.description
    );
    const cover = trimText(
      (isUsableMedia(item.cover) && item.cover)
      || (isUsableMedia(item.thumbnail) && item.thumbnail)
      || (isUsableMedia(priorMeta.cover) && priorMeta.cover)
      || (isUsableMedia(priorMeta.thumbnail) && priorMeta.thumbnail)
      || null
    );
    const banner = trimText(
      (isUsableMedia(item.banner) && item.banner)
      || (isUsableMedia(priorMeta.banner) && priorMeta.banner)
      || cover
      || null
    );
    const brochure = trimText(
      (isUsableMedia(item.brochure) && item.brochure)
      || (isUsableMedia(priorMeta.brochure) && priorMeta.brochure)
      || null
    );
    const introVideo = trimText(
      (isUsableMedia(item.introVideo) && item.introVideo)
      || (isUsableMedia(priorMeta.introVideo) && priorMeta.introVideo)
      || null
    );

    const lifecycleStatus = trimText(item.status || item.lifecycleStatus || priorMeta.status) || 'Draft';
    let publishStatus = trimText(item.publishStatus || priorMeta.publishStatus);
    if (!publishStatus) {
      if (lifecycleStatus === 'Draft') publishStatus = 'DRAFT';
      else if (lifecycleStatus === 'Inactive') publishStatus = 'UNPUBLISHED';
      else publishStatus = 'PUBLISHED';
    }
    publishStatus = String(publishStatus).toUpperCase();

    const showOnWebsite = item.showOnWebsite != null
      ? this.toBool(item.showOnWebsite, true)
      : (priorMeta.showOnWebsite != null ? this.toBool(priorMeta.showOnWebsite, true) : true);
    const featured = item.featured != null
      ? this.toBool(item.featured, false)
      : this.toBool(priorMeta.featured, false);
    const displayOrder = Number(item.displayOrder ?? priorMeta.displayOrder ?? 0) || 0;
    const priceVisibility = trimText(item.priceVisibility || priorMeta.priceVisibility) || 'PUBLIC';
    const slug = trimText(item.slug || priorMeta.slug) || this.slugify(name) || refId;
    const country = trimText(item.country || priorMeta.country) || 'India';
    const address = trimText(item.address ?? priorMeta.address);
    const landmark = trimText(item.landmark ?? priorMeta.landmark);
    const mapUrl = trimText(item.mapUrl ?? priorMeta.mapUrl);
    const latitude = trimText(item.latitude ?? priorMeta.latitude);
    const longitude = trimText(item.longitude ?? priorMeta.longitude);
    const launchDate = trimText(item.launchDate ?? priorMeta.launchDate);
    const possessionDate = trimText(item.possessionDate ?? priorMeta.possessionDate);
    const projectCode = trimText(item.projectCode || item.code || item.shortName || priorMeta.projectCode || priorMeta.code);
    const developer = trimText(item.developer ?? priorMeta.developer);
    const metaTitle = trimText(item.metaTitle ?? priorMeta.metaTitle);
    const metaDescription = trimText(item.metaDescription ?? priorMeta.metaDescription);
    const keywords = trimText(item.keywords ?? priorMeta.keywords);

    const gallery = Array.isArray(item.gallery) && item.gallery.length
      ? uniqueMedia(item.gallery)
      : uniqueMedia(priorMeta.gallery || []);

    const introVideos = introVideo
      ? uniqueMedia([introVideo, ...(Array.isArray(item.videos) ? item.videos : (priorMeta.videos || []))])
      : uniqueMedia(item.videos || priorMeta.videos || []);

    const logo = isUsableMedia(item.logo)
      ? trimText(item.logo)
      : (isUsableMedia(priorMeta.logo) ? trimText(priorMeta.logo) : null);

    // Non-column extras only — do not mirror typed Phase 1 columns or legacy aliases.
    const metadata = {
      developer,
      projectCode,
      projectType,
      village,
      amenities: item.amenities != null ? item.amenities : priorMeta.amenities,
      dtcp: item.dtcp ?? priorMeta.dtcp,
      rera: item.rera ?? priorMeta.rera,
      approval: item.approval ?? priorMeta.approval,
      approvalType: item.approvalType ?? priorMeta.approvalType ?? item.approval ?? priorMeta.approval,
      approvalNumber: item.approvalNumber ?? priorMeta.approvalNumber,
      approvalDate: item.approvalDate ?? priorMeta.approvalDate,
      registration: item.registration ?? priorMeta.registration,
      logo,
      layoutPlan: isUsableMedia(item.layoutPlan || priorMeta.layoutPlan)
        ? trimText(item.layoutPlan || priorMeta.layoutPlan)
        : null,
      masterPlan: isUsableMedia(item.masterPlan || priorMeta.masterPlan)
        ? trimText(item.masterPlan || priorMeta.masterPlan)
        : null,
      gallery,
      videos: introVideos,
      landmarks: item.landmarks != null ? item.landmarks : priorMeta.landmarks,
      documents: item.documents != null ? item.documents : priorMeta.documents,
      specifications: item.specifications != null ? item.specifications : priorMeta.specifications,
      nearbyPlaces: item.nearbyPlaces != null ? item.nearbyPlaces : priorMeta.nearbyPlaces,
      contact: item.contact != null ? item.contact : priorMeta.contact,
      shortName: trimText(item.shortName ?? priorMeta.shortName),
      totalArea: item.totalArea ?? priorMeta.totalArea,
      highlights: item.highlights != null ? item.highlights : priorMeta.highlights,
      syncedFromAdmin: true,
      source: 'admin',
      ignoreSeedProfile: false,
    };

    const isActive = lifecycleStatus !== 'Inactive'
      && publishStatus !== 'UNPUBLISHED'
      && item.isActive !== false
      && priorMeta.isActive !== false;

    return {
      refId,
      name,
      // Legacy typed columns (schema BC — populated from Phase 1 names)
      code: projectCode,
      state: trimText(item.state) || '—',
      district: trimText(item.district) || null,
      city: trimText(item.city) || null,
      locality: village,
      propertyType: projectType,
      basePrice: pricePerSqYard,
      currentPrice: pricePerSqYard,
      isActive,
      // Phase 1 typed columns
      country,
      address,
      landmark,
      mapUrl,
      latitude,
      longitude,
      launchDate: launchDate || null,
      possessionDate: possessionDate || null,
      shortDescription,
      detailedDescription,
      pricePerSqYard,
      registrationCharges,
      maintenanceCharges,
      priceVisibility,
      lifecycleStatus,
      publishStatus,
      featured,
      showOnWebsite,
      displayOrder,
      slug,
      metaTitle,
      metaDescription,
      keywords,
      banner,
      cover,
      brochure,
      introVideo,
      metadata,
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

    const existing = await CompanyVenture.findOne({ where: { refId }, transaction });
    const existingPlain = existing?.get ? existing.get({ plain: true }) : (existing || null);
    const priorMeta = existingPlain?.metadata && typeof existingPlain.metadata === 'object'
      ? existingPlain.metadata
      : {};

    // Preserve durable media already stored on columns when the client omits them
    // (common on publish-only / text-only edits after images were uploaded earlier).
    const incomingGallery = Array.isArray(venture.gallery) ? venture.gallery : null;
    const priorGallery = Array.isArray(priorMeta.gallery) ? priorMeta.gallery : [];
    const mergedGallery = incomingGallery && incomingGallery.length
      ? incomingGallery
      : priorGallery;

    const payload = this.mapVentureRecord({
      ...venture,
      id: refId,
      name,
      refId,
      metadata: priorMeta,
      banner: venture.banner || existingPlain?.banner || priorMeta.banner || null,
      cover: venture.cover || venture.thumbnail || existingPlain?.cover || priorMeta.cover || priorMeta.thumbnail || null,
      brochure: venture.brochure || existingPlain?.brochure || priorMeta.brochure || null,
      introVideo: venture.introVideo || existingPlain?.introVideo || priorMeta.introVideo || null,
      gallery: mergedGallery,
      logo: isUsableMedia(venture.logo) ? venture.logo : (isUsableMedia(priorMeta.logo) ? priorMeta.logo : null),
    });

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
    const plain = row.get({ plain: true });
    const meta = plain.metadata && typeof plain.metadata === 'object' ? { ...plain.metadata } : {};
    await row.update({
      isActive: false,
      lifecycleStatus: 'Inactive',
      publishStatus: 'UNPUBLISHED',
      showOnWebsite: false,
      metadata: {
        ...meta,
        syncedFromAdmin: meta.syncedFromAdmin === true,
        source: meta.source || 'admin',
      },
    });
    return row;
  }

  /**
   * Remove admin-synced catalog rows that no longer exist in Admin ERP storage.
   * When allowedRefIds is empty, unpublish all admin-synced ventures on the website.
   */
  async reconcileAdminCatalog(allowedRefIds = []) {
    const allowed = new Set(
      (allowedRefIds || []).map((id) => String(id || '').trim()).filter(Boolean)
    );
    const rows = await CompanyVenture.findAll();
    let deactivated = 0;

    for (const row of rows) {
      const plain = row.get({ plain: true });
      if (!this.isAdminSyncedCatalog(plain)) continue;
      if (allowed.has(plain.refId)) continue;
      await this.softDeleteByRef(plain.refId);
      deactivated += 1;
    }

    return { deactivated, kept: allowed.size };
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
    // Never wipe durable media/amenities that already exist on the row.
    if (nameChanged && !trusted) {
      const hasUsableMedia = [
        nextMeta.banner,
        nextMeta.cover,
        nextMeta.thumbnail,
        nextMeta.image,
        ...(Array.isArray(nextMeta.gallery) ? nextMeta.gallery : []),
      ].some((url) => isUsableMedia(url));

      if (!hasUsableMedia) {
        patch.city = null;
        patch.district = null;
        patch.locality = null;
        patch.propertyType = plain.propertyType || null;
        patch.basePrice = null;
        patch.currentPrice = null;
        patch.cover = null;
        patch.banner = null;
        nextMeta.description = null;
        nextMeta.shortDescription = null;
        nextMeta.detailedDescription = null;
        nextMeta.image = null;
        nextMeta.banner = null;
        nextMeta.cover = null;
        nextMeta.thumbnail = null;
        nextMeta.gallery = [];
        nextMeta.logo = null;
        nextMeta.ignoreSeedProfile = true;
      }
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

  /** Automated module verification fixtures (e.g. VNT-M3-PAY) — never public. */
  isAutomatedTestRef(refId) {
    const id = String(refId || '').trim();
    if (!id) return false;
    return /^VNT-M\d+-/i.test(id) || /^LYT-M\d+-/i.test(id);
  }

  /** Only ventures synced from Admin ERP should appear on the public website. */
  isAdminSyncedCatalog(plain) {
    if (!plain) return false;
    const meta = plain.metadata && typeof plain.metadata === 'object' ? plain.metadata : {};
    return meta.syncedFromAdmin === true || meta.source === 'admin';
  }

  /**
   * Unpublish automated test / inventory-only catalog rows left by backend verify scripts.
   */
  async unpublishNonAdminCatalogRows() {
    const rows = await CompanyVenture.findAll();
    let unpublished = 0;

    for (const row of rows) {
      const plain = row.get({ plain: true });
      const meta = plain.metadata && typeof plain.metadata === 'object' ? plain.metadata : {};
      const isTest = this.isAutomatedTestRef(plain.refId);
      const isAdmin = this.isAdminSyncedCatalog(plain);
      const isInventoryOrSeed = meta.source === 'inventory' || meta.source === 'seed';

      if (!isTest && (isAdmin || !isInventoryOrSeed)) continue;

      await row.update({
        isActive: false,
        lifecycleStatus: 'Inactive',
        publishStatus: 'UNPUBLISHED',
        showOnWebsite: false,
        metadata: {
          ...meta,
          showOnWebsite: false,
          unpublishReason: isTest ? 'automated-test-fixture' : 'non-admin-inventory',
        },
      });
      unpublished += 1;
    }

    return { unpublished };
  }

  /**
   * Whether a company_ventures row should appear on the public website.
   * Layout / plots are optional — publish flags alone control visibility.
   */
  isWebsiteVisible(plain) {
    if (!plain) return false;
    if (plain.isActive === false) return false;

    const meta = plain.metadata && typeof plain.metadata === 'object' ? plain.metadata : {};
    const showOnWebsite = plain.showOnWebsite != null
      ? plain.showOnWebsite !== false
      : meta.showOnWebsite !== false;
    if (!showOnWebsite) return false;

    const publishStatus = String(plain.publishStatus || meta.publishStatus || '').toUpperCase();
    if (publishStatus === 'UNPUBLISHED' || publishStatus === 'DRAFT') return false;

    if (!publishStatus) {
      const lifecycle = String(plain.lifecycleStatus || meta.status || 'Active');
      if (lifecycle === 'Draft' || lifecycle === 'Inactive') return false;
    }

    return true;
  }

  /**
   * Public website catalog — Venture is the primary entity.
   * Published / showOnWebsite catalog rows appear immediately (no Layout/Plot required).
   * Plot stats and layouts are enrichment only. Inventory-only refs with plots remain for BC.
   */
  async listPublishedForWebsite() {
    const catalogRows = await CompanyVenture.findAll({
      where: { isActive: true },
      order: [
        ['displayOrder', 'ASC'],
        ['name', 'ASC'],
      ],
    });

    const catalogItems = [];

    catalogRows.forEach((row) => {
      const plain = row.get({ plain: true });
      if (!this.isWebsiteVisible(plain)) return;
      if (!this.isAdminSyncedCatalog(plain)) return;
      if (this.isAutomatedTestRef(plain.refId)) return;
      catalogItems.push({
        refId: plain.refId,
        inventoryName: plain.name,
        row,
        plain,
      });
    });

    const allRefs = catalogItems.map((item) => item.refId);

    if (!allRefs.length) return [];

    const [statsByRef, namesByRef, layoutRows] = await Promise.all([
      this.getPlotStatsByVentureRefs(allRefs),
      this.getInventoryNameByRefs(allRefs),
      PlotLayoutConfiguration.findAll({
        where: { ventureRef: { [Op.in]: allRefs } },
      }),
    ]);

    const layoutCountByRef = new Map();
    const layoutMediaByRef = new Map();
    layoutRows.forEach((row) => {
      const plain = row.get({ plain: true });
      if (!plain.ventureRef) return;
      layoutCountByRef.set(
        plain.ventureRef,
        (layoutCountByRef.get(plain.ventureRef) || 0) + 1
      );
      const marketing = extractLayoutMarketing(plain);
      const bucket = layoutMediaByRef.get(plain.ventureRef) || [];
      [
        marketing.image,
        marketing.banner,
        marketing.thumbnail,
        ...(Array.isArray(marketing.gallery) ? marketing.gallery : []),
      ].forEach((url) => {
        if (isUsableMedia(url)) bucket.push(url.trim());
      });
      layoutMediaByRef.set(plain.ventureRef, bucket);
    });

    const items = catalogItems.map((item) => {
      const stats = statsByRef.get(item.refId) || emptyStats();
      const inventoryName = namesByRef.get(item.refId) || item.plain?.name || item.refId;
      return {
        ...item,
        inventoryName,
        stats,
        layoutCount: layoutCountByRef.get(item.refId) || 0,
        layouts: [],
        layoutMediaFallback: uniqueMedia(layoutMediaByRef.get(item.refId) || []),
      };
    });

    return items.sort((a, b) => {
      const orderA = Number(a.plain?.displayOrder ?? a.plain?.metadata?.displayOrder ?? 0) || 0;
      const orderB = Number(b.plain?.displayOrder ?? b.plain?.metadata?.displayOrder ?? 0) || 0;
      if (orderA !== orderB) return orderA - orderB;
      return String(a.inventoryName).localeCompare(String(b.inventoryName));
    });
  }

  async getPublishedForWebsite(refId) {
    const id = trimText(refId);
    if (!id) return null;

    const row = await CompanyVenture.findOne({ where: { refId: id } });
    if (row) {
      const plain = row.get({ plain: true });
      if (!this.isWebsiteVisible(plain)) return null;
      if (!this.isAdminSyncedCatalog(plain)) return null;
      if (this.isAutomatedTestRef(plain.refId)) return null;

      const [statsByRef, namesByRef, layoutRows] = await Promise.all([
        this.getPlotStatsByVentureRefs([id]),
        this.getInventoryNameByRefs([id]),
        PlotLayoutConfiguration.findAll({ where: { ventureRef: id } }),
      ]);

      const layoutMediaFallback = [];
      layoutRows.forEach((layoutRow) => {
        const marketing = extractLayoutMarketing(layoutRow.get({ plain: true }));
        [
          marketing.image,
          marketing.banner,
          marketing.thumbnail,
          ...(Array.isArray(marketing.gallery) ? marketing.gallery : []),
        ].forEach((url) => {
          if (isUsableMedia(url)) layoutMediaFallback.push(url.trim());
        });
      });

      return {
        refId: id,
        inventoryName: namesByRef.get(id) || plain.name || id,
        stats: statsByRef.get(id) || emptyStats(),
        row,
        plain,
        layoutCount: layoutRows.length,
        layoutMediaFallback: uniqueMedia(layoutMediaFallback),
      };
    }

    return null;
  }

  trustCatalogProfile(plain, inventoryName) {
    if (!plain) return false;
    const meta = plain.metadata && typeof plain.metadata === 'object' ? plain.metadata : {};
    if (meta.syncedFromAdmin === true || meta.source === 'admin') return true;
    // Catalog-published ventures are trusted even before layouts/plots exist.
    if (plain.publishStatus === 'PUBLISHED' || plain.showOnWebsite === true) return true;
    if (meta.ignoreSeedProfile === true) {
      // Still trust inventory rows that already carry usable admin-like media.
      const hasMedia = [
        meta.banner,
        meta.cover,
        meta.thumbnail,
        meta.image,
        plain.banner,
        plain.cover,
        ...(Array.isArray(meta.gallery) ? meta.gallery : []),
      ].some((url) => isUsableMedia(url));
      const hasAmenities = normalizeAmenities(meta.amenities).length > 0;
      if (hasMedia || hasAmenities || meta.description || meta.shortDescription || plain.shortDescription || plain.detailedDescription) return true;
      return false;
    }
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
    const locality = trusted
      ? (plain.locality || meta.village || meta.locality || null)
      : null;
    const country = trusted ? (plain.country || meta.country || 'India') : null;
    const address = trusted ? (plain.address || meta.address || null) : null;
    const landmark = trusted ? (plain.landmark || meta.landmark || null) : null;

    const cover = trusted
      ? (
        [plain.cover, meta.cover, meta.thumbnail, plain.banner, meta.banner]
          .find((url) => isUsableMedia(url)) || null
      )
      : null;

    const galleryImages = trusted
      ? uniqueMedia([
        plain.banner || meta.banner,
        cover,
        meta.image,
        ...(Array.isArray(meta.gallery) ? meta.gallery : []),
        meta.layoutPlan,
        meta.masterPlan,
      ].filter((url) => {
        if (!isUsableMedia(url)) return false;
        const lower = url.toLowerCase();
        return !lower.includes('.pdf') && !lower.startsWith('data:application/pdf');
      }))
      : [];

    // If venture media is empty, borrow layout marketing images (list + detail BC).
    if (!galleryImages.length) {
      const fallback = [
        ...(Array.isArray(item.layoutMediaFallback) ? item.layoutMediaFallback : []),
      ];
      if (Array.isArray(item.layouts)) {
        item.layouts.forEach((layout) => {
          fallback.push(
            layout?.image,
            layout?.banner,
            layout?.thumbnail,
            ...(Array.isArray(layout?.gallery) ? layout.gallery : [])
          );
        });
      }
      uniqueMedia(fallback).forEach((url) => {
        if (!String(url).toLowerCase().includes('.pdf')) galleryImages.push(url);
      });
    }

    const image = galleryImages[0] || null;
    const catalogRate = trusted
      ? Number(
        plain.pricePerSqYard
          ?? meta.pricePerSqYard
          ?? plain.currentPrice
          ?? meta.currentPrice
          ?? plain.basePrice
          ?? meta.basePrice
          ?? 0
      ) || 0
      : 0;

    const hasPlots = Number(stats.totalPlots || 0) > 0;
    const layouts = Array.isArray(item.layouts) ? item.layouts : [];
    const layoutCount = Number(item.layoutCount != null ? item.layoutCount : layouts.length) || 0;
    const hasLayouts = layoutCount > 0 || layouts.length > 0;
    const primaryLayout = layouts[0] || null;
    const availabilityStatus = hasLayouts ? 'LIVE' : 'COMING_SOON';

    // Starting price: prefer live inventory rates when plots exist, else list rate.
    const startingPrice = hasPlots
      ? (stats.minRatePerSqYard || stats.startingPrice || catalogRate || 0)
      : (catalogRate || 0);
    const nearbyPlaces = trusted ? buildNearbyPlaces(meta) : buildNearbyPlaces({});
    const hasNearby = Object.values(nearbyPlaces).some((value) => (
      Array.isArray(value) ? value.length > 0 : Boolean(value)
    ));

    const latitude = trusted ? trimText(plain.latitude || meta.latitude) : null;
    const longitude = trusted ? trimText(plain.longitude || meta.longitude) : null;
    const mapUrl = trusted
      ? (trimText(plain.mapUrl || meta.mapUrl)
        || (latitude && longitude
          ? `https://www.google.com/maps?q=${encodeURIComponent(`${latitude},${longitude}`)}`
          : null))
      : null;

    const introVideo = trusted
      ? (trimText(plain.introVideo || meta.introVideo) || uniqueMedia(meta.videos || [])[0] || null)
      : null;
    const maintenanceCharges = trusted
      ? (Number(plain.maintenanceCharges ?? meta.maintenanceCharges ?? meta.developmentCharges ?? 0) || null)
      : null;
    const priceVisibility = trusted
      ? (plain.priceVisibility || meta.priceVisibility || 'PUBLIC')
      : 'PUBLIC';
    const hidePrice = String(priceVisibility).toUpperCase() === 'HIDDEN';
    const projectType = trusted
      ? (plain.propertyType || meta.projectType || meta.propertyType || 'Open Plots')
      : 'Open Plots';

    const plotStatistics = hasPlots
      ? {
        total: stats.totalPlots,
        available: stats.availablePlots,
        reserved: stats.reservedPlots,
        booked: stats.bookedPlots,
        sold: stats.soldPlots,
        blocked: stats.blockedPlots,
        registered: stats.registeredPlots || 0,
      }
      : null;

    const lifecycleStatus = trusted
      ? (plain.lifecycleStatus || meta.status || (plain.isActive === false ? 'Inactive' : 'Active'))
      : (plain.isActive === false ? 'Inactive' : 'Active');

    return {
      id: item.refId,
      refId: item.refId,
      name,
      shortName: trusted ? (meta.shortName || null) : null,
      code: trusted ? (plain.code || meta.projectCode || meta.code || null) : null,
      projectCode: trusted ? (plain.code || meta.projectCode || meta.code || null) : null,
      developer: trusted ? (meta.developer || null) : null,
      country,
      state: state || null,
      district,
      city,
      locality,
      village: locality,
      address,
      landmark,
      propertyType: projectType,
      projectType,
      status: availabilityStatus === 'COMING_SOON' ? 'Coming Soon' : lifecycleStatus,
      lifecycleStatus,
      availabilityStatus,
      description: trusted
        ? (plain.detailedDescription || meta.detailedDescription || meta.description || null)
        : null,
      shortDescription: trusted
        ? (plain.shortDescription || meta.shortDescription || null)
        : null,
      detailedDescription: trusted
        ? (plain.detailedDescription || meta.detailedDescription || meta.description || null)
        : null,
      totalArea: trusted ? (meta.totalArea || meta.totalAreaAcres || null) : null,
      launchDate: trusted ? (plain.launchDate || meta.launchDate || null) : null,
      possessionDate: trusted
        ? (plain.possessionDate || meta.possessionDate || meta.possession || null)
        : null,
      facing: trusted ? (meta.facing || null) : null,
      developmentStatus: trusted ? (meta.developmentStatus || meta.status || null) : null,
      numberOfBlocks: trusted
        ? (meta.numberOfBlocks || meta.blocks || meta.totalBlocks || null)
        : null,
      highlights: trusted && Array.isArray(meta.highlights)
        ? meta.highlights.filter((entry) => typeof entry === 'string' && entry.trim())
        : [],
      basePrice: trusted && !hidePrice
        ? (Number(plain.basePrice ?? meta.basePrice ?? catalogRate ?? 0) || null)
        : null,
      currentPrice: trusted && !hidePrice
        ? (Number(plain.currentPrice ?? meta.currentPrice ?? catalogRate ?? 0) || null)
        : null,
      pricePerSqYard: trusted && !hidePrice
        ? (Number(plain.pricePerSqYard ?? meta.pricePerSqYard ?? catalogRate ?? 0) || null)
        : null,
      registrationCharges: trusted
        ? (Number(plain.registrationCharges ?? meta.registrationCharges ?? 0) || null)
        : null,
      maintenanceCharges,
      developmentCharges: maintenanceCharges,
      priceVisibility,
      startingPrice: hidePrice ? null : (startingPrice || null),
      approvalType: trusted ? (meta.approvalType || meta.approval || null) : null,
      approval: trusted ? (meta.approval || meta.approvalType || null) : null,
      dtcpNumber: trusted ? (meta.dtcp || meta.dtcpNumber || null) : null,
      reraNumber: trusted ? (meta.rera || meta.reraNumber || null) : null,
      approvalNumber: trusted ? (meta.approvalNumber || null) : null,
      registration: trusted ? (meta.registration || null) : null,
      readyToRegister: trusted ? Boolean(meta.readyToRegister) : false,
      image,
      banner: trusted && isUsableMedia(plain.banner || meta.banner)
        ? (plain.banner || meta.banner)
        : image,
      cover: cover || image,
      thumbnail: cover || image,
      logo: trusted && isUsableMedia(meta.logo) ? meta.logo : null,
      gallery: galleryImages,
      introVideo,
      videos: trusted
        ? uniqueMedia(introVideo ? [introVideo, ...(meta.videos || [])] : (meta.videos || meta.videoGallery || []))
        : [],
      images360: trusted ? uniqueMedia(meta.images360 || meta.media360 || meta.tour360 || []) : [],
      layoutPlan: trusted && isUsableMedia(meta.layoutPlan) ? meta.layoutPlan : null,
      masterPlan: trusted && isUsableMedia(meta.masterPlan) ? meta.masterPlan : null,
      brochure: trusted && isUsableMedia(plain.brochure || meta.brochure)
        ? (plain.brochure || meta.brochure)
        : null,
      documents: trusted ? buildDocuments({ ...meta, brochure: plain.brochure || meta.brochure }) : [],
      amenities: trusted ? normalizeAmenities(meta.amenities) : [],
      specifications: trusted
        ? (
          Array.isArray(meta.specifications)
            ? meta.specifications.filter((entry) => {
              if (typeof entry === 'string') return Boolean(entry.trim());
              if (entry && typeof entry === 'object') {
                return Boolean(trimText(entry.label || entry.name || entry.key || entry.value));
              }
              return false;
            }).map((entry) => {
              if (typeof entry === 'string') return { label: entry.trim(), value: null };
              return {
                label: trimText(entry.label || entry.name || entry.key) || 'Specification',
                value: trimText(entry.value || entry.detail || entry.description),
              };
            })
            : []
        )
        : [],
      infrastructure: trusted && Array.isArray(meta.infrastructure) ? meta.infrastructure : [],
      landmarks: trusted ? normalizeLandmarks(meta.landmarks || landmark) : [],
      nearbyPlaces: hasNearby ? nearbyPlaces : null,
      latitude,
      longitude,
      mapUrl,
      location: [locality, city, district, state].filter(Boolean).join(', ') || null,
      contact: trusted ? buildContact(meta) : null,
      salesContact: trusted ? buildContact(meta) : null,
      slug: trusted ? (plain.slug || meta.slug || null) : null,
      metaTitle: trusted ? (plain.metaTitle || meta.metaTitle || null) : null,
      metaDescription: trusted ? (plain.metaDescription || meta.metaDescription || null) : null,
      keywords: trusted ? (plain.keywords || meta.keywords || null) : null,
      featured: trusted ? Boolean(plain.featured ?? meta.featured) : false,
      showOnWebsite: trusted ? (plain.showOnWebsite !== false && meta.showOnWebsite !== false) : true,
      publishStatus: trusted
        ? (plain.publishStatus || meta.publishStatus || 'PUBLISHED')
        : 'PUBLISHED',
      displayOrder: Number(plain.displayOrder ?? meta.displayOrder ?? 0) || 0,
      // Child modules — always present; empty/null when unavailable
      layout: primaryLayout,
      layouts,
      layoutCount,
      plots: [],
      hasLayouts,
      hasPlots,
      totalPlots: hasPlots ? stats.totalPlots : null,
      availablePlots: hasPlots ? stats.availablePlots : null,
      reservedPlots: hasPlots ? stats.reservedPlots : null,
      bookedPlots: hasPlots ? stats.bookedPlots : null,
      soldPlots: hasPlots ? stats.soldPlots : null,
      blockedPlots: hasPlots ? stats.blockedPlots : null,
      registeredPlots: hasPlots ? (stats.registeredPlots || 0) : null,
      statistics: plotStatistics,
      stats: plotStatistics,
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
