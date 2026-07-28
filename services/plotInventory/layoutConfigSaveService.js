'use strict';

const layoutModularConfig = require('./layoutModularConfig');
const layoutValidationService = require('./layoutValidationService');
const {
  WEBSITE_VISIBLE_LIFECYCLE,
  DEFAULT_CREATED_FROM,
} = require('../../constants/layout');

/**
 * Runtime layout configuration persistence helper.
 * Dual-writes modular sections + legacy `configuration` for BC.
 */
class LayoutSaveServiceHelper {
  /**
   * @param {object} args
   * @param {object|null} [args.existing] current DB row (plain or model)
   * @param {'profile'|'generate'|'create'|'import'} [args.operation]
   * @param {object} [args.generationConfig]
   * @param {object} [args.renderConfig]
   * @param {object} [args.editorConfig]
   * @param {string} [args.createdFrom]
   * @param {string} [args.lifecycleStatus]
   */
  buildConfigurationRecord({
    layoutRef,
    layoutName,
    ventureRef,
    ventureName,
    configuration,
    userId,
    existing = null,
    operation = 'profile',
    generationConfig,
    renderConfig,
    editorConfig,
    createdFrom,
    lifecycleStatus,
    engineMode,
    profileFields = null,
  } = {}) {
    const ref = layoutValidationService.requireLayoutRef(layoutRef);
    const prev = layoutModularConfig.toPlain(existing);

    const input = {
      layoutRef: ref,
      layoutName: layoutName || null,
      ventureRef: ventureRef || null,
      ventureName: ventureName || null,
      configuration: configuration || {},
      updatedBy: userId ?? null,
    };

    if (generationConfig !== undefined) input.generationConfig = generationConfig;
    if (renderConfig !== undefined) input.renderConfig = renderConfig;
    if (editorConfig !== undefined) input.editorConfig = editorConfig;
    if (engineMode !== undefined) input.engineMode = engineMode;
    if (lifecycleStatus !== undefined) input.lifecycleStatus = lifecycleStatus;

    // Additive Layout V2 profile columns (only apply when explicitly provided).
    if (profileFields && typeof profileFields === 'object') {
      const keys = [
        'layoutType', 'layoutCode', 'layoutNumber', 'displayOrder', 'description',
        'canvasWidth', 'canvasHeight', 'defaultZoom', 'minZoom', 'maxZoom',
        'coordinateSystem', 'rotation', 'scale',
        'engineMode', 'lifecycleStatus',
        'version', 'revision', 'parentLayoutRef', 'createdFrom',
      ];
      keys.forEach((key) => {
        if (Object.prototype.hasOwnProperty.call(profileFields, key) && profileFields[key] !== undefined) {
          input[key] = profileFields[key];
        }
      });
    }

    if (createdFrom !== undefined) {
      input.createdFrom = createdFrom;
    } else if (input.createdFrom === undefined && !prev) {
      input.createdFrom = operation === 'generate'
        ? 'GENERATOR'
        : (operation === 'import' ? 'EXCEL' : DEFAULT_CREATED_FROM);
    } else if (operation === 'generate' && !prev?.createdFrom && input.createdFrom === undefined) {
      input.createdFrom = 'GENERATOR';
    }

    // Preserve lock columns on dual-write (do not clear via omitted fields).
    if (prev) {
      input.isLocked = prev.isLocked;
      input.lockedAt = prev.lockedAt;
      input.lockedReason = prev.lockedReason;
      input.lockedBy = prev.lockedBy;
    }

    const dual = layoutModularConfig.buildDualWritePayload({
      existing: prev,
      input,
    });

    return this.applyAuditFields(dual, {
      existing: prev,
      userId,
      operation,
      nextLifecycleStatus: dual.lifecycleStatus,
    });
  }

  /**
   * Only touch audit fields relevant to the current operation.
   */
  applyAuditFields(payload, {
    existing = null,
    userId = null,
    operation = 'profile',
    nextLifecycleStatus = null,
  } = {}) {
    const next = { ...payload };
    const prev = existing || {};

    if (!prev.id && !prev.layoutRef) {
      // Create path
      if (userId != null) next.createdBy = userId;
    } else {
      // Update path — never overwrite createdBy
      delete next.createdBy;
    }

    if (userId != null) {
      next.updatedBy = userId;
    } else if (prev.updatedBy != null) {
      next.updatedBy = prev.updatedBy;
    }

    if (operation === 'generate') {
      if (userId != null) next.lastGeneratedBy = userId;
      next.lastGeneratedAt = new Date();
    } else {
      // Preserve prior generation audit
      if (prev.lastGeneratedBy !== undefined) next.lastGeneratedBy = prev.lastGeneratedBy;
      if (prev.lastGeneratedAt !== undefined) next.lastGeneratedAt = prev.lastGeneratedAt;
    }

    const wasVisible = WEBSITE_VISIBLE_LIFECYCLE.includes(
      String(prev.lifecycleStatus || '').toUpperCase()
    );
    const willBeVisible = WEBSITE_VISIBLE_LIFECYCLE.includes(
      String(nextLifecycleStatus || '').toUpperCase()
    );

    if (willBeVisible && !wasVisible) {
      if (userId != null) {
        next.lastPublishedBy = userId;
        next.approvedBy = userId;
      }
      const now = new Date();
      next.lastPublishedAt = now;
      next.approvedAt = now;
    } else {
      if (prev.lastPublishedBy !== undefined) next.lastPublishedBy = prev.lastPublishedBy;
      if (prev.lastPublishedAt !== undefined) next.lastPublishedAt = prev.lastPublishedAt;
      if (prev.approvedBy !== undefined) next.approvedBy = prev.approvedBy;
      if (prev.approvedAt !== undefined) next.approvedAt = prev.approvedAt;
    }

    return next;
  }

  /**
   * Resolve runtime configuration sections with fallbacks (never null objects).
   */
  resolveRuntimeConfig(row) {
    const plain = layoutModularConfig.toPlain(row) || {};
    return {
      configuration: layoutModularConfig.readLegacyConfiguration(plain),
      generationConfig: layoutModularConfig.readGenerationConfig(plain),
      renderConfig: layoutModularConfig.readRenderConfig(plain),
      editorConfig: layoutModularConfig.readEditorConfig(plain),
      legacyConfig: layoutModularConfig.isPlainObject(plain.legacyConfig)
        ? layoutModularConfig.cloneJson(plain.legacyConfig)
        : layoutModularConfig.readLegacyConfiguration(plain),
      engineMode: plain.engineMode || layoutModularConfig.readRenderConfig(plain).engineMode,
    };
  }
}

module.exports = new LayoutSaveServiceHelper();
