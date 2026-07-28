'use strict';

/**
 * Centralized Layout validation rules.
 * Used by lock + generation workflows to avoid duplicated checks.
 */

const {
  LAYOUT_TYPES,
  ENGINE_MODES,
  LIFECYCLE_STATUSES,
  CREATED_FROM,
  BACKGROUND_TYPES,
  LOCK_TRIGGER_PLOT_STATUSES,
} = require('../../constants/layout');

function httpError(message, status = 400, code = null, details = null) {
  const error = new Error(message);
  error.status = status;
  if (code) error.code = code;
  if (details) error.details = details;
  return error;
}

function trimText(value) {
  const text = String(value == null ? '' : value).trim();
  return text || null;
}

class LayoutValidationService {
  requireLayoutRef(layoutRef) {
    const ref = trimText(layoutRef);
    if (!ref) {
      throw httpError('layoutId is required', 400, 'LAYOUT_REF_REQUIRED');
    }
    return ref;
  }

  requireGeneratedPlots(plots) {
    if (!Array.isArray(plots) || !plots.length) {
      throw httpError('At least one generated plot is required', 400, 'PLOTS_REQUIRED');
    }
    return plots;
  }

  assertEnum(value, allowed, fieldName, { required = false, fallback = null } = {}) {
    if (value == null || value === '') {
      if (required) throw httpError(`${fieldName} is required`, 400, 'ENUM_REQUIRED');
      return fallback;
    }
    const normalized = String(value).trim().toUpperCase();
    if (!allowed.includes(normalized)) {
      throw httpError(
        `${fieldName} must be one of: ${allowed.join(', ')}`,
        400,
        'ENUM_INVALID',
        { fieldName, value, allowed }
      );
    }
    return normalized;
  }

  normalizeLayoutType(value, options) {
    return this.assertEnum(value, LAYOUT_TYPES, 'layoutType', options);
  }

  normalizeEngineMode(value, options) {
    return this.assertEnum(value, ENGINE_MODES, 'engineMode', options);
  }

  normalizeLifecycleStatus(value, options) {
    return this.assertEnum(value, LIFECYCLE_STATUSES, 'lifecycleStatus', options);
  }

  normalizeCreatedFrom(value, options) {
    return this.assertEnum(value, CREATED_FROM, 'createdFrom', options);
  }

  normalizeBackgroundType(value, options) {
    return this.assertEnum(value, BACKGROUND_TYPES, 'backgroundType', options);
  }

  /**
   * Validate save-generated payload shape (non-lock rules).
   */
  validateSaveGeneratedPayload(payload = {}) {
    const layoutRef = this.requireLayoutRef(payload.layoutId || payload.layoutRef);
    this.requireGeneratedPlots(payload.plots);
    return { layoutRef };
  }

  /**
   * Whether a plot status should trigger layout lock.
   */
  isLockTriggerStatus(status) {
    return LOCK_TRIGGER_PLOT_STATUSES.includes(status);
  }

  getLockTriggerStatuses() {
    return [...LOCK_TRIGGER_PLOT_STATUSES];
  }

  /**
   * Destructive generation / geometry replace / bulk plot delete.
   */
  assertDestructiveOperationAllowed({
    layoutRef,
    locked,
    lockReason = null,
    operation = 'destructive',
  }) {
    const ref = this.requireLayoutRef(layoutRef);
    if (!locked) return true;

    throw httpError(
      `Layout "${ref}" is locked` +
        (lockReason ? ` (${lockReason})` : '') +
        `. ${operation} is not allowed. Clone the layout or unlock with an audited override.`,
      409,
      'LAYOUT_LOCKED',
      {
        layoutRef: ref,
        operation,
        lockReason,
        allowedWhileLocked: [
          'metadata_update',
          'media_update',
          'renderConfig_update',
          'editorConfig_update',
          'clone',
        ],
        blockedWhileLocked: [
          'save_generated',
          'replace_geometry',
          'delete_plots_bulk',
          'regenerate_layout',
        ],
      }
    );
  }

  /**
   * Unlock rules: sales-driven locks require force + reason.
   */
  assertUnlockAllowed({
    hasSalesLockTrigger,
    force = false,
    reason = null,
  } = {}) {
    if (!hasSalesLockTrigger) return true;
    if (force && trimText(reason)) return true;

    throw httpError(
      'Cannot unlock layout while plots are Reserved, Booked, Sold, or Registered. ' +
        'Pass force=true with a reason for an audited override.',
      409,
      'LAYOUT_UNLOCK_BLOCKED',
      {
        hasSalesLockTrigger: true,
        forceRequired: true,
        reasonRequired: true,
      }
    );
  }

  assertManualLockReason(reason) {
    const text = trimText(reason);
    if (!text) {
      throw httpError('Lock reason is required', 400, 'LOCK_REASON_REQUIRED');
    }
    return text;
  }
}

module.exports = new LayoutValidationService();
