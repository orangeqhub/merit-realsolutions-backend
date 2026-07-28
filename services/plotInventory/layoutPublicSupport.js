'use strict';

const { PlotLayoutConfiguration, PlotInventoryPlot } = require('../../models');
const layoutConfigSaveService = require('./layoutConfigSaveService');
const layoutModularConfig = require('./layoutModularConfig');
const layoutValidationService = require('./layoutValidationService');

function trimText(value) {
  const text = String(value == null ? '' : value).trim();
  return text || null;
}

function isUsableMedia(value) {
  if (!value || typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('blob:')) return false;
  return true;
}

function pickMedia(value) {
  if (!isUsableMedia(value)) return null;
  return value.trim();
}

function normalizeGallery(list = []) {
  if (!Array.isArray(list)) return [];
  return [...new Set(list.map(pickMedia).filter(Boolean))];
}

/**
 * Ensure a PlotLayoutConfiguration row exists for Excel / inventory-backed layouts.
 * Marketing media is stored under configuration.media for the public website.
 * Dual-writes modular config sections for runtime BC.
 */
async function ensureLayoutConfiguration({
  layoutId,
  layoutName = null,
  ventureId = null,
  ventureName = null,
  configuration = null,
  media = null,
  amenities = null,
  specifications = null,
  userId = null,
  transaction = null,
  operation = 'profile',
  generationConfig = undefined,
  renderConfig = undefined,
  editorConfig = undefined,
  profileFields = null,
} = {}) {
  const layoutRef = layoutValidationService.requireLayoutRef(layoutId);

  const existing = await PlotLayoutConfiguration.findOne({
    where: { layoutRef },
    transaction,
  });

  const existingPlain = existing ? existing.get({ plain: true }) : null;
  const existingConfig = layoutModularConfig.readLegacyConfiguration(existingPlain);

  const incomingConfig = configuration && typeof configuration === 'object'
    ? { ...configuration }
    : {};

  const existingMedia = existingConfig.media && typeof existingConfig.media === 'object'
    ? { ...existingConfig.media }
    : {};
  const incomingMedia = media && typeof media === 'object' ? media : {};

  const nextMedia = {
    banner: pickMedia(incomingMedia.banner) || pickMedia(existingMedia.banner) || null,
    thumbnail: pickMedia(incomingMedia.thumbnail) || pickMedia(existingMedia.thumbnail) || null,
    layoutPlan: pickMedia(incomingMedia.layoutPlan) || pickMedia(existingMedia.layoutPlan) || null,
    masterPlan: pickMedia(incomingMedia.masterPlan) || pickMedia(existingMedia.masterPlan) || null,
    gallery: normalizeGallery(
      incomingMedia.gallery?.length ? incomingMedia.gallery : (existingMedia.gallery || [])
    ),
  };

  if (!nextMedia.thumbnail && nextMedia.banner) nextMedia.thumbnail = nextMedia.banner;
  if (!nextMedia.gallery.length && nextMedia.banner) nextMedia.gallery = [nextMedia.banner];

  const nextConfiguration = {
    ...existingConfig,
    ...incomingConfig,
    source: incomingConfig.source || existingConfig.source || 'inventory',
    media: nextMedia,
  };

  if (amenities != null) nextConfiguration.amenities = amenities;
  if (specifications != null) nextConfiguration.specifications = specifications;

  const resolvedProfile = profileFields && typeof profileFields === 'object'
    ? { ...profileFields }
    : {};

  // Prefer explicit layoutNumber, then phase from config, then existing.
  if (resolvedProfile.layoutNumber == null || resolvedProfile.layoutNumber === '') {
    const fromPhase = trimText(incomingConfig.phase)
      || trimText(existingPlain?.layoutNumber)
      || trimText(existingConfig.phase);
    if (fromPhase) resolvedProfile.layoutNumber = fromPhase;
  }

  const payload = layoutConfigSaveService.buildConfigurationRecord({
    layoutRef,
    layoutName: trimText(layoutName) || existingPlain?.layoutName || layoutRef,
    ventureRef: trimText(ventureId) || existingPlain?.ventureRef || null,
    ventureName: trimText(ventureName) || existingPlain?.ventureName || null,
    configuration: nextConfiguration,
    userId,
    existing: existingPlain,
    operation: existingPlain ? operation : (operation === 'import' ? 'import' : 'create'),
    generationConfig,
    renderConfig,
    editorConfig,
    profileFields: Object.keys(resolvedProfile).length ? resolvedProfile : null,
    engineMode: resolvedProfile.engineMode,
    lifecycleStatus: resolvedProfile.lifecycleStatus,
    createdFrom: resolvedProfile.createdFrom,
  });

  // Sync common typed media columns from resolved media (additive; APIs unchanged).
  if (nextMedia.thumbnail) payload.thumbnail = nextMedia.thumbnail;
  if (nextMedia.banner) payload.websiteImage = nextMedia.banner;
  if (nextMedia.masterPlan || nextMedia.layoutPlan) {
    payload.masterPlanImage = nextMedia.masterPlan || nextMedia.layoutPlan;
  }

  if (existing) {
    await existing.update(payload, { transaction });
    return existing.reload({ transaction });
  }

  return PlotLayoutConfiguration.create(payload, { transaction });
}

/**
 * Build public layout configs for a venture from configuration rows,
 * falling back to distinct layoutRef values in plot_inventory_plots.
 */
async function resolveLayoutsForVenture(ventureRef) {
  const ref = trimText(ventureRef);
  if (!ref) return [];

  const configs = await PlotLayoutConfiguration.findAll({
    where: { ventureRef: ref },
    order: [['layoutName', 'ASC']],
  });

  if (configs.length) return configs;

  const plotRows = await PlotInventoryPlot.findAll({
    where: { ventureRef: ref },
    attributes: ['layoutRef', 'layoutName', 'ventureRef', 'ventureName'],
    raw: true,
  });

  const byLayout = new Map();
  plotRows.forEach((row) => {
    if (!row.layoutRef || byLayout.has(row.layoutRef)) return;
    byLayout.set(row.layoutRef, row);
  });

  const created = [];
  for (const row of byLayout.values()) {
    const config = await ensureLayoutConfiguration({
      layoutId: row.layoutRef,
      layoutName: row.layoutName || row.layoutRef,
      ventureId: row.ventureRef || ref,
      ventureName: row.ventureName,
      configuration: { source: 'excel' },
      operation: 'import',
    });
    if (config) created.push(config);
  }

  return created;
}

function extractLayoutMarketing(configPlain = {}) {
  const runtime = layoutConfigSaveService.resolveRuntimeConfig(configPlain);
  const configuration = runtime.configuration;
  const media = configuration.media && typeof configuration.media === 'object'
    ? configuration.media
    : {};

  const banner = pickMedia(media.banner)
    || pickMedia(configuration.banner)
    || pickMedia(configPlain.websiteImage)
    || null;
  const thumbnail = pickMedia(media.thumbnail)
    || pickMedia(configuration.thumbnail)
    || pickMedia(configPlain.thumbnail)
    || banner;
  const gallery = normalizeGallery(
    media.gallery?.length
      ? media.gallery
      : (Array.isArray(configuration.gallery) ? configuration.gallery : (banner ? [banner] : []))
  );

  return {
    image: thumbnail || banner || gallery[0] || null,
    banner,
    thumbnail,
    gallery,
    layoutPlan: pickMedia(media.layoutPlan) || pickMedia(configuration.layoutPlan) || null,
    masterPlan: pickMedia(media.masterPlan)
      || pickMedia(configuration.masterPlan)
      || pickMedia(configPlain.masterPlanImage)
      || null,
    amenities: Array.isArray(configuration.amenities)
      ? configuration.amenities
      : (configuration.amenities && typeof configuration.amenities === 'object'
        ? Object.entries(configuration.amenities)
          .filter(([, enabled]) => enabled === true)
          .map(([key]) => key)
        : []),
    specifications: Array.isArray(configuration.specifications)
      ? configuration.specifications
      : [],
  };
}

module.exports = {
  ensureLayoutConfiguration,
  resolveLayoutsForVenture,
  extractLayoutMarketing,
};
