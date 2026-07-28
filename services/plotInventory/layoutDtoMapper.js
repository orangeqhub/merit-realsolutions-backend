'use strict';

/**
 * Additive Layout V2 DTO mappers.
 * Existing keys are preserved; new fields are optional extras only.
 */

const layoutConfigSaveService = require('./layoutConfigSaveService');
const layoutModularConfig = require('./layoutModularConfig');
const {
  DEFAULT_ENGINE_MODE,
  DEFAULT_LAYOUT_TYPE,
  DEFAULT_LIFECYCLE_STATUS,
  DEFAULT_CREATED_FROM,
} = require('../../constants/layout');

function toPlain(row) {
  return layoutModularConfig.toPlain(row) || {};
}

function asInt(value, fallback = null) {
  if (value == null || value === '') return fallback;
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function asBool(value) {
  return Boolean(value);
}

/**
 * Public/website additive V2 fields (optional).
 */
function mapPublicLayoutV2Fields(row) {
  const plain = toPlain(row);
  const runtime = layoutConfigSaveService.resolveRuntimeConfig(plain);

  return {
    layoutType: plain.layoutType || DEFAULT_LAYOUT_TYPE,
    engineMode: plain.engineMode || runtime.engineMode || DEFAULT_ENGINE_MODE,
    lifecycleStatus: plain.lifecycleStatus || DEFAULT_LIFECYCLE_STATUS,
    isLocked: asBool(plain.isLocked),
    version: asInt(plain.version, 1),
    revision: asInt(plain.revision, 0),
  };
}

/**
 * Admin additive V2 fields (general / canvas / status / version).
 */
function mapAdminLayoutV2Fields(row) {
  const plain = toPlain(row);
  const runtime = layoutConfigSaveService.resolveRuntimeConfig(plain);
  const publicFields = mapPublicLayoutV2Fields(plain);

  return {
    ...publicFields,
    layoutNumber: plain.layoutNumber || plain.configuration?.phase || null,
    layoutCode: plain.layoutCode || null,
    displayOrder: asInt(plain.displayOrder, 0),
    parentLayoutRef: plain.parentLayoutRef || null,
    createdFrom: plain.createdFrom || DEFAULT_CREATED_FROM,
    canvasWidth: asInt(plain.canvasWidth),
    canvasHeight: asInt(plain.canvasHeight),
    defaultZoom: plain.defaultZoom != null ? Number(plain.defaultZoom) : null,
    minZoom: plain.minZoom != null ? Number(plain.minZoom) : null,
    maxZoom: plain.maxZoom != null ? Number(plain.maxZoom) : null,
    // Resolved configuration — never null (legacy consumers keep `configuration` key).
    configuration: runtime.configuration,
  };
}

/**
 * Admin profile / detail DTO: preserve existing plain fields, add aliases + V2.
 */
function toAdminLayoutDto(row) {
  if (!row) return null;
  const plain = toPlain(row);
  const v2 = mapAdminLayoutV2Fields(plain);

  return {
    ...plain,
    ...v2,
    // Aliases used by existing admin clients
    layoutId: plain.layoutRef || null,
    name: plain.layoutName || plain.layoutRef || null,
    ventureId: plain.ventureRef || null,
    configuration: v2.configuration,
  };
}

/**
 * Merge additive public V2 fields onto an existing public layout payload.
 */
function withPublicLayoutV2(payload, row) {
  return {
    ...payload,
    ...mapPublicLayoutV2Fields(row),
  };
}

/**
 * Merge additive admin V2 fields onto generated-layout payloads.
 */
function withAdminLayoutV2(payload, row) {
  const v2 = mapAdminLayoutV2Fields(row);
  return {
    ...payload,
    ...v2,
    // Prefer resolved configuration for BC consumers.
    configuration: v2.configuration || payload.configuration || {},
  };
}

module.exports = {
  mapPublicLayoutV2Fields,
  mapAdminLayoutV2Fields,
  toAdminLayoutDto,
  withPublicLayoutV2,
  withAdminLayoutV2,
};
