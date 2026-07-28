'use strict';

/**
 * Legacy Plot Booking Service facade (Booking Module M5).
 *
 * Preserves public method signatures for portals / Sales CRM / finance.
 * Canonical lifecycle logic lives in services/booking/bookingEngine.
 *
 * Side effects kept at the facade boundary (not owned by Booking Engine):
 * - paymentService.recordAdvance (money movement stays outside Booking Engine)
 * - financeModuleService.onBookingCreated (best-effort post-commit)
 * - notificationService.bookingCreated (best-effort post-commit)
 */

const { sequelize, PlotReservation } = require('../../models');
const bookingRepository = require('../../repositories/bookingRepository');
const plotLifecycleService = require('./plotLifecycleService');
const timelineService = require('./timelineService');
const notificationService = require('./notificationService');
const paymentService = require('./paymentService');
const bookingEngine = require('../booking/bookingEngine');
const { PLOT_STATUS, TIMELINE_EVENTS } = require('./constants');

function roundMoney(value) {
  return Number(Number(value || 0).toFixed(2));
}

/**
 * Map legacy Bookings.status values onto Booking Engine statuses.
 */
function mapLegacyUpdateToEngineStatus(status) {
  const raw = String(status || '').trim().toUpperCase();
  const map = {
    BOOKED: 'CONFIRMED',
    PAYMENT_PENDING: 'CONFIRMED',
    CONFIRMED: 'CONFIRMED',
    PARTIALLY_PAID: 'PARTIALLY_PAID',
    FULLY_PAID: 'FULLY_PAID',
    REGISTRATION_PENDING: 'READY_FOR_REGISTRATION',
    READY_FOR_REGISTRATION: 'READY_FOR_REGISTRATION',
    REGISTERED: 'REGISTERED',
    SOLD: 'COMPLETED',
    COMPLETED: 'COMPLETED',
    CANCELLED: 'CANCELLED',
    EXPIRED: 'CANCELLED',
    VOID: 'VOID',
    TRANSFERRED: 'TRANSFERRED',
    REOPENED: 'REOPENED',
    DRAFT: 'DRAFT',
  };
  return map[raw] || null;
}

class BookingService {
  /** Canonical engine — used by M5 verification. */
  get engine() {
    return bookingEngine;
  }

  mapToClient(booking, plot = null, reservation = null) {
    const plain = booking.get ? booking.get({ plain: true }) : booking;
    return {
      id: plain.id,
      uuid: plain.uuid,
      bookingNumber: plain.bookingNumber,
      bookingReference: plain.bookingReference,
      entityType: plain.entityType,
      entityId: plain.entityId,
      customerName: plain.customerName,
      mobile: plain.mobile,
      email: plain.email,
      agreementValue: roundMoney(plain.propertyPrice),
      advancePaid: roundMoney(plain.totalPaid),
      outstandingBalance: roundMoney(plain.remainingBalance),
      status: plain.status,
      bookingStatus: plain.bookingStatus || null,
      reservationExpiresAt: plain.reservationExpiresAt,
      assigneeUserId: plain.assigneeUserId,
      plot: plot
        ? {
            id: plot.id,
            plotRef: plot.plotRef,
            plotNumber: plot.plotNumber,
            layoutRef: plot.layoutRef,
            status: plot.status,
          }
        : null,
      reservation: reservation
        ? {
            id: reservation.id,
            reservationNumber: reservation.reservationNumber,
          }
        : null,
      createdAt: plain.createdAt,
      updatedAt: plain.updatedAt,
    };
  }

  async convertReservationToBooking(reservationId, payload = {}, actorUser = null) {
    const {
      agreementValue,
      advancePaid = 0,
      bookingDate,
      paymentPlan = [],
      transaction: externalTx = null,
    } = payload;

    const advance = roundMoney(advancePaid);

    const runConvert = async (transaction) => {
      const result = await bookingEngine.convertReservationToBooking(
        reservationId,
        {
          agreementValue,
          advancePaid: advance,
          comments: payload.comments
            || JSON.stringify({
              paymentPlan,
              bookingDate: bookingDate || null,
            }),
          source: payload.source,
          draft: Boolean(payload.draft),
          metadata: {
            paymentPlan,
            bookingDate: bookingDate || null,
            legacyFacade: 'plotSalesEngine.bookingService',
            ...(payload.metadata && typeof payload.metadata === 'object'
              ? payload.metadata
              : {}),
          },
        },
        {
          actorUserId: actorUser?.id || null,
          transaction,
        }
      );

      // Money movement remains outside Booking Engine (Payment Module boundary).
      if (advance > 0) {
        await paymentService.recordAdvance({
          booking: result.booking,
          plot: result.plot,
          amount: advance,
          actorUser,
          transaction,
        });
      }

      return result;
    };

    const converted = externalTx
      ? await runConvert(externalTx)
      : await sequelize.transaction(async (transaction) => runConvert(transaction));

    const fullBooking = await bookingRepository.findById(converted.booking.id);
    const plot = converted.plot
      || await plotLifecycleService.findPlotById(fullBooking.entityId).catch(() => null);
    const reservation = converted.reservation
      || await PlotReservation.findByPk(reservationId).catch(() => null);

    // Post-commit side effects only when this facade owned the transaction.
    if (!externalTx) {
      try {
        const financeModuleService = require('../financeModuleService');
        await financeModuleService.onBookingCreated(fullBooking, {
          paymentPlan,
          actor: actorUser,
        });
      } catch {
        // Finance bootstrap is best-effort after booking commit.
      }

      try {
        await notificationService.bookingCreated({
          booking: fullBooking,
          plot,
          reservation,
        });
      } catch {
        // Non-blocking
      }
    }

    return this.mapToClient(fullBooking, plot, reservation);
  }

  async updatePlotBookingStatus(bookingId, status, actorUser = null) {
    const booking = await bookingRepository.findById(bookingId);
    if (!booking || booking.entityType !== 'PLOT') {
      const error = new Error('Plot booking not found');
      error.status = 404;
      throw error;
    }

    const engineStatus = mapLegacyUpdateToEngineStatus(status);
    if (!engineStatus) {
      const error = new Error(`Unsupported booking status: ${status}`);
      error.status = 400;
      throw error;
    }

    const actorUserId = actorUser?.id || null;
    const reason = `Booking status updated to ${status}`;

    // Legacy callers jump statuses (BOOKED → REGISTERED / SOLD). Use override.
    if (engineStatus === 'CANCELLED') {
      await bookingEngine.cancelBooking(bookingId, {
        actorUserId,
        reason,
        forceOverride: true,
      });
    } else if (engineStatus === 'VOID') {
      await bookingEngine.voidBooking(bookingId, {
        actorUserId,
        reason,
        forceOverride: true,
      });
    } else {
      await bookingEngine.transition(bookingId, engineStatus, {
        actorUserId,
        reason,
        forceOverride: true,
        syncPlot: true,
      });
    }

    // Preserve legacy plot timeline event types used by dashboards/reports.
    if (status === 'REGISTERED' || status === 'SOLD') {
      try {
        const plot = await plotLifecycleService.findPlotById(booking.entityId);
        await timelineService.record({
          plotId: plot.id,
          plotRef: plot.plotRef,
          eventType: status === 'REGISTERED'
            ? TIMELINE_EVENTS.REGISTERED
            : TIMELINE_EVENTS.SOLD,
          title: `Plot ${status === 'REGISTERED' ? PLOT_STATUS.REGISTERED : PLOT_STATUS.SOLD}`,
          description: `Booking ${booking.bookingNumber} marked ${status}.`,
          bookingId: booking.id,
          actorUserId,
        });
      } catch {
        // Non-blocking BC timeline
      }
    }

    return bookingRepository.findById(bookingId);
  }

  async getPlotBooking(bookingId) {
    const booking = await bookingRepository.findById(bookingId);
    if (!booking || booking.entityType !== 'PLOT') {
      const error = new Error('Plot booking not found');
      error.status = 404;
      throw error;
    }

    const plot = await plotLifecycleService.findPlotById(booking.entityId);
    const reservation = await PlotReservation.findOne({ where: { bookingId: booking.id } });

    return {
      booking: this.mapToClient(booking, plot, reservation),
      ledger: await paymentService.getLedger(booking.id),
      timeline: await timelineService.listByPlot(plot.id),
    };
  }

  async listPlotBookings(filters = {}) {
    const result = await bookingRepository.findAndCount({
      ...filters,
      entityType: 'PLOT',
    });

    const items = [];
    for (const row of result.rows) {
      const plot = await plotLifecycleService.findPlotById(row.entityId).catch(() => null);
      items.push(this.mapToClient(row, plot));
    }

    return { items, meta: result.meta };
  }
}

module.exports = new BookingService();
