'use strict';

/**
 * Plot Module Lifecycle Engine.
 *
 * Owns inventory lifecycle transitions with:
 * - transition matrix validation
 * - dual-write of lifecycleStatus + legacy status
 * - status history + timeline audit rows
 * - Sequelize transactions (joins caller tx when provided)
 *
 * Runtime integration (M4): plotSalesEngine.plotLifecycleService delegates here.
 */

const {
  sequelize,
  PlotInventoryPlot,
  PlotStatusHistory,
  PlotTimelineEvent,
} = require('../../models');
const {
  LIFECYCLE_STATUSES,
  LIFECYCLE_TRANSITIONS,
  LIFECYCLE_TIMELINE_EVENTS,
  RESTRICTED_FORWARD_LIFECYCLE,
  DEFAULT_LIFECYCLE_STATUS,
} = require('../../constants/plot');
const {
  normalizeLifecycleStatus,
  mapLifecycleToLegacyStatus,
  mapLegacyStatusToLifecycle,
  isValidLifecycleStatus,
  isPlainObject,
} = require('../../utils/plotDomainHelpers');
const {
  PlotLifecycleError,
  plotNotFound,
  invalidLifecycleStatus,
  invalidTransition,
  overrideReasonRequired,
  plotDeleted,
  plotRestricted,
} = require('./plotLifecycleErrors');

function trimReason(reason) {
  if (reason == null) return null;
  const text = String(reason).trim();
  return text || null;
}

function logTransition(event, payload) {
  try {
    console.debug('[plotLifecycleEngine]', event, JSON.stringify(payload));
  } catch {
    console.debug('[plotLifecycleEngine]', event, payload);
  }
}

class PlotLifecycleEngine {
  get transitions() {
    return LIFECYCLE_TRANSITIONS;
  }

  get statuses() {
    return LIFECYCLE_STATUSES;
  }

  /**
   * Resolve current lifecycle from typed column, falling back to legacy status.
   */
  resolveCurrentLifecycle(plot) {
    const plain = typeof plot?.get === 'function' ? plot.get({ plain: true }) : (plot || {});
    if (plain.lifecycleStatus && isValidLifecycleStatus(plain.lifecycleStatus)) {
      return normalizeLifecycleStatus(plain.lifecycleStatus);
    }
    if (plain.status) {
      return mapLegacyStatusToLifecycle(plain.status);
    }
    return DEFAULT_LIFECYCLE_STATUS;
  }

  getAllowedTransitions(fromStatus) {
    const from = normalizeLifecycleStatus(fromStatus);
    return [...(LIFECYCLE_TRANSITIONS[from] || [])];
  }

  canTransition(fromStatus, toStatus, { forceOverride = false } = {}) {
    if (!isValidLifecycleStatus(toStatus)) return false;
    const from = normalizeLifecycleStatus(fromStatus);
    const to = normalizeLifecycleStatus(toStatus);
    if (from === to) return true;
    if (forceOverride) return true;
    return this.getAllowedTransitions(from).includes(to);
  }

  assertTransition(fromStatus, toStatus, { forceOverride = false, reason = null } = {}) {
    if (!isValidLifecycleStatus(toStatus) && toStatus != null && toStatus !== '') {
      const raw = String(toStatus).trim().toUpperCase();
      if (!LIFECYCLE_STATUSES.includes(raw)) {
        throw invalidLifecycleStatus(toStatus);
      }
    }

    const from = normalizeLifecycleStatus(fromStatus);
    const to = normalizeLifecycleStatus(toStatus);

    if (!LIFECYCLE_STATUSES.includes(to)) {
      throw invalidLifecycleStatus(toStatus);
    }

    if (from === to) return { from, to, noop: true };

    if (forceOverride) {
      if (!trimReason(reason)) throw overrideReasonRequired();
      return { from, to, noop: false, override: true };
    }

    const allowed = this.getAllowedTransitions(from);
    if (!allowed.includes(to)) {
      throw invalidTransition(from, to, allowed);
    }

    return { from, to, noop: false, override: false };
  }

  assertPlotMutable(plot, toStatus, { forceOverride = false, enforceRestrictions = true } = {}) {
    const plain = typeof plot.get === 'function' ? plot.get({ plain: true }) : plot;

    if (plain.isDeleted && !forceOverride) {
      throw plotDeleted(plain.plotRef);
    }

    if (!enforceRestrictions) return;

    const to = normalizeLifecycleStatus(toStatus);
    if (!forceOverride && RESTRICTED_FORWARD_LIFECYCLE.includes(to)) {
      if (plain.isLitigation) {
        throw plotRestricted(plain.plotRef, 'isLitigation', to);
      }
      if (plain.isMortgaged) {
        throw plotRestricted(plain.plotRef, 'isMortgaged', to);
      }
    }
  }

  async findPlot({ plotId = null, plotRef = null, transaction = null } = {}) {
    let plot = null;
    if (plotId != null) {
      plot = await PlotInventoryPlot.findByPk(plotId, {
        transaction,
        lock: transaction ? transaction.LOCK.UPDATE : undefined,
      });
    } else if (plotRef) {
      plot = await PlotInventoryPlot.findOne({
        where: { plotRef },
        transaction,
        lock: transaction ? transaction.LOCK.UPDATE : undefined,
      });
    }

    if (!plot) {
      throw plotNotFound(plotId != null ? plotId : plotRef);
    }
    return plot;
  }

  buildUpdatePayload({
    from,
    to,
    actorUserId = null,
    activeReservationId = undefined,
    activeBookingId = undefined,
  }) {
    const legacyStatus = mapLifecycleToLegacyStatus(to);
    const now = new Date();
    const updates = {
      lifecycleStatus: to,
      status: legacyStatus,
      statusChangedAt: now,
      updatedBy: actorUserId != null ? actorUserId : undefined,
    };

    if (to === 'BLOCKED') {
      updates.isBlocked = true;
      updates.blockedAt = now;
      if (actorUserId != null) updates.blockedBy = actorUserId;
    } else if (from === 'BLOCKED' && to === 'AVAILABLE') {
      updates.isBlocked = false;
    }

    if (activeReservationId !== undefined) {
      updates.activeReservationId = activeReservationId;
    }
    if (activeBookingId !== undefined) {
      updates.activeBookingId = activeBookingId;
    }

    Object.keys(updates).forEach((key) => {
      if (updates[key] === undefined) delete updates[key];
    });

    return updates;
  }

  async recordHistory({
    plot,
    from,
    to,
    transitionType,
    reservationId = null,
    bookingId = null,
    actorUserId = null,
    reason = null,
    metadata = {},
    transaction,
  }) {
    return PlotStatusHistory.create(
      {
        plotId: plot.id,
        plotRef: plot.plotRef,
        fromStatus: mapLifecycleToLegacyStatus(from),
        toStatus: mapLifecycleToLegacyStatus(to),
        fromLifecycleStatus: from,
        toLifecycleStatus: to,
        transitionType,
        reservationId,
        bookingId,
        actorUserId,
        createdBy: actorUserId,
        reason,
        metadata: isPlainObject(metadata) ? metadata : {},
      },
      { transaction }
    );
  }

  async recordTimeline({
    plot,
    from,
    to,
    transitionType,
    reservationId = null,
    bookingId = null,
    actorUserId = null,
    reason = null,
    metadata = {},
    transaction,
  }) {
    const isOverride = transitionType === 'ADMIN_OVERRIDE';
    const eventType = isOverride
      ? LIFECYCLE_TIMELINE_EVENTS.LIFECYCLE_OVERRIDE
      : LIFECYCLE_TIMELINE_EVENTS.LIFECYCLE_CHANGED;

    return PlotTimelineEvent.create(
      {
        plotId: plot.id,
        plotRef: plot.plotRef,
        eventType,
        title: isOverride
          ? `Lifecycle override: ${from} → ${to}`
          : `Lifecycle changed: ${from} → ${to}`,
        description: reason || `Plot lifecycle transition ${from} → ${to}`,
        reservationId,
        bookingId,
        actorUserId,
        createdBy: actorUserId,
        visibleToCustomer: !isOverride,
        metadata: {
          ...(isPlainObject(metadata) ? metadata : {}),
          fromLifecycleStatus: from,
          toLifecycleStatus: to,
          transitionType,
          legacyFromStatus: mapLifecycleToLegacyStatus(from),
          legacyToStatus: mapLifecycleToLegacyStatus(to),
        },
      },
      { transaction }
    );
  }

  /**
   * Apply a lifecycle transition.
   *
   * @param {object} args
   * @param {number} [args.plotId]
   * @param {string} [args.plotRef]
   * @param {string} args.toStatus - target lifecycleStatus (UPPER_SNAKE)
   * @param {string} [args.reason]
   * @param {number} [args.actorUserId]
   * @param {number} [args.reservationId]
   * @param {number} [args.bookingId]
   * @param {number|null} [args.activeReservationId]
   * @param {number|null} [args.activeBookingId]
   * @param {object} [args.metadata]
   * @param {boolean} [args.forceOverride]
   * @param {boolean} [args.enforceRestrictions=true]
   * @param {boolean} [args.recordTimeline=true]
   * @param {string} [args.callerModule]
   * @param {import('sequelize').Transaction} [args.transaction]
   */
  async transition(args = {}) {
    const {
      plotId = null,
      plotRef = null,
      toStatus,
      reason = null,
      actorUserId = null,
      reservationId = null,
      bookingId = null,
      activeReservationId = undefined,
      activeBookingId = undefined,
      metadata = {},
      forceOverride = false,
      enforceRestrictions = true,
      recordTimeline = true,
      callerModule = 'plotLifecycleEngine',
      transaction: externalTx = null,
    } = args;

    if (toStatus == null || toStatus === '') {
      throw invalidLifecycleStatus(toStatus);
    }

    const rawTarget = String(toStatus).trim().toUpperCase();
    if (!LIFECYCLE_STATUSES.includes(rawTarget)) {
      throw invalidLifecycleStatus(toStatus);
    }

    const run = async (transaction) => {
      const plot = await this.findPlot({ plotId, plotRef, transaction });
      // Soft-delete guard before matrix checks so callers always get PLOT_DELETED.
      if (plot.isDeleted && !forceOverride) {
        throw plotDeleted(plot.plotRef);
      }
      const from = this.resolveCurrentLifecycle(plot);
      const decided = this.assertTransition(from, rawTarget, {
        forceOverride,
        reason,
      });

      const hasPointerUpdate =
        activeReservationId !== undefined || activeBookingId !== undefined;

      logTransition('transition_attempt', {
        plotRef: plot.plotRef,
        plotId: plot.id,
        from,
        to: decided.to,
        callerModule,
        forceOverride: Boolean(forceOverride || decided.override),
        hasExternalTransaction: Boolean(externalTx),
        noop: Boolean(decided.noop),
      });

      if (decided.noop && !hasPointerUpdate) {
        logTransition('transition_noop', {
          plotRef: plot.plotRef,
          from,
          to: decided.to,
          callerModule,
        });
        return {
          plot: await plot.reload({ transaction }),
          from,
          to: decided.to,
          noop: true,
          override: false,
          history: null,
          timeline: null,
        };
      }

      if (!decided.noop) {
        this.assertPlotMutable(plot, decided.to, {
          forceOverride: forceOverride || decided.override,
          enforceRestrictions,
        });
      }

      const transitionType = decided.override
        ? 'ADMIN_OVERRIDE'
        : 'LIFECYCLE';
      const trimmedReason = trimReason(reason);

      const updates = this.buildUpdatePayload({
        from: decided.from,
        to: decided.to,
        actorUserId,
        activeReservationId,
        activeBookingId,
      });

      // Noop status but pointer update: only touch pointers + statusChangedAt.
      if (decided.noop) {
        const pointerOnly = {
          statusChangedAt: new Date(),
        };
        if (activeReservationId !== undefined) {
          pointerOnly.activeReservationId = activeReservationId;
        }
        if (activeBookingId !== undefined) {
          pointerOnly.activeBookingId = activeBookingId;
        }
        if (actorUserId != null) pointerOnly.updatedBy = actorUserId;
        await plot.update(pointerOnly, { transaction });
        const reloaded = await plot.reload({ transaction });
        logTransition('transition_pointer_only', {
          plotRef: plot.plotRef,
          from,
          to: decided.to,
          callerModule,
          activeReservationId,
          activeBookingId,
        });
        return {
          plot: reloaded,
          from,
          to: decided.to,
          noop: true,
          override: false,
          history: null,
          timeline: null,
        };
      }

      await plot.update(updates, { transaction });

      const historyMeta = {
        ...(isPlainObject(metadata) ? metadata : {}),
        forceOverride: Boolean(decided.override),
        callerModule,
      };

      const history = await this.recordHistory({
        plot,
        from: decided.from,
        to: decided.to,
        transitionType,
        reservationId,
        bookingId,
        actorUserId,
        reason: trimmedReason,
        metadata: historyMeta,
        transaction,
      });

      let timeline = null;
      if (recordTimeline) {
        timeline = await this.recordTimeline({
          plot,
          from: decided.from,
          to: decided.to,
          transitionType,
          reservationId,
          bookingId,
          actorUserId,
          reason: trimmedReason,
          metadata: historyMeta,
          transaction,
        });
      }

      const reloaded = await plot.reload({ transaction });

      logTransition('transition_applied', {
        plotRef: plot.plotRef,
        plotId: plot.id,
        from: decided.from,
        to: decided.to,
        legacyStatus: reloaded.status,
        lifecycleStatus: reloaded.lifecycleStatus,
        callerModule,
        forceOverride: Boolean(decided.override),
        hasExternalTransaction: Boolean(externalTx),
        historyId: history?.id || null,
        timelineId: timeline?.id || null,
      });

      return {
        plot: reloaded,
        from: decided.from,
        to: decided.to,
        noop: false,
        override: Boolean(decided.override),
        history,
        timeline,
      };
    };

    if (externalTx) {
      return run(externalTx);
    }

    return sequelize.transaction(async (transaction) => run(transaction));
  }
}

module.exports = new PlotLifecycleEngine();
module.exports.PlotLifecycleEngine = PlotLifecycleEngine;
module.exports.PlotLifecycleError = PlotLifecycleError;
