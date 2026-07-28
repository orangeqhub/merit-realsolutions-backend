'use strict';

/**
 * Sales-engine plot lifecycle facade (M4).
 *
 * Preserves the legacy API used by reservation / booking / finance modules,
 * and delegates all status writes to the Plot Module Lifecycle Engine.
 *
 * Callers continue to pass Title-case legacy statuses (Available, Reserved, …).
 */

const { PlotInventoryPlot } = require('../../models');
const { PLOT_LIFECYCLE, PLOT_STATUS } = require('./constants');
const plotLifecycleEngine = require('../plotInventory/plotLifecycleEngine');
const { PlotLifecycleError } = require('../plotInventory/plotLifecycleErrors');
const {
  mapLegacyStatusToLifecycle,
  mapLifecycleToLegacyStatus,
  normalizeLegacyStatus,
} = require('../../utils/plotDomainHelpers');

const CALLER = 'plotSalesEngine.plotLifecycleService';

class PlotLifecycleService {
  canTransition(fromStatus, toStatus) {
    const allowed = PLOT_LIFECYCLE[fromStatus] || [];
    if (allowed.includes(toStatus)) return true;

    // Also accept engine matrix (covers additive lifecycle states).
    return plotLifecycleEngine.canTransition(
      mapLegacyStatusToLifecycle(fromStatus),
      mapLegacyStatusToLifecycle(toStatus)
    );
  }

  assertTransition(fromStatus, toStatus) {
    if (!this.canTransition(fromStatus, toStatus)) {
      const error = new Error(
        `Invalid plot status transition: ${fromStatus || 'null'} → ${toStatus}`
      );
      error.status = 409;
      error.code = 'INVALID_PLOT_TRANSITION';
      throw error;
    }
  }

  /**
   * Dual-write plot status via Plot Lifecycle Engine.
   * @returns {Promise<import('sequelize').Model>} updated plot
   */
  async updatePlotStatus({
    plotId,
    toStatus,
    transaction,
    reservationId = null,
    bookingId = null,
    actorUserId = null,
    reason = null,
    metadata = {},
    activeReservationId = undefined,
    activeBookingId = undefined,
  }) {
    const legacyTarget = normalizeLegacyStatus(toStatus);
    const lifecycleTarget = mapLegacyStatusToLifecycle(legacyTarget);

    try {
      const result = await plotLifecycleEngine.transition({
        plotId,
        toStatus: lifecycleTarget,
        transaction: transaction || null,
        reservationId,
        bookingId,
        actorUserId,
        reason,
        metadata: {
          ...(metadata && typeof metadata === 'object' ? metadata : {}),
          legacyToStatus: legacyTarget,
          source: 'plotSalesEngine',
        },
        activeReservationId,
        activeBookingId,
        // Preserve pre-M3 sales behavior (no litigation/mortgage hard-block).
        enforceRestrictions: false,
        // Sales/finance callers already write domain timeline events.
        recordTimeline: true,
        callerModule: CALLER,
      });

      return result.plot;
    } catch (error) {
      if (error instanceof PlotLifecycleError) {
        // Re-shape to legacy error contract expected by existing callers.
        const legacy = new Error(error.message);
        legacy.status = error.status || 409;
        legacy.code = error.code || 'INVALID_PLOT_TRANSITION';
        legacy.details = error.details;
        throw legacy;
      }
      throw error;
    }
  }

  async findPlotByRef(plotRef, transaction) {
    const plot = await PlotInventoryPlot.findOne({
      where: { plotRef },
      transaction,
    });
    if (!plot) {
      const error = new Error('Plot not found');
      error.status = 404;
      throw error;
    }
    return plot;
  }

  async findPlotById(plotId, transaction) {
    const plot = await PlotInventoryPlot.findByPk(plotId, { transaction });
    if (!plot) {
      const error = new Error('Plot not found');
      error.status = 404;
      throw error;
    }
    return plot;
  }

  assertAvailable(plot) {
    const status = plot.status || mapLifecycleToLegacyStatus(plot.lifecycleStatus);
    if (status !== PLOT_STATUS.AVAILABLE) {
      const error = new Error('Plot is not available for reservation');
      error.status = 409;
      error.code = 'PLOT_NOT_AVAILABLE';
      throw error;
    }
  }

  assertReserved(plot) {
    const status = plot.status || mapLifecycleToLegacyStatus(plot.lifecycleStatus);
    if (status !== PLOT_STATUS.RESERVED) {
      const error = new Error('Plot must be reserved before booking');
      error.status = 409;
      error.code = 'PLOT_NOT_RESERVED';
      throw error;
    }
  }
}

module.exports = new PlotLifecycleService();
