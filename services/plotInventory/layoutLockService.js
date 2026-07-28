'use strict';

/**
 * Layout locking service.
 *
 * Effective lock = explicit isLocked flag OR sales-state plots
 * (Reserved | Booked | Sold | Registered).
 *
 * Destructive ops (save-generated, geometry replace, bulk plot delete)
 * are blocked while effectively locked. Metadata updates remain allowed.
 */

const { Op } = require('sequelize');
const { PlotLayoutConfiguration, PlotInventoryPlot } = require('../../models');
const { LOCK_REASONS, LOCK_TRIGGER_PLOT_STATUSES } = require('../../constants/layout');
const layoutValidationService = require('./layoutValidationService');

function toPlain(row) {
  if (!row) return null;
  if (typeof row.get === 'function') return row.get({ plain: true });
  return row;
}

class LayoutLockService {
  /**
   * Count plots in lock-trigger statuses for a layout.
   */
  async getSalesLockSummary(layoutRef, { transaction = null } = {}) {
    const ref = layoutValidationService.requireLayoutRef(layoutRef);
    const statuses = layoutValidationService.getLockTriggerStatuses();

    const rows = await PlotInventoryPlot.findAll({
      where: {
        layoutRef: ref,
        status: { [Op.in]: statuses },
      },
      attributes: ['status'],
      transaction,
    });

    const byStatus = LOCK_TRIGGER_PLOT_STATUSES.reduce((acc, status) => {
      acc[status] = 0;
      return acc;
    }, {});

    for (const row of rows) {
      const status = row.status;
      if (byStatus[status] != null) byStatus[status] += 1;
    }

    return {
      layoutRef: ref,
      count: rows.length,
      hasSalesLockTrigger: rows.length > 0,
      byStatus,
    };
  }

  /**
   * Load configuration row (may be null for layouts that only exist as plots).
   */
  async findConfiguration(layoutRef, { transaction = null } = {}) {
    const ref = layoutValidationService.requireLayoutRef(layoutRef);
    return PlotLayoutConfiguration.findOne({
      where: { layoutRef: ref },
      transaction,
    });
  }

  /**
   * Effective lock status (flag OR sales trigger).
   */
  async isLocked(layoutRef, { transaction = null } = {}) {
    const ref = layoutValidationService.requireLayoutRef(layoutRef);
    const [config, sales] = await Promise.all([
      this.findConfiguration(ref, { transaction }),
      this.getSalesLockSummary(ref, { transaction }),
    ]);

    const plain = toPlain(config);
    const flagged = Boolean(plain?.isLocked);
    const locked = flagged || sales.hasSalesLockTrigger;

    return {
      layoutRef: ref,
      locked,
      flagged,
      salesLocked: sales.hasSalesLockTrigger,
      sales,
      lockReason: plain?.lockedReason || (sales.hasSalesLockTrigger ? LOCK_REASONS.AUTO_SALES_STATE : null),
      lockedAt: plain?.lockedAt || null,
      lockedBy: plain?.lockedBy || null,
      configuration: plain,
    };
  }

  async canGenerate(layoutRef, options = {}) {
    const state = await this.isLocked(layoutRef, options);
    return !state.locked;
  }

  async canReplaceGeometry(layoutRef, options = {}) {
    return this.canGenerate(layoutRef, options);
  }

  async canDeletePlots(layoutRef, options = {}) {
    return this.canGenerate(layoutRef, options);
  }

  /**
   * Throw 409 when destructive generation/replace/delete is attempted while locked.
   */
  async assertDestructiveAllowed(layoutRef, operation = 'destructive', options = {}) {
    const state = await this.isLocked(layoutRef, options);
    layoutValidationService.assertDestructiveOperationAllowed({
      layoutRef: state.layoutRef,
      locked: state.locked,
      lockReason: state.lockReason,
      operation,
    });
    return state;
  }

  /**
   * Persist auto-lock when sales activity exists but flag is unset.
   * Safe/idempotent; does not clear manual locks.
   */
  async syncAutoLockFromSales(layoutRef, { userId = null, transaction = null } = {}) {
    const state = await this.isLocked(layoutRef, { transaction });
    if (!state.salesLocked || state.flagged) {
      return state;
    }

    const config = await this.findConfiguration(layoutRef, { transaction });
    if (!config) {
      return state;
    }

    await config.update({
      isLocked: true,
      lockedAt: new Date(),
      lockedReason: LOCK_REASONS.AUTO_SALES_STATE,
      lockedBy: userId || config.lockedBy || null,
      updatedBy: userId || config.updatedBy || null,
    }, { transaction });

    await this._audit({
      action: 'LAYOUT_AUTO_LOCK',
      layoutRef: state.layoutRef,
      userId,
      changes: {
        reason: LOCK_REASONS.AUTO_SALES_STATE,
        sales: state.sales,
      },
    });

    return this.isLocked(layoutRef, { transaction });
  }

  /**
   * Manual lock.
   */
  async lock(layoutRef, {
    userId = null,
    reason = LOCK_REASONS.MANUAL_ADMIN,
    transaction = null,
  } = {}) {
    const ref = layoutValidationService.requireLayoutRef(layoutRef);
    const lockReason = layoutValidationService.assertManualLockReason(reason);

    let config = await this.findConfiguration(ref, { transaction });
    if (!config) {
      config = await PlotLayoutConfiguration.create({
        layoutRef: ref,
        layoutName: ref,
        configuration: {},
        legacyConfig: {},
        isLocked: true,
        lockedAt: new Date(),
        lockedReason: lockReason,
        lockedBy: userId,
        createdBy: userId,
        updatedBy: userId,
        engineMode: 'LEAFLET',
        lifecycleStatus: 'DRAFT',
      }, { transaction });
    } else {
      await config.update({
        isLocked: true,
        lockedAt: new Date(),
        lockedReason: lockReason,
        lockedBy: userId,
        updatedBy: userId,
      }, { transaction });
    }

    await this._audit({
      action: 'LAYOUT_LOCK',
      layoutRef: ref,
      userId,
      changes: { reason: lockReason },
    });

    return this.isLocked(ref, { transaction });
  }

  /**
   * Manual unlock. Sales-driven locks require force + reason.
   */
  async unlock(layoutRef, {
    userId = null,
    reason = null,
    force = false,
    transaction = null,
  } = {}) {
    const ref = layoutValidationService.requireLayoutRef(layoutRef);
    const sales = await this.getSalesLockSummary(ref, { transaction });

    layoutValidationService.assertUnlockAllowed({
      hasSalesLockTrigger: sales.hasSalesLockTrigger,
      force,
      reason,
    });

    const unlockReason = force
      ? layoutValidationService.assertManualLockReason(reason)
      : (reason || LOCK_REASONS.MANUAL_OVERRIDE_UNLOCK);

    const config = await this.findConfiguration(ref, { transaction });
    if (!config) {
      return {
        layoutRef: ref,
        locked: sales.hasSalesLockTrigger,
        flagged: false,
        salesLocked: sales.hasSalesLockTrigger,
        sales,
        lockReason: sales.hasSalesLockTrigger ? LOCK_REASONS.AUTO_SALES_STATE : null,
        unlocked: !sales.hasSalesLockTrigger,
        warning: sales.hasSalesLockTrigger
          ? 'No configuration row; sales lock still effective'
          : 'No configuration row to unlock',
      };
    }

    await config.update({
      isLocked: false,
      lockedAt: null,
      lockedReason: force ? `UNLOCKED:${unlockReason}` : null,
      lockedBy: null,
      updatedBy: userId,
    }, { transaction });

    await this._audit({
      action: force ? 'LAYOUT_UNLOCK_FORCE' : 'LAYOUT_UNLOCK',
      layoutRef: ref,
      userId,
      changes: {
        reason: unlockReason,
        force: Boolean(force),
        salesAtUnlock: sales,
      },
    });

    // Effective lock may still be true if sales plots remain and force was used
    // only to clear the flag — force clears flag but sales detection still locks
    // unless caller accepts that. Architecture: override clears flag; sales
    // detection remains defense-in-depth unless force also bypasses detection
    // for this process. For safety, force unlock clears flag only; isLocked()
    // still returns true while sales plots exist (destructive still blocked).
    return this.isLocked(ref, { transaction });
  }

  async _audit({ action, layoutRef, userId, changes = {} }) {
    if (!userId) {
      console.warn(`[layoutLock] audit skipped (${action}): no userId`);
      return;
    }
    try {
      const auditLogService = require('../auditLogService');
      await auditLogService.log({
        userId,
        actorId: userId,
        action,
        entityType: 'LAYOUT',
        entityId: null,
        changes: {
          layoutRef,
          ...changes,
        },
      });
    } catch (error) {
      // Audit must not break lock operations.
      console.warn(`[layoutLock] audit skipped (${action}):`, error.message);
    }
  }
}

module.exports = new LayoutLockService();
