'use strict';

const appNotificationService = require('../appNotificationService');
const { ROLES } = require('../../constants/hierarchy');

class NotificationService {
  async reservationCreated({ reservation, plot, actorUserId = null }) {
    const metadata = {
      reservationId: reservation.id,
      reservationNumber: reservation.reservationNumber,
      plotRef: plot.plotRef,
      plotNumber: plot.plotNumber,
    };

    const tasks = [
      appNotificationService.notifyAdmins({
        eventType: 'PLOT_RESERVATION_CREATED',
        title: 'New Plot Reservation',
        message: `${reservation.customerName} reserved plot ${plot.plotNumber} (${plot.layoutName || plot.layoutRef}).`,
        level: 'INFO',
        priority: 'HIGH',
        entityType: 'PLOT_RESERVATION',
        entityId: reservation.id,
        metadata,
      }),
    ];

    if (reservation.assigneeUserId) {
      tasks.push(
        appNotificationService.notify({
          eventType: 'PLOT_RESERVATION_ASSIGNED',
          recipientUserId: reservation.assigneeUserId,
          recipientRole: ROLES.AREA_BUSINESS_EXECUTIVE,
          title: 'Plot Reservation Assigned',
          message: `Plot ${plot.plotNumber} reserved by ${reservation.customerName}.`,
          level: 'INFO',
          priority: 'HIGH',
          entityType: 'PLOT_RESERVATION',
          entityId: reservation.id,
          metadata,
        })
      );
    }

    if (reservation.customerUserId) {
      tasks.push(
        appNotificationService.notify({
          eventType: 'PLOT_RESERVATION_CREATED',
          recipientUserId: reservation.customerUserId,
          recipientRole: ROLES.CUSTOMER,
          title: 'Plot Reserved',
          message: `Your reservation ${reservation.reservationNumber} for plot ${plot.plotNumber} is recorded.`,
          level: 'SUCCESS',
          priority: 'MEDIUM',
          entityType: 'PLOT_RESERVATION',
          entityId: reservation.id,
          metadata,
        })
      );
    }

    await Promise.allSettled(tasks);
  }

  async reservationApproved({ reservation, plot }) {
    await appNotificationService.notifyAdmins({
      eventType: 'PLOT_RESERVATION_APPROVED',
      title: 'Plot Reservation Approved',
      message: `Reservation ${reservation.reservationNumber} approved for plot ${plot.plotNumber}.`,
      level: 'SUCCESS',
      priority: 'MEDIUM',
      entityType: 'PLOT_RESERVATION',
      entityId: reservation.id,
      metadata: { reservationNumber: reservation.reservationNumber, plotRef: plot.plotRef },
    });
  }

  async reservationExpired({ reservation, plot }) {
    await appNotificationService.notifyAdmins({
      eventType: 'PLOT_RESERVATION_EXPIRED',
      title: 'Plot Reservation Expired',
      message: `Reservation ${reservation.reservationNumber} expired. Plot ${plot.plotNumber} is available again.`,
      level: 'WARNING',
      priority: 'MEDIUM',
      entityType: 'PLOT_RESERVATION',
      entityId: reservation.id,
      metadata: { reservationNumber: reservation.reservationNumber, plotRef: plot.plotRef },
    });
  }

  async bookingCreated({ booking, plot, reservation }) {
    const message = `Booking ${booking.bookingNumber} created for plot ${plot.plotNumber}.`;
    await appNotificationService.notifyAdmins({
      eventType: 'PLOT_BOOKING_CREATED',
      title: 'Plot Booking Created',
      message,
      level: 'SUCCESS',
      priority: 'HIGH',
      entityType: 'BOOKING',
      entityId: booking.id,
      metadata: {
        bookingNumber: booking.bookingNumber,
        reservationNumber: reservation?.reservationNumber,
        plotRef: plot.plotRef,
      },
    });
  }

  async paymentReceived({ booking, plot, payment }) {
    await appNotificationService.notifyAdmins({
      eventType: 'PLOT_PAYMENT_RECEIVED',
      title: 'Plot Payment Received',
      message: `Payment of ₹${payment.amount} received for booking ${booking.bookingNumber}.`,
      level: 'SUCCESS',
      priority: 'MEDIUM',
      entityType: 'PAYMENT',
      entityId: payment.id,
      metadata: { bookingNumber: booking.bookingNumber, plotRef: plot.plotRef },
    });
  }
}

module.exports = new NotificationService();
