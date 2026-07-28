'use strict';

/**
 * Centralized Layout modular-configuration helpers.
 *
 * Ownership (must not overlap):
 * - generationConfig — generator / map-workspace parameters
 * - renderConfig     — runtime map rendering (engineMode, labels, amenity layer flags)
 * - editorConfig     — admin editor UI state only
 * - legacyConfig     — frozen/mirror of pre-split configuration for BC
 * - configuration    — legacy combined blob still written for existing readers
 *
 * Read order: modular section → legacyConfig → configuration → defaults
 * Write order: dual-write modular + configuration + legacyConfig
 *
 * Milestone 2+: helpers for modular configuration.
 * Milestone 4: wired into profile/update + generation save dual-write.
 */

const {
  DEFAULT_ENGINE_MODE,
  DEFAULT_LAYOUT_TYPE,
  DEFAULT_LIFECYCLE_STATUS,
  DEFAULT_CREATED_FROM,
  DEFAULT_BACKGROUND_TYPE,
  DEFAULT_COORDINATE_SYSTEM,
  ENGINE_MODES,
  LAYOUT_TYPES,
  LIFECYCLE_STATUSES,
  CREATED_FROM,
  BACKGROUND_TYPES,
} = require('../../constants/layout');

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function cloneJson(value, fallback = {}) {
  if (!isPlainObject(value) && !Array.isArray(value)) return fallback;
  try {
    return JSON.parse(JSON.stringify(value));
  } catch {
    return fallback;
  }
}

function toPlain(row) {
  if (!row) return null;
  if (typeof row.get === 'function') return row.get({ plain: true });
  return row;
}

function pickDefined(source = {}, keys = []) {
  const out = {};
  for (const key of keys) {
    if (Object.prototype.hasOwnProperty.call(source, key) && source[key] !== undefined) {
      out[key] = source[key];
    }
  }
  return out;
}

function normalizeEnum(value, allowed, fallback) {
  if (value == null || value === '') return fallback;
  const normalized = String(value).trim().toUpperCase();
  return allowed.includes(normalized) ? normalized : fallback;
}

function defaultRenderConfig(engineMode = DEFAULT_ENGINE_MODE) {
  return {
    engineMode: normalizeEnum(engineMode, ENGINE_MODES, DEFAULT_ENGINE_MODE),
    showAmenities: true,
    showLabels: true,
    showGrid: false,
    snapEnabled: false,
  };
}

/**
 * Resolve the legacy combined configuration blob.
 * Prefer live `configuration`, then `legacyConfig`.
 */
function readLegacyConfiguration(row) {
  const plain = toPlain(row) || {};
  if (isPlainObject(plain.configuration) && Object.keys(plain.configuration).length) {
    return cloneJson(plain.configuration);
  }
  if (isPlainObject(plain.legacyConfig)) {
    return cloneJson(plain.legacyConfig);
  }
  if (isPlainObject(plain.configuration)) {
    return cloneJson(plain.configuration);
  }
  return {};
}

function readGenerationConfig(row) {
  const plain = toPlain(row) || {};
  if (isPlainObject(plain.generationConfig)) {
    return cloneJson(plain.generationConfig);
  }
  const legacy = readLegacyConfiguration(plain);
  if (isPlainObject(legacy.generation)) return cloneJson(legacy.generation);
  if (isPlainObject(legacy.generationConfig)) return cloneJson(legacy.generationConfig);
  return {};
}

function readRenderConfig(row) {
  const plain = toPlain(row) || {};
  if (isPlainObject(plain.renderConfig)) {
    return {
      ...defaultRenderConfig(plain.engineMode),
      ...cloneJson(plain.renderConfig),
    };
  }
  const legacy = readLegacyConfiguration(plain);
  if (isPlainObject(legacy.render) || isPlainObject(legacy.renderConfig)) {
    return {
      ...defaultRenderConfig(plain.engineMode || legacy.engineMode),
      ...cloneJson(legacy.render || legacy.renderConfig),
    };
  }
  return defaultRenderConfig(plain.engineMode);
}

function readEditorConfig(row) {
  const plain = toPlain(row) || {};
  if (isPlainObject(plain.editorConfig)) {
    return cloneJson(plain.editorConfig);
  }
  const legacy = readLegacyConfiguration(plain);
  if (isPlainObject(legacy.editor) || isPlainObject(legacy.editorConfig)) {
    return cloneJson(legacy.editor || legacy.editorConfig);
  }
  return {};
}

/**
 * Merge modular sections into a legacy-compatible `configuration` object
 * without removing unrelated marketing/media keys used by current APIs.
 */
function mergeIntoLegacyConfiguration(baseConfiguration, {
  generationConfig,
  renderConfig,
  editorConfig,
} = {}) {
  const next = cloneJson(baseConfiguration, {});
  if (generationConfig !== undefined) {
    next.generationConfig = cloneJson(generationConfig, {});
  }
  if (renderConfig !== undefined) {
    next.renderConfig = cloneJson(renderConfig, {});
  }
  if (editorConfig !== undefined) {
    next.editorConfig = cloneJson(editorConfig, {});
  }
  return next;
}

/**
 * Build a dual-write payload for create/update.
 * Existing callers that only pass `configuration` remain compatible when this
 * helper is adopted later (Milestone 4+).
 *
 * @param {object} options
 * @param {object|null} options.existing - current row (model or plain)
 * @param {object} options.input - incoming fields
 * @returns {object} Sequelize-ready attribute map (does not include undefined)
 */
function buildDualWritePayload({ existing = null, input = {} } = {}) {
  const prev = toPlain(existing) || {};
  const incoming = input && typeof input === 'object' ? input : {};

  const prevConfiguration = readLegacyConfiguration(prev);
  const hasIncomingConfiguration = Object.prototype.hasOwnProperty.call(incoming, 'configuration');
  const nextConfiguration = hasIncomingConfiguration
    ? cloneJson(incoming.configuration, {})
    : cloneJson(prevConfiguration, {});

  const hasGeneration = Object.prototype.hasOwnProperty.call(incoming, 'generationConfig');
  const hasRender = Object.prototype.hasOwnProperty.call(incoming, 'renderConfig');
  const hasEditor = Object.prototype.hasOwnProperty.call(incoming, 'editorConfig');

  const nextGeneration = hasGeneration
    ? cloneJson(incoming.generationConfig, {})
    : (isPlainObject(prev.generationConfig)
      ? cloneJson(prev.generationConfig)
      : readGenerationConfig(prev));

  const engineMode = normalizeEnum(
    incoming.engineMode !== undefined ? incoming.engineMode : prev.engineMode,
    ENGINE_MODES,
    DEFAULT_ENGINE_MODE
  );

  const nextRender = hasRender
    ? {
      ...defaultRenderConfig(engineMode),
      ...cloneJson(incoming.renderConfig, {}),
      engineMode: normalizeEnum(
        incoming.renderConfig?.engineMode || engineMode,
        ENGINE_MODES,
        engineMode
      ),
    }
    : (isPlainObject(prev.renderConfig)
      ? { ...defaultRenderConfig(engineMode), ...cloneJson(prev.renderConfig) }
      : readRenderConfig({ ...prev, engineMode }));

  const nextEditor = hasEditor
    ? cloneJson(incoming.editorConfig, {})
    : (isPlainObject(prev.editorConfig)
      ? cloneJson(prev.editorConfig)
      : readEditorConfig(prev));

  const dualConfiguration = mergeIntoLegacyConfiguration(nextConfiguration, {
    generationConfig: nextGeneration,
    renderConfig: nextRender,
    editorConfig: nextEditor,
  });

  // Prefer explicit legacyConfig write; otherwise mirror the dual-written configuration.
  const nextLegacy = Object.prototype.hasOwnProperty.call(incoming, 'legacyConfig')
    ? cloneJson(incoming.legacyConfig, dualConfiguration)
    : cloneJson(dualConfiguration);

  const payload = {
    configuration: dualConfiguration,
    generationConfig: nextGeneration,
    renderConfig: nextRender,
    editorConfig: nextEditor,
    legacyConfig: nextLegacy,
    engineMode,
    layoutType: normalizeEnum(
      incoming.layoutType !== undefined ? incoming.layoutType : prev.layoutType,
      LAYOUT_TYPES,
      DEFAULT_LAYOUT_TYPE
    ),
    lifecycleStatus: normalizeEnum(
      incoming.lifecycleStatus !== undefined ? incoming.lifecycleStatus : prev.lifecycleStatus,
      LIFECYCLE_STATUSES,
      prev.lifecycleStatus || DEFAULT_LIFECYCLE_STATUS
    ),
    createdFrom: normalizeEnum(
      incoming.createdFrom !== undefined ? incoming.createdFrom : prev.createdFrom,
      CREATED_FROM,
      DEFAULT_CREATED_FROM
    ),
    backgroundType: normalizeEnum(
      incoming.backgroundType !== undefined ? incoming.backgroundType : prev.backgroundType,
      BACKGROUND_TYPES,
      DEFAULT_BACKGROUND_TYPE
    ),
    coordinateSystem: (incoming.coordinateSystem !== undefined
      ? incoming.coordinateSystem
      : prev.coordinateSystem) || DEFAULT_COORDINATE_SYSTEM,
  };

  const passthroughKeys = [
    'layoutRef', 'layoutName', 'ventureRef', 'ventureName',
    'layoutCode', 'layoutNumber', 'description', 'displayOrder',
    'version', 'revision', 'parentLayoutRef',
    'isLocked', 'lockedAt', 'lockedReason', 'lockedBy',
    'canvasWidth', 'canvasHeight', 'defaultZoom', 'minZoom', 'maxZoom',
    'backgroundFile', 'thumbnail', 'northDirection', 'rotation', 'scale',
    'viewport', 'layers', 'backgrounds',
    'masterPlanPdf', 'masterPlanImage', 'websiteImage', 'svgFile', 'cadExport',
    'approvedBy', 'approvedAt', 'lastGeneratedBy', 'lastGeneratedAt',
    'lastPublishedBy', 'lastPublishedAt',
    'createdBy', 'updatedBy',
  ];

  Object.assign(payload, pickDefined({ ...prev, ...incoming }, passthroughKeys));

  // Always apply normalized enums / dual-write keys after passthrough.
  payload.configuration = dualConfiguration;
  payload.generationConfig = nextGeneration;
  payload.renderConfig = nextRender;
  payload.editorConfig = nextEditor;
  payload.legacyConfig = nextLegacy;
  payload.engineMode = engineMode;
  payload.layoutType = normalizeEnum(
    incoming.layoutType !== undefined ? incoming.layoutType : prev.layoutType,
    LAYOUT_TYPES,
    DEFAULT_LAYOUT_TYPE
  );
  payload.lifecycleStatus = normalizeEnum(
    incoming.lifecycleStatus !== undefined ? incoming.lifecycleStatus : prev.lifecycleStatus,
    LIFECYCLE_STATUSES,
    prev.lifecycleStatus && LIFECYCLE_STATUSES.includes(String(prev.lifecycleStatus).toUpperCase())
      ? String(prev.lifecycleStatus).toUpperCase()
      : DEFAULT_LIFECYCLE_STATUS
  );
  payload.createdFrom = normalizeEnum(
    incoming.createdFrom !== undefined ? incoming.createdFrom : prev.createdFrom,
    CREATED_FROM,
    DEFAULT_CREATED_FROM
  );
  payload.backgroundType = normalizeEnum(
    incoming.backgroundType !== undefined ? incoming.backgroundType : prev.backgroundType,
    BACKGROUND_TYPES,
    DEFAULT_BACKGROUND_TYPE
  );
  payload.coordinateSystem = (incoming.coordinateSystem !== undefined
    ? incoming.coordinateSystem
    : prev.coordinateSystem) || DEFAULT_COORDINATE_SYSTEM;

  return payload;
}

/**
 * Read-normalized view for future services/DTOs (additive; unused by APIs in M2).
 */
function readModularLayoutView(row) {
  const plain = toPlain(row) || {};
  return {
    layoutRef: plain.layoutRef || null,
    layoutName: plain.layoutName || null,
    ventureRef: plain.ventureRef || null,
    ventureName: plain.ventureName || null,
    layoutType: normalizeEnum(plain.layoutType, LAYOUT_TYPES, DEFAULT_LAYOUT_TYPE),
    lifecycleStatus: normalizeEnum(
      plain.lifecycleStatus,
      LIFECYCLE_STATUSES,
      DEFAULT_LIFECYCLE_STATUS
    ),
    engineMode: normalizeEnum(plain.engineMode, ENGINE_MODES, DEFAULT_ENGINE_MODE),
    version: plain.version == null ? 1 : Number(plain.version),
    revision: plain.revision == null ? 0 : Number(plain.revision),
    parentLayoutRef: plain.parentLayoutRef || null,
    createdFrom: normalizeEnum(plain.createdFrom, CREATED_FROM, DEFAULT_CREATED_FROM),
    isLocked: Boolean(plain.isLocked),
    configuration: readLegacyConfiguration(plain),
    generationConfig: readGenerationConfig(plain),
    renderConfig: readRenderConfig(plain),
    editorConfig: readEditorConfig(plain),
    legacyConfig: isPlainObject(plain.legacyConfig)
      ? cloneJson(plain.legacyConfig)
      : readLegacyConfiguration(plain),
  };
}

module.exports = {
  defaultRenderConfig,
  readLegacyConfiguration,
  readGenerationConfig,
  readRenderConfig,
  readEditorConfig,
  mergeIntoLegacyConfiguration,
  buildDualWritePayload,
  readModularLayoutView,
  toPlain,
  cloneJson,
  isPlainObject,
};
