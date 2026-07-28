'use strict';

/**
 * Reservation Engine — owns reservation lifecycle only.
 *
 * Plot inventory updates go exclusively through plotSalesEngine.plotLifecycleService
 * (Plot Lifecycle Facade → Plot Lifecycle Engine). No direct PlotInventory writes.
 */

const { Op } = require('sequelize');
const {
  sequelize,
  PlotReservation,
  BookingTimeline,
  BookingStatusHistory,
} = require('../../models');
const plotLifecycleService = require('../plotSalesEngine/plotLifecycleService');
const timelineService = require('../plotSalesEngine/timelineService');
const { PLOT_STATUS, TIMELINE_EVENTS } = require('../plotSalesEngine/constants');
const {
  RESERVATION_TIMELINE_EVENTS,
} = require('../../constants/bookingModule');
const {
  ReservationError,
} = require('./reservationErrors');
const {
  assertTransition,
  resolveCurrentEngineStatus,
  mapEngineToLegacyStatus,
  canTransition,
  getAllowedTransitions,
  normalizeEngineStatus,
} = require('./reservationTransitions');
const {
  addDays,
  initialEngineStatus,
  computeGraceEndsAt,
} = require('./reservationPolicies');
const {
  assertCreatePayload,
  loadPlotOrThrow,
  assertPlotReservable,
  assertNoActiveReservation,
  assertCustomerRef,
  loadReservationOrThrow,
  withGrace,
  assertExtendPayload,
} = require('./reservationValidators');

const CALLER = 'booking.reservationEngine';

function roundMoney(value) {
  return Number(Number(value || 0).toFixed(2));
}

function trimReason(reason) {
  if (reason == null) return null;
  const text = String(reason).trim();
  return text || null;
}

function toPlain(row) {
  if (!row) return null;
  return typeof row.get === 'function' ? row.get({ plain: true }) : row;
}

async function runInTransaction(externalTx, work) {
  if (externalTx) return work(externalTx);
  return sequelize.transaction(async (transaction) => work(transaction));
}

async function generateReservationNumber(transaction) {
  const year = new Date().getFullYear();
  const prefix = `RSV-${year}`;
  const last = await PlotReservation.findOne({
    where: { reservationNumber: { [Op.like]: `${prefix}%` } },
    order: [['id', 'DESC']],
    transaction,
  });
  let next = 1;
  if (last?.reservationNumber) {
    const parsed = parseInt(String(last.reservationNumber).slice(-6), 10);
    if (!Number.isNaN(parsed)) next = parsed + 1;
  }
  return `${prefix}${String(next).padStart(6, '0')}`;
}

function buildAuditEntry({
  from,
  to,
  eventType,
  reason,
  actorUserId,
  transitionType,
  override,
}) {
  return {
    at: new Date().toISOString(),
    from,
    to,
    eventType,
    reason: reason || null,
    actorUserId: actorUserId || null,
    transitionType: transitionType || 'RESERVATION',
    override: Boolean(override),
    source: CALLER,
  };
}

async function writeAudit({
  reservation,
  from,
  to,
  eventType,
  title,
  description,
  reason,
  actorUserId,
  transitionType,
  override,
  metadata = {},
  transaction,
  recordPlotTimeline = false,
  plot = null,
}) {
  const plain = toPlain(reservation);
  const priorMeta = plain.metadata && typeof plain.metadata === 'object' ? plain.metadata : {};
  const auditTrail = Array.isArray(priorMeta.auditTrail) ? [...priorMeta.auditTrail] : [];
  const statusHistory = Array.isArray(priorMeta.statusHistory) ? [...priorMeta.statusHistory] : [];
  const entry = buildAuditEntry({
    from,
    to,
    eventType,
    reason,
    actorUserId,
    transitionType,
    override,
  });
  auditTrail.push(entry);
  if (from !== to) {
    statusHistory.push({
      fromStatus: from,
      toStatus: to,
      at: entry.at,
      reason: reason || null,
      actorUserId: actorUserId || null,
      transitionType: transitionType || 'RESERVATION',
    });
  }

  const nextMeta = {
    ...priorMeta,
    ...metadata,
    auditTrail,
    statusHistory,
  };

  await reservation.update({ metadata: nextMeta }, { transaction });

  // Booking-scoped audit when a booking already exists (convert linkage / M4+)
  if (plain.bookingId) {
    await BookingTimeline.create({
      bookingId: plain.bookingId,
      reservationId: plain.id,
      eventType,
      title,
      description: description || reason || title,
      actorUserId: actorUserId || null,
      createdBy: actorUserId || null,
      visibleToCustomer: false,
      metadata: {
        reservationNumber: plain.reservationNumber,
        fromStatus: from,
        toStatus: to,
        source: CALLER,
      },
    }, { transaction });

    if (from !== to) {
      await BookingStatusHistory.create({
        bookingId: plain.bookingId,
        reservationId: plain.id,
        fromStatus: from,
        toStatus: to,
        fromLegacyStatus: mapEngineToLegacyStatus(from),
        toLegacyStatus: mapEngineToLegacyStatus(to),
        transitionType: transitionType || 'RESERVATION',
        reason: reason || null,
        actorUserId: actorUserId || null,
        createdBy: actorUserId || null,
        metadata: { source: CALLER },
      }, { transaction });
    }
  }

  if (recordPlotTimeline && plot) {
    await timelineService.record({
      plotId: plot.id,
      plotRef: plot.plotRef,
      eventType: TIMELINE_EVENTS.STATUS_CHANGED,
      title,
      description: description || reason || title,
      reservationId: plain.id,
      actorUserId: actorUserId || null,
      metadata: {
        reservationNumber: plain.reservationNumber,
        engineEvent: eventType,
        fromStatus: from,
        toStatus: to,
        source: CALLER,
      },
      transaction,
    });
  }
}

async function releasePlotPointer({
  reservation,
  actorUserId,
  reason,
  transaction,
}) {
  const plot = await plotLifecycleService.findPlotById(reservation.plotId, transaction);
  const matchesPointer = Number(plot.activeReservationId) === Number(reservation.id);
  const isReserved = (plot.status || '') === PLOT_STATUS.RESERVED
    || String(plot.lifecycleStatus || '').toUpperCase() === 'RESERVED';

  if (matchesPointer && isReserved) {
    await plotLifecycleService.updatePlotStatus({
      plotId: plot.id,
      toStatus: PLOT_STATUS.AVAILABLE,
      transaction,
      reservationId: reservation.id,
      actorUserId: actorUserId || null,
      reason: reason || 'Reservation released',
      activeReservationId: null,
      metadata: { source: CALLER },
    });
  }

  return plot;
}

class ReservationEngine {
  get transitions() {
    return require('./reservationTransitions').RESERVATION_TRANSITIONS;
  }

  canTransition(fromStatus, toStatus, options) {
    return canTransition(fromStatus, toStatus, options);
  }

  getAllowedTransitions(fromStatus) {
    return getAllowedTransitions(fromStatus);
  }

  resolveStatus(reservation) {
    return resolveCurrentEngineStatus(reservation);
  }

  /**
   * Create a reservation and sync Plot → Reserved via facade.
   */
  async createReservation(payload = {}, {
    actorUserId = null,
    transaction: externalTx = null,
  } = {}) {
    const data = withGrace(assertCreatePayload(payload));

    return runInTransaction(externalTx, async (transaction) => {
      const plot = await loadPlotOrThrow(data, transaction);
      if (plot.isDeleted) {
        const { plotDeleted } = require('./reservationErrors');
        throw plotDeleted(plot.plotRef);
      }
      await assertNoActiveReservation(plot.id, transaction);
      assertPlotReservable(plot);
      await assertCustomerRef(data.customerUserId, {
        requireCustomer: data.requireCustomer,
      });

      const engineStatus = initialEngineStatus({
        autoActivate: data.autoActivate,
      });
      const legacyStatus = mapEngineToLegacyStatus(engineStatus);
      const reservationNumber = await generateReservationNumber(transaction);

      const reservation = await PlotReservation.create({
        reservationNumber,
        plotId: plot.id,
        plotRef: plot.plotRef,
        plotNumber: plot.plotNumber,
        layoutRef: plot.layoutRef,
        layoutName: plot.layoutName,
        ventureRef: plot.ventureRef,
        ventureName: plot.ventureName,
        customerName: data.customerName,
        mobile: data.mobile,
        email: data.email,
        tokenAmount: roundMoney(data.tokenAmount),
        reservationDate: data.reservationDate,
        expiryDate: data.expiryDate,
        graceEndsAt: data.graceEndsAt,
        assigneeUserId: data.assigneeUserId,
        customerUserId: data.customerUserId,
        status: legacyStatus,
        reservationStatus: engineStatus,
        source: data.source,
        createdBy: actorUserId,
        updatedBy: actorUserId,
        approvedBy: engineStatus === 'ACTIVE' ? actorUserId : null,
        approvedAt: engineStatus === 'ACTIVE' ? new Date() : null,
        version: 1,
        isDeleted: false,
        attributes: {},
        metadata: {
          ...data.metadata,
          source: CALLER,
          auditTrail: [],
          statusHistory: [],
        },
      }, { transaction });

      await plotLifecycleService.updatePlotStatus({
        plotId: plot.id,
        toStatus: PLOT_STATUS.RESERVED,
        transaction,
        reservationId: reservation.id,
        actorUserId,
        reason: 'Reservation created',
        activeReservationId: reservation.id,
        metadata: { source: CALLER, reservationNumber },
      });

      await writeAudit({
        reservation,
        from: null,
        to: engineStatus,
        eventType: RESERVATION_TIMELINE_EVENTS.RESERVATION_CREATED,
        title: 'Reservation created',
        description: `Reservation ${reservationNumber} created for plot ${plot.plotNumber}`,
        reason: 'Reservation created',
        actorUserId,
        transitionType: 'RESERVATION',
        transaction,
        recordPlotTimeline: true,
        plot,
      });

      await timelineService.record({
        plotId: plot.id,
        plotRef: plot.plotRef,
        eventType: TIMELINE_EVENTS.RESERVATION_CREATED,
        title: 'Plot Reserved',
        description: `${data.customerName} reserved plot ${plot.plotNumber}.`,
        reservationId: reservation.id,
        actorUserId,
        metadata: {
          reservationNumber,
          tokenAmount: reservation.tokenAmount,
          source: CALLER,
        },
        transaction,
      });

      await reservation.reload({ transaction });
      return reservation;
    });
  }

  /**
   * Activate a CREATED reservation (CREATED → ACTIVE).
   */
  async activateReservation(idOrNumber, {
    actorUserId = null,
    reason = 'Reservation activated',
    transaction: externalTx = null,
    forceOverride = false,
  } = {}) {
    return runInTransaction(externalTx, async (transaction) => {
      const reservation = await loadReservationOrThrow(idOrNumber, transaction);
      return this.#transition(reservation, 'ACTIVE', {
        actorUserId,
        reason,
        transaction,
        forceOverride,
        eventType: RESERVATION_TIMELINE_EVENTS.RESERVATION_ACTIVATED,
        title: 'Reservation activated',
        transitionType: 'RESERVATION',
        extraUpdates: {
          approvedBy: actorUserId,
          approvedAt: new Date(),
        },
      });
    });
  }

  /**
   * Cancel reservation and release Plot when pointer matches.
   */
  async cancelReservation(idOrNumber, {
    actorUserId = null,
    reason = 'Reservation cancelled',
    transaction: externalTx = null,
    forceOverride = false,
  } = {}) {
    return runInTransaction(externalTx, async (transaction) => {
      const reservation = await loadReservationOrThrow(idOrNumber, transaction);
      return this.#transition(reservation, 'CANCELLED', {
        actorUserId,
        reason,
        transaction,
        forceOverride,
        eventType: RESERVATION_TIMELINE_EVENTS.RESERVATION_CANCELLED,
        title: 'Reservation cancelled',
        transitionType: 'RESERVATION',
        extraUpdates: { cancelledAt: new Date() },
        releasePlot: true,
      });
    });
  }

  /**
   * Expire reservation (and release Plot when pointer matches).
   */
  async expireReservation(idOrNumber, {
    actorUserId = null,
    reason = 'Reservation expired',
    transaction: externalTx = null,
    forceOverride = false,
  } = {}) {
    return runInTransaction(externalTx, async (transaction) => {
      const reservation = await loadReservationOrThrow(idOrNumber, transaction);
      return this.#transition(reservation, 'EXPIRED', {
        actorUserId,
        reason,
        transaction,
        forceOverride,
        eventType: RESERVATION_TIMELINE_EVENTS.RESERVATION_EXPIRED,
        title: 'Reservation expired',
        transitionType: 'EXPIRY',
        extraUpdates: { expiredAt: new Date() },
        releasePlot: true,
      });
    });
  }

  /**
   * Explicit release (terminal). Releases Plot pointer when held.
   */
  async releaseReservation(idOrNumber, {
    actorUserId = null,
    reason = 'Reservation released',
    transaction: externalTx = null,
    forceOverride = false,
  } = {}) {
    return runInTransaction(externalTx, async (transaction) => {
      const reservation = await loadReservationOrThrow(idOrNumber, transaction);
      return this.#transition(reservation, 'RELEASED', {
        actorUserId,
        reason,
        transaction,
        forceOverride,
        eventType: RESERVATION_TIMELINE_EVENTS.RESERVATION_RELEASED,
        title: 'Reservation released',
        transitionType: 'RELEASE',
        releasePlot: true,
      });
    });
  }

  /**
   * Enter grace period after expiryDate but before graceEndsAt.
   */
  async enterGracePeriod(idOrNumber, {
    actorUserId = null,
    reason = 'Reservation entered grace period',
    transaction: externalTx = null,
    forceOverride = false,
  } = {}) {
    return runInTransaction(externalTx, async (transaction) => {
      const reservation = await loadReservationOrThrow(idOrNumber, transaction);
      return this.#transition(reservation, 'GRACE_PERIOD', {
        actorUserId,
        reason,
        transaction,
        forceOverride,
        eventType: RESERVATION_TIMELINE_EVENTS.RESERVATION_GRACE,
        title: 'Reservation grace period',
        transitionType: 'GRACE',
        releasePlot: false,
      });
    });
  }

  /**
   * Extend hold window / grace. May return GRACE_PERIOD → ACTIVE.
   */
  async extendReservation(idOrNumber, payload = {}, {
    actorUserId = null,
    reason = 'Reservation extended',
    transaction: externalTx = null,
  } = {}) {
    assertExtendPayload(payload);

    return runInTransaction(externalTx, async (transaction) => {
      const reservation = await loadReservationOrThrow(idOrNumber, transaction);
      const from = resolveCurrentEngineStatus(reservation);
      if (['CONVERTED', 'CANCELLED', 'RELEASED', 'EXPIRED'].includes(from)) {
        assertTransition(from, 'ACTIVE', { forceOverride: false });
      }

      const nextExpiry = payload.expiryDate
        ? new Date(payload.expiryDate)
        : addDays(reservation.expiryDate || new Date(), payload.days || 7);

      let graceEndsAt = computeGraceEndsAt({
        expiryDate: nextExpiry,
        graceDays: payload.graceDays,
      });
      if (payload.graceDays == null && reservation.graceEndsAt && reservation.expiryDate) {
        const priorSpan = new Date(reservation.graceEndsAt).getTime()
          - new Date(reservation.expiryDate).getTime();
        if (priorSpan > 0) {
          graceEndsAt = new Date(nextExpiry.getTime() + priorSpan);
        }
      }
      if (payload.graceDays === 0) graceEndsAt = null;

      const updates = {
        expiryDate: nextExpiry,
        graceEndsAt,
        updatedBy: actorUserId,
        version: Number(reservation.version || 1) + 1,
      };

      let to = from;
      if (from === 'GRACE_PERIOD') {
        assertTransition(from, 'ACTIVE');
        to = 'ACTIVE';
        updates.reservationStatus = 'ACTIVE';
        updates.status = mapEngineToLegacyStatus('ACTIVE');
      }

      await reservation.update(updates, { transaction });

      const plot = await plotLifecycleService.findPlotById(reservation.plotId, transaction);
      await writeAudit({
        reservation,
        from,
        to,
        eventType: RESERVATION_TIMELINE_EVENTS.RESERVATION_EXTENDED,
        title: 'Reservation extended',
        description: `Extended until ${nextExpiry.toISOString()}`,
        reason,
        actorUserId,
        transitionType: 'EXTEND',
        transaction,
        recordPlotTimeline: true,
        plot,
        metadata: {
          extendedAt: new Date().toISOString(),
          extendedBy: actorUserId,
          extensionDays: payload.days || null,
        },
      });

      await reservation.reload({ transaction });
      return reservation;
    });
  }

  /**
   * Reservation-side convert only — does not create Booking or move Plot to Booked.
   */
  async markConverted(idOrNumber, {
    actorUserId = null,
    reason = 'Reservation converted',
    bookingId = null,
    transaction: externalTx = null,
    forceOverride = false,
  } = {}) {
    return runInTransaction(externalTx, async (transaction) => {
      const reservation = await loadReservationOrThrow(idOrNumber, transaction);
      const extraUpdates = {};
      if (bookingId != null) extraUpdates.bookingId = bookingId;

      return this.#transition(reservation, 'CONVERTED', {
        actorUserId,
        reason,
        transaction,
        forceOverride,
        eventType: RESERVATION_TIMELINE_EVENTS.RESERVATION_CONVERTED,
        title: 'Reservation converted',
        transitionType: 'CONVERT',
        extraUpdates,
        releasePlot: false,
      });
    });
  }

  /**
   * Batch processor: ACTIVE → GRACE_PERIOD or EXPIRED based on clocks.
   */
  async processDueReservations(now = new Date(), {
    actorUserId = null,
  } = {}) {
    const due = await PlotReservation.findAll({
      where: {
        isDeleted: { [Op.or]: [false, null] },
        [Op.or]: [
          { reservationStatus: { [Op.in]: ['CREATED', 'ACTIVE', 'GRACE_PERIOD'] } },
          {
            reservationStatus: { [Op.or]: [null, ''] },
            status: {
              [Op.in]: ['PENDING_APPROVAL', 'ACTIVE', 'APPROVED'],
            },
          },
        ],
        expiryDate: { [Op.lt]: now },
      },
    });

    const results = [];
    for (const reservation of due) {
      try {
        const graceEnds = reservation.graceEndsAt ? new Date(reservation.graceEndsAt) : null;
        const current = resolveCurrentEngineStatus(reservation);

        if (graceEnds && now.getTime() <= graceEnds.getTime()) {
          if (current !== 'GRACE_PERIOD') {
            const updated = await this.enterGracePeriod(reservation.id, {
              actorUserId,
              reason: 'Automatic grace period',
            });
            results.push({
              id: reservation.id,
              status: resolveCurrentEngineStatus(updated),
              action: 'GRACE',
            });
          } else {
            results.push({ id: reservation.id, status: current, action: 'SKIP' });
          }
        } else {
          const updated = await this.expireReservation(reservation.id, {
            actorUserId,
            reason: 'Automatic expiry',
          });
          results.push({
            id: reservation.id,
            status: resolveCurrentEngineStatus(updated),
            action: 'EXPIRED',
          });
        }
      } catch (error) {
        results.push({
          id: reservation.id,
          action: 'ERROR',
          error: error.message,
          code: error.code || null,
        });
      }
    }

    return results;
  }

  async #transition(reservation, toStatus, {
    actorUserId,
    reason,
    transaction,
    forceOverride = false,
    eventType,
    title,
    transitionType,
    extraUpdates = {},
    releasePlot = false,
  }) {
    const from = resolveCurrentEngineStatus(reservation);
    const decided = assertTransition(from, toStatus, {
      forceOverride,
      reason,
    });

    if (decided.noop) {
      await reservation.reload({ transaction });
      return reservation;
    }

    const updates = {
      reservationStatus: decided.to,
      status: mapEngineToLegacyStatus(decided.to),
      updatedBy: actorUserId,
      version: Number(reservation.version || 1) + 1,
      ...extraUpdates,
    };

    await reservation.update(updates, { transaction });

    let plot = null;
    if (releasePlot) {
      plot = await releasePlotPointer({
        reservation,
        actorUserId,
        reason: trimReason(reason) || title,
        transaction,
      });
    } else {
      plot = await plotLifecycleService.findPlotById(reservation.plotId, transaction);
    }

    await writeAudit({
      reservation,
      from: decided.from,
      to: decided.to,
      eventType: eventType || RESERVATION_TIMELINE_EVENTS.STATUS_CHANGED,
      title: title || `Reservation ${decided.to}`,
      description: trimReason(reason) || title,
      reason: trimReason(reason),
      actorUserId,
      transitionType: decided.override ? 'ADMIN_OVERRIDE' : transitionType,
      override: decided.override,
      transaction,
      recordPlotTimeline: true,
      plot,
    });

    await reservation.reload({ transaction });
    return reservation;
  }
}

module.exports = new ReservationEngine();
module.exports.ReservationEngine = ReservationEngine;
module.exports.ReservationError = ReservationError;
module.exports.normalizeEngineStatus = normalizeEngineStatus;
module.exports.mapEngineToLegacyStatus = mapEngineToLegacyStatus;
