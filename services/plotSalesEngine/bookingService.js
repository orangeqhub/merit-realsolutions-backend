'use strict';

const { sequelize, PlotReservation, Booking, Payment } = require('../../models');
const bookingRepository = require('../../repositories/bookingRepository');
const bookingSettingRepository = require('../../repositories/bookingSettingRepository');
const plotLifecycleService = require('./plotLifecycleService');
const timelineService = require('./timelineService');
const notificationService = require('./notificationService');
const paymentService = require('./paymentService');
const {
  PLOT_STATUS,
  RESERVATION_STATUS,
  TIMELINE_EVENTS,
} = require('./constants');

function roundMoney(value) {
  return Number(Number(value || 0).toFixed(2));
}

class BookingService {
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
    } = payload;

    const transaction = await sequelize.transaction();

    try {
      const reservation = await PlotReservation.findByPk(reservationId, { transaction });
      if (!reservation) {
        const error = new Error('Reservation not found');
        error.status = 404;
        throw error;
      }

      if (reservation.status !== RESERVATION_STATUS.APPROVED) {
        const error = new Error('Reservation must be approved before booking');
        error.status = 409;
        error.code = 'RESERVATION_NOT_APPROVED';
        throw error;
      }

      const plot = await plotLifecycleService.findPlotById(reservation.plotId, transaction);
      plotLifecycleService.assertReserved(plot);

      const settings = await bookingSettingRepository.getSettings();
      const price = roundMoney(agreementValue ?? plot.totalPrice);
      const advance = roundMoney(advancePaid);
      const bookingNumber = await bookingRepository.generateBookingNumber(transaction);

      const booking = await bookingRepository.create(
        {
          entityType: 'PLOT',
          entityId: plot.id,
          customerUserId: reservation.customerUserId,
          customerName: reservation.customerName,
          mobile: reservation.mobile,
          email: reservation.email,
          amount: advance,
          gstAmount: 0,
          otherCharges: 0,
          totalAmount: advance,
          propertyPrice: price,
          totalPaid: advance,
          remainingBalance: roundMoney(price - advance),
          status: 'BOOKED',
          assigneeUserId: reservation.assigneeUserId,
          visitDate: bookingDate || new Date().toISOString().split('T')[0],
          comments: payload.comments || JSON.stringify({ paymentPlan, plotRef: plot.plotRef }),
        },
        transaction
      );

      await reservation.update(
        {
          status: RESERVATION_STATUS.CONVERTED,
          bookingId: booking.id,
        },
        { transaction }
      );

      await plotLifecycleService.updatePlotStatus({
        plotId: plot.id,
        toStatus: PLOT_STATUS.BOOKED,
        transaction,
        reservationId: reservation.id,
        bookingId: booking.id,
        actorUserId: actorUser?.id || null,
        reason: 'Converted to booking',
        activeReservationId: null,
        activeBookingId: booking.id,
      });

      if (advance > 0) {
        await paymentService.recordAdvance({
          booking,
          plot,
          amount: advance,
          actorUser,
          transaction,
        });
      }

      await timelineService.record({
        plotId: plot.id,
        plotRef: plot.plotRef,
        eventType: TIMELINE_EVENTS.BOOKING_CREATED,
        title: 'Plot Booked',
        description: `Booking ${booking.bookingNumber} created for plot ${plot.plotNumber}.`,
        reservationId: reservation.id,
        bookingId: booking.id,
        actorUserId: actorUser?.id || null,
        metadata: { agreementValue: price, advancePaid: advance, paymentPlan },
        transaction,
      });

      await transaction.commit();

      const fullBooking = await bookingRepository.findById(booking.id);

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

      return this.mapToClient(fullBooking, plot, reservation);
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  }

  async updatePlotBookingStatus(bookingId, status, actorUser = null) {
    const booking = await bookingRepository.findById(bookingId);
    if (!booking || booking.entityType !== 'PLOT') {
      const error = new Error('Plot booking not found');
      error.status = 404;
      throw error;
    }

    const plotStatusMap = {
      BOOKED: PLOT_STATUS.BOOKED,
      REGISTERED: PLOT_STATUS.REGISTERED,
      SOLD: PLOT_STATUS.SOLD,
      CANCELLED: PLOT_STATUS.AVAILABLE,
      EXPIRED: PLOT_STATUS.AVAILABLE,
    };

    const nextPlotStatus = plotStatusMap[status];
    const transaction = await sequelize.transaction();

    try {
      await bookingRepository.updateById(bookingId, { status }, transaction);

      if (nextPlotStatus) {
        const plot = await plotLifecycleService.findPlotById(booking.entityId, transaction);
        await plotLifecycleService.updatePlotStatus({
          plotId: plot.id,
          toStatus: nextPlotStatus,
          transaction,
          bookingId: booking.id,
          actorUserId: actorUser?.id || null,
          reason: `Booking status updated to ${status}`,
          activeBookingId: ['CANCELLED', 'EXPIRED'].includes(status) ? null : booking.id,
        });

        const eventType =
          status === 'REGISTERED'
            ? TIMELINE_EVENTS.REGISTERED
            : status === 'SOLD'
              ? TIMELINE_EVENTS.SOLD
              : TIMELINE_EVENTS.STATUS_CHANGED;

        await timelineService.record({
          plotId: plot.id,
          plotRef: plot.plotRef,
          eventType,
          title: `Plot ${nextPlotStatus}`,
          description: `Booking ${booking.bookingNumber} marked ${status}.`,
          bookingId: booking.id,
          actorUserId: actorUser?.id || null,
          transaction,
        });
      }

      await transaction.commit();
      return bookingRepository.findById(bookingId);
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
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
