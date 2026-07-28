'use strict';

/**
 * Legacy Reservation Service facade (Booking Module M5).
 *
 * Preserves public method signatures for portals / Sales CRM / schedulers.
 * Canonical lifecycle logic lives in services/booking/reservationEngine.
 */

const { PlotReservation } = require('../../models');
const plotLifecycleService = require('./plotLifecycleService');
const timelineService = require('./timelineService');
const notificationService = require('./notificationService');
const userService = require('../userService');
const reservationEngine = require('../booking/reservationEngine');
const { RESERVATION_STATUS, TIMELINE_EVENTS } = require('./constants');

function roundMoney(value) {
  return Number(Number(value || 0).toFixed(2));
}

/**
 * Dual-write APPROVED on legacy `status` after engine activation so CRM/portals
 * that still filter/convert on APPROVED keep working. Engine status stays ACTIVE.
 */
async function applyLegacyApprovedMarker(reservation, actorUserId = null, transaction = null) {
  if (!reservation) return reservation;
  const plain = reservation.get ? reservation.get({ plain: true }) : reservation;
  if (plain.reservationStatus === 'ACTIVE' && plain.status !== RESERVATION_STATUS.APPROVED) {
    await reservation.update({
      status: RESERVATION_STATUS.APPROVED,
      approvedBy: plain.approvedBy || actorUserId || null,
      approvedAt: plain.approvedAt || new Date(),
    }, { transaction: transaction || undefined });
    await reservation.reload({ transaction: transaction || undefined });
  }
  return reservation;
}

class ReservationService {
  /** Canonical engine — used by M5 verification. */
  get engine() {
    return reservationEngine;
  }

  mapToClient(record) {
    const plain = record.get ? record.get({ plain: true }) : record;
    return {
      id: plain.id,
      uuid: plain.uuid,
      reservationNumber: plain.reservationNumber,
      plotId: plain.plotId,
      plotRef: plain.plotRef,
      plotNumber: plain.plotNumber,
      layoutRef: plain.layoutRef,
      layoutName: plain.layoutName,
      ventureRef: plain.ventureRef,
      ventureName: plain.ventureName,
      customerName: plain.customerName,
      mobile: plain.mobile,
      email: plain.email,
      tokenAmount: roundMoney(plain.tokenAmount),
      reservationDate: plain.reservationDate,
      expiryDate: plain.expiryDate,
      assigneeUserId: plain.assigneeUserId,
      customerUserId: plain.customerUserId,
      bookingId: plain.bookingId,
      status: plain.status,
      reservationStatus: plain.reservationStatus || null,
      source: plain.source,
      approvedAt: plain.approvedAt,
      metadata: plain.metadata || {},
      createdAt: plain.createdAt,
      updatedAt: plain.updatedAt,
    };
  }

  async createReservation(payload = {}, actorUser = null) {
    const {
      plotRef,
      plotId,
      customerName,
      mobile,
      email,
      tokenAmount = 0,
      reservationDate,
      expiryDate,
      assigneeUserId = null,
      customerUserId = null,
      source = 'WEBSITE',
      autoApprove = false,
      metadata = {},
      holdDays,
      graceDays,
      transaction: externalTx = null,
    } = payload;

    if (!customerName?.trim()) {
      const error = new Error('Customer name is required');
      error.status = 400;
      throw error;
    }

    const normalizedMobile = userService.normalizeMobile(mobile);
    if (!normalizedMobile) {
      const error = new Error('Valid mobile number is required');
      error.status = 400;
      throw error;
    }

    let reservation;
    try {
      reservation = await reservationEngine.createReservation(
        {
          plotRef,
          plotId,
          customerName,
          mobile: normalizedMobile,
          email,
          tokenAmount,
          reservationDate,
          expiryDate,
          assigneeUserId,
          customerUserId: customerUserId || actorUser?.id || null,
          source,
          autoApprove,
          autoActivate: autoApprove,
          metadata: {
            ...(metadata && typeof metadata === 'object' ? metadata : {}),
            legacyFacade: 'plotSalesEngine.reservationService',
          },
          holdDays,
          graceDays,
        },
        {
          actorUserId: actorUser?.id || null,
          transaction: externalTx || null,
        }
      );
    } catch (error) {
      if (error && error.status == null && error.code === 'ACTIVE_RESERVATION_EXISTS') {
        error.status = 409;
      }
      throw error;
    }

    if (autoApprove) {
      reservation = await applyLegacyApprovedMarker(
        reservation,
        actorUser?.id || null,
        externalTx || null
      );
    }

    // Notifications only after an owning transaction has committed (or none supplied).
    if (!externalTx) {
      const plot = await plotLifecycleService.findPlotById(reservation.plotId).catch(() => null);
      try {
        await notificationService.reservationCreated({
          reservation,
          plot,
          actorUserId: actorUser?.id || null,
        });
      } catch {
        // Non-blocking
      }
    }

    return this.mapToClient(reservation);
  }

  async approveReservation(reservationId, actorUser) {
    let reservation = await reservationEngine.activateReservation(reservationId, {
      actorUserId: actorUser?.id || null,
      reason: 'Reservation approved',
    });

    reservation = await applyLegacyApprovedMarker(reservation, actorUser?.id || null);

    const plot = await plotLifecycleService.findPlotById(reservation.plotId).catch(() => null);

    if (plot) {
      try {
        await timelineService.record({
          plotId: plot.id,
          plotRef: plot.plotRef,
          eventType: TIMELINE_EVENTS.RESERVATION_APPROVED,
          title: 'Reservation Approved',
          description: `Reservation ${reservation.reservationNumber} approved.`,
          reservationId: reservation.id,
          actorUserId: actorUser?.id || null,
        });
      } catch {
        // Non-blocking BC timeline event
      }
    }

    try {
      await notificationService.reservationApproved({ reservation, plot });
    } catch {
      // Non-blocking
    }

    return this.mapToClient(reservation);
  }

  async cancelReservation(reservationId, actorUser, reason = 'Cancelled') {
    const reservation = await reservationEngine.cancelReservation(reservationId, {
      actorUserId: actorUser?.id || null,
      reason: reason || 'Cancelled',
    });
    return this.mapToClient(reservation);
  }

  async extendReservation(reservationId, { days = 7, expiryDate } = {}, actorUser = null) {
    const reservation = await reservationEngine.extendReservation(
      reservationId,
      { days, expiryDate },
      {
        actorUserId: actorUser?.id || null,
        reason: 'Reservation extended',
      }
    );
    return this.mapToClient(reservation);
  }

  async processExpiredReservations(now = new Date()) {
    const engineResults = await reservationEngine.processDueReservations(now, {
      actorUserId: null,
    });

    const results = [];
    for (const item of engineResults) {
      if (item.action === 'EXPIRED') {
        results.push({ reservationId: item.id, status: 'EXPIRED' });
        try {
          const reservation = await PlotReservation.findByPk(item.id);
          const plot = reservation
            ? await plotLifecycleService.findPlotById(reservation.plotId).catch(() => null)
            : null;
          if (reservation && plot) {
            await notificationService.reservationExpired({ reservation, plot });
          }
        } catch {
          // Non-blocking
        }
      } else if (item.action === 'ERROR') {
        results.push({ reservationId: item.id, error: item.error });
      } else if (item.action === 'GRACE') {
        results.push({ reservationId: item.id, status: 'GRACE_PERIOD' });
      } else {
        results.push({ reservationId: item.id, status: item.status || item.action });
      }
    }

    return { processed: results.length, results };
  }

  async getById(id) {
    const reservation = await PlotReservation.findByPk(id);
    if (!reservation) {
      const error = new Error('Reservation not found');
      error.status = 404;
      throw error;
    }
    return this.mapToClient(reservation);
  }

  async list(filters = {}) {
    const where = {};
    if (filters.status) where.status = filters.status;
    if (filters.plotRef) where.plotRef = filters.plotRef;
    if (filters.assigneeUserId) where.assigneeUserId = filters.assigneeUserId;
    if (filters.ventureRef) where.ventureRef = filters.ventureRef;
    if (filters.layoutRef) where.layoutRef = filters.layoutRef;

    const rows = await PlotReservation.findAll({
      where,
      order: [['createdAt', 'DESC']],
      limit: Math.min(Number(filters.limit) || 100, 500),
    });

    return rows.map((row) => this.mapToClient(row));
  }
}

module.exports = new ReservationService();
