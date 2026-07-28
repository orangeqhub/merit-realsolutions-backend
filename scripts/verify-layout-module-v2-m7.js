'use strict';

/**
 * Milestone 7 verification — profile persistence + website visibility + runtime fallbacks.
 */
require('dotenv').config();

const { sequelize, PlotLayoutConfiguration } = require('../models');
const { ensureLayoutConfiguration } = require('../services/plotInventory/layoutPublicSupport');
const layoutConfigSaveService = require('../services/plotInventory/layoutConfigSaveService');
const layoutDtoMapper = require('../services/plotInventory/layoutDtoMapper');
const plotInventoryPublicService = require('../services/plotInventory/plotInventoryPublicService');
const { isWebsiteVisibleLifecycle } = require('../constants/layout');

const LAYOUT_REF = process.env.M7_LAYOUT_REF || 'LYT-M7-VERIFY';
const VENTURE_REF = process.env.M7_VENTURE_REF || 'VNT-2001';

const PERSIST_FIELDS = [
  'layoutType', 'layoutCode', 'layoutNumber', 'displayOrder', 'description',
  'canvasWidth', 'canvasHeight', 'defaultZoom', 'minZoom', 'maxZoom',
  'coordinateSystem', 'rotation', 'scale',
  'engineMode', 'lifecycleStatus',
  'version', 'revision', 'parentLayoutRef', 'createdFrom',
];

const WEBSITE_META = [
  'layoutType', 'engineMode', 'lifecycleStatus', 'version', 'revision', 'isLocked',
];

function assertEq(failures, label, actual, expected) {
  const a = actual == null ? actual : String(actual);
  const e = expected == null ? expected : String(expected);
  if (a !== e) failures.push(`${label}: expected=${expected} actual=${actual}`);
}

async function main() {
  const failures = [];
  await sequelize.authenticate();

  const profileInput = {
    layoutType: 'PHASE',
    layoutCode: 'M7-CODE',
    layoutNumber: 'Phase M7',
    displayOrder: 42,
    description: 'Milestone 7 persistence check',
    canvasWidth: 1920,
    canvasHeight: 1080,
    defaultZoom: 17,
    minZoom: 12,
    maxZoom: 22,
    coordinateSystem: 'WGS84',
    rotation: 15,
    scale: 1.5,
    engineMode: 'LEAFLET',
    lifecycleStatus: 'PUBLISHED',
    version: 3,
    revision: 7,
    parentLayoutRef: null,
    createdFrom: 'MANUAL',
  };

  // 1) Profile upsert persistence round-trip
  const saved = await ensureLayoutConfiguration({
    layoutId: LAYOUT_REF,
    layoutName: 'M7 Verify Layout',
    ventureId: VENTURE_REF,
    ventureName: 'M7 Venture',
    configuration: {
      source: 'admin',
      phase: profileInput.layoutNumber,
      description: profileInput.description,
      media: { banner: null, thumbnail: null, gallery: [] },
    },
    profileFields: profileInput,
    userId: null,
  });

  const reloaded = await PlotLayoutConfiguration.findOne({ where: { layoutRef: LAYOUT_REF } });
  if (!reloaded) failures.push('reload_missing');
  const plain = reloaded.get({ plain: true });

  for (const key of PERSIST_FIELDS) {
    if (key === 'parentLayoutRef') {
      if (plain.parentLayoutRef != null) failures.push('parentLayoutRef_not_null');
      continue;
    }
    if (plain[key] == null || plain[key] === '') {
      failures.push(`persist_missing:${key}`);
      continue;
    }
    if (['displayOrder', 'canvasWidth', 'canvasHeight', 'version', 'revision',
      'defaultZoom', 'minZoom', 'maxZoom', 'rotation', 'scale'].includes(key)) {
      if (Number(plain[key]) !== Number(profileInput[key])) {
        failures.push(`persist_mismatch:${key}:${plain[key]}!=${profileInput[key]}`);
      }
    } else if (String(plain[key]) !== String(profileInput[key])) {
      failures.push(`persist_mismatch:${key}:${plain[key]}!=${profileInput[key]}`);
    }
  }

  const adminDto = layoutDtoMapper.toAdminLayoutDto(plain);
  for (const key of PERSIST_FIELDS) {
    if (key === 'parentLayoutRef') continue;
    if (adminDto[key] == null && adminDto[key] !== 0) failures.push(`admin_dto_missing:${key}`);
  }

  // 2) Dual-write / runtime never-null configs
  const runtime = layoutConfigSaveService.resolveRuntimeConfig(plain);
  for (const key of ['configuration', 'generationConfig', 'renderConfig', 'editorConfig', 'legacyConfig']) {
    if (!runtime[key] || typeof runtime[key] !== 'object') failures.push(`runtime_null:${key}`);
  }
  if (!plain.configuration || typeof plain.configuration !== 'object') {
    failures.push('configuration_column_missing');
  }

  // 3) Website reads metadata + Leaflet still via configuration
  const publicDetail = await plotInventoryPublicService.getLayoutDetail(LAYOUT_REF);
  for (const key of WEBSITE_META) {
    if (!(key in publicDetail)) failures.push(`website_meta_missing:${key}`);
  }
  assertEq(failures, 'website_layoutType', publicDetail.layoutType, 'PHASE');
  assertEq(failures, 'website_engineMode', publicDetail.engineMode, 'LEAFLET');
  assertEq(failures, 'website_lifecycle', publicDetail.lifecycleStatus, 'PUBLISHED');
  assertEq(failures, 'website_version', publicDetail.version, 3);
  assertEq(failures, 'website_revision', publicDetail.revision, 7);
  if (!publicDetail.configuration || typeof publicDetail.configuration !== 'object') {
    failures.push('website_configuration_missing');
  }

  // 4) Lifecycle visibility — DRAFT hidden, PUBLISHED visible
  await ensureLayoutConfiguration({
    layoutId: LAYOUT_REF,
    layoutName: 'M7 Verify Layout',
    ventureId: VENTURE_REF,
    ventureName: 'M7 Venture',
    profileFields: { lifecycleStatus: 'DRAFT' },
  });
  try {
    await plotInventoryPublicService.getLayoutDetail(LAYOUT_REF);
    failures.push('draft_still_visible_detail');
  } catch (err) {
    if (err.status !== 404) failures.push(`draft_detail_status:${err.status}`);
  }

  const listDraft = await plotInventoryPublicService.listLayoutsByVenture(VENTURE_REF);
  if (listDraft.some((l) => l.layoutId === LAYOUT_REF || l.id === LAYOUT_REF)) {
    failures.push('draft_still_visible_list');
  }

  await ensureLayoutConfiguration({
    layoutId: LAYOUT_REF,
    layoutName: 'M7 Verify Layout',
    ventureId: VENTURE_REF,
    ventureName: 'M7 Venture',
    profileFields: { lifecycleStatus: 'PUBLISHED' },
  });
  const listPublished = await plotInventoryPublicService.listLayoutsByVenture(VENTURE_REF);
  if (!listPublished.some((l) => l.layoutId === LAYOUT_REF || l.id === LAYOUT_REF)) {
    failures.push('published_missing_from_list');
  }

  // 5) Locked layout still website-visible
  await PlotLayoutConfiguration.update(
    { isLocked: true, lockedReason: 'M7_TEST', lockedAt: new Date() },
    { where: { layoutRef: LAYOUT_REF } }
  );
  const lockedDetail = await plotInventoryPublicService.getLayoutDetail(LAYOUT_REF);
  if (!lockedDetail.isLocked) failures.push('locked_flag_not_exposed');
  if (!lockedDetail.configuration) failures.push('locked_configuration_missing');

  // 6) Non-LEAFLET engineMode stored/exposed without changing configuration shape
  await ensureLayoutConfiguration({
    layoutId: LAYOUT_REF,
    layoutName: 'M7 Verify Layout',
    ventureId: VENTURE_REF,
    ventureName: 'M7 Venture',
    profileFields: { engineMode: 'SVG', lifecycleStatus: 'PUBLISHED' },
  });
  const svgDetail = await plotInventoryPublicService.getLayoutDetail(LAYOUT_REF);
  assertEq(failures, 'svg_engine_exposed', svgDetail.engineMode, 'SVG');
  if (!svgDetail.configuration || typeof svgDetail.configuration !== 'object') {
    failures.push('svg_still_needs_configuration');
  }

  // Restore LEAFLET for cleanliness
  await ensureLayoutConfiguration({
    layoutId: LAYOUT_REF,
    layoutName: 'M7 Verify Layout',
    ventureId: VENTURE_REF,
    ventureName: 'M7 Venture',
    profileFields: { engineMode: 'LEAFLET', lifecycleStatus: 'PUBLISHED' },
  });

  // 7) Old-layout fallback: null modular sections still resolve
  const emptyRuntime = layoutConfigSaveService.resolveRuntimeConfig({
    layoutRef: 'LEGACY',
    configuration: { phase: 'Phase 1', source: 'excel' },
    generationConfig: null,
    renderConfig: null,
    editorConfig: null,
    legacyConfig: null,
    engineMode: null,
  });
  for (const key of ['configuration', 'generationConfig', 'renderConfig', 'editorConfig', 'legacyConfig']) {
    if (!emptyRuntime[key] || typeof emptyRuntime[key] !== 'object') {
      failures.push(`legacy_runtime_null:${key}`);
    }
  }

  // 8) Visibility helper sanity
  if (!isWebsiteVisibleLifecycle('PUBLISHED') || !isWebsiteVisibleLifecycle('ACTIVE')) {
    failures.push('visibility_helper_published');
  }
  if (isWebsiteVisibleLifecycle('DRAFT') || isWebsiteVisibleLifecycle('ARCHIVED')) {
    failures.push('visibility_helper_hidden');
  }

  // Existing production layout still loads (if present)
  const existing = await PlotLayoutConfiguration.findOne({
    where: { layoutRef: 'LYT-3001' },
  });
  if (existing) {
    const oldPlain = existing.get({ plain: true });
    if (isWebsiteVisibleLifecycle(oldPlain.lifecycleStatus) || !oldPlain.lifecycleStatus) {
      const oldDetail = await plotInventoryPublicService.getLayoutDetail('LYT-3001');
      for (const key of WEBSITE_META) {
        if (!(key in oldDetail)) failures.push(`old_layout_meta_missing:${key}`);
      }
      if (!oldDetail.configuration) failures.push('old_layout_configuration');
      console.log('old_layout_ok', {
        layoutId: oldDetail.layoutId,
        lifecycleStatus: oldDetail.lifecycleStatus,
        engineMode: oldDetail.engineMode,
        isLocked: oldDetail.isLocked,
      });
    }
  }

  console.log('persist_sample', {
    layoutRef: LAYOUT_REF,
    layoutType: plain.layoutType,
    engineMode: plain.engineMode,
    lifecycleStatus: plain.lifecycleStatus,
    canvasWidth: plain.canvasWidth,
    version: plain.version,
    revision: plain.revision,
  });

  if (failures.length) {
    console.error('M7_VERIFY_FAILED', failures);
    process.exitCode = 1;
  } else {
    console.log('M7_VERIFY_OK');
  }

  await sequelize.close();
}

main().catch((err) => {
  console.error('M7_VERIFY_ERROR', err);
  process.exitCode = 1;
});
