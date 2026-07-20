'use strict';

const fs = require('fs');
const path = require('path');
const { User, SalesFollowUp } = require('../models');
const appNotificationService = require('./appNotificationService');
const salesLifecycleService = require('./salesLifecycleService');
const paymentReceiptService = require('./paymentReceiptService');
const { ROLES } = require('../constants/hierarchy');

function roundMoney(value) {
  return Number(Number(value || 0).toFixed(2));
}

function daysUntil(dateValue) {
  if (!dateValue) return null;
  return Math.max(0, Math.ceil((new Date(dateValue) - new Date()) / 86400000));
}

function priorityForDaysLeft(daysLeft) {
  if (daysLeft == null) return 'MEDIUM';
  if (daysLeft <= 1) return 'URGENT';
  if (daysLeft <= 3) return 'HIGH';
  if (daysLeft <= 7) return 'MEDIUM';
  return 'LOW';
}

class PaymentSyncService {
  async syncPaymentSubmitted(booking, payment, entity = null, transaction = null) {
    try {
      await salesLifecycleService.syncPaymentPending(booking, payment, entity, transaction);
    } catch {
      // Non-blocking lifecycle sync.
    }

    const amountLabel = `₹${Number(payment.amount).toLocaleString('en-IN')}`;
    const metadata = {
      paymentNumber: payment.paymentNumber,
      bookingNumber: booking.bookingNumber,
      bookingId: booking.id,
      bookingUuid: booking.uuid,
      paymentId: payment.id,
      customerUserId: booking.customerUserId,
    };

    if (booking.customerUserId) {
      await appNotificationService.notify({
        eventType: 'PAYMENT_PENDING',
        recipientUserId: booking.customerUserId,
        recipientRole: ROLES.CUSTOMER,
        title: 'Payment Submitted',
        message: `Your payment ${payment.paymentNumber} of ${amountLabel} is under review.`,
        level: 'INFO',
        priority: 'MEDIUM',
        entityType: 'PAYMENT',
        entityId: payment.id,
        metadata,
      }, transaction);
    }

    if (booking.assigneeUserId) {
      const assignee = await User.findByPk(booking.assigneeUserId, { transaction });
      if (assignee) {
        await appNotificationService.notify({
          eventType: 'PAYMENT_PENDING',
          recipientUserId: assignee.id,
          recipientRole: assignee.role,
          title: 'Customer Payment Pending Approval',
          message: `${booking.customerName} submitted ${amountLabel} for booking ${booking.bookingNumber}.`,
          level: 'INFO',
          priority: 'HIGH',
          entityType: 'PAYMENT',
          entityId: payment.id,
          metadata,
        }, transaction);
      }
    }

    await appNotificationService.notifyAdmins({
      eventType: 'PAYMENT_PENDING',
      title: 'Payment Pending Approval',
      message: `${booking.customerName} — ${amountLabel} on booking ${booking.bookingNumber} (${payment.paymentMethod}).`,
      level: 'WARNING',
      priority: 'HIGH',
      entityType: 'PAYMENT',
      entityId: payment.id,
      metadata,
    }, transaction);
  }

  async syncPaymentApproved(booking, payment, entity = null, transaction = null) {
    const remainingBalance = roundMoney(booking.remainingBalance);
    const daysLeft = daysUntil(booking.reservationExpiresAt || booking.expiresAt);

    if (remainingBalance > 0) {
      await this.ensurePaymentFollowUp(booking, entity, transaction);
    }

    if (remainingBalance <= 0) {
      await this.generateNocDocument(booking, entity, transaction);
    }

    if (booking.assigneeUserId) {
      const assignee = await User.findByPk(booking.assigneeUserId, { transaction });
      if (assignee) {
        await appNotificationService.notify({
          eventType: 'BOOKING_UPDATED',
          recipientUserId: assignee.id,
          recipientRole: assignee.role,
          title: 'Booking Payment Updated',
          message: `${booking.customerName} — booking ${booking.bookingNumber} updated. Paid ₹${Number(booking.totalPaid).toLocaleString('en-IN')}, balance ₹${remainingBalance.toLocaleString('en-IN')}.`,
          level: 'SUCCESS',
          priority: 'HIGH',
          entityType: 'BOOKING',
          entityId: booking.id,
          metadata: { bookingNumber: booking.bookingNumber, paymentId: payment.id },
        }, transaction);
      }
    }

    if (daysLeft != null && remainingBalance > 0) {
      await this.maybeSendReservationReminder(booking, entity, daysLeft, transaction);
    }
  }

  async syncPaymentRejected(booking, payment, entity = null, remarks = null, transaction = null) {
    try {
      await salesLifecycleService.syncPaymentRejected(booking, payment, entity, remarks, transaction);
    } catch {
      // Non-blocking lifecycle sync.
    }
  }

  async ensurePaymentFollowUp(booking, entity = null, transaction = null) {
    if (!booking.assigneeUserId || !booking.customerUserId) return null;

    const expiry = booking.reservationExpiresAt || booking.expiresAt;
    const daysLeft = daysUntil(expiry);
    const remaining = roundMoney(booking.remainingBalance);
    if (remaining <= 0) return null;

    const existing = await SalesFollowUp.findOne({
      where: {
        customerUserId: booking.customerUserId,
        propertyId: booking.entityType === 'PROPERTY' ? booking.entityId : null,
        stage: 'PAYMENT',
        status: ['PENDING', 'SCHEDULED', 'OVERDUE'],
      },
      transaction,
    });
    if (existing) {
      const followUpDate = expiry
        ? new Date(expiry).toISOString().slice(0, 10)
        : new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10);
      await existing.update({
        followUpDate,
        notes: `Collect remaining balance of ₹${remaining.toLocaleString('en-IN')} for booking ${booking.bookingNumber}.${daysLeft != null ? ` ${daysLeft} day(s) left on reservation.` : ''}`,
        assigneeUserId: booking.assigneeUserId,
      }, { transaction });
      return existing;
    }

    const journey = await salesLifecycleService.ensureJourneyFromBooking(booking, transaction);
    const followUpDate = expiry
      ? new Date(expiry).toISOString().slice(0, 10)
      : new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10);

    return SalesFollowUp.create({
      journeyId: journey?.id || null,
      customerUserId: booking.customerUserId,
      propertyId: booking.entityType === 'PROPERTY' ? booking.entityId : null,
      assigneeUserId: booking.assigneeUserId,
      stage: 'PAYMENT',
      followUpDate,
      notes: `Follow up for remaining payment of ₹${remaining.toLocaleString('en-IN')} on booking ${booking.bookingNumber}.${entity?.title ? ` Property: ${entity.title}.` : ''}`,
      status: 'PENDING',
      createdByUserId: booking.assigneeUserId,
    }, { transaction });
  }

  async generateNocDocument(booking, entity = null, transaction = null) {
    const nocHtml = paymentReceiptService.buildNocHtml(booking, entity);
    const journey = await salesLifecycleService.ensureJourneyFromBooking(booking, transaction);

    try {
      const { SaleLegalDocument } = require('../models');
      const existing = await SaleLegalDocument.findOne({
        where: { bookingId: booking.id, documentType: 'NOC' },
        transaction,
      });
      if (existing) return existing;

      const uploadsDir = path.join(__dirname, '..', 'uploads', 'noc');
      if (!fs.existsSync(uploadsDir)) fs.mkdirSync(uploadsDir, { recursive: true });
      const fileName = `NOC-${booking.bookingNumber}.html`;
      const filePath = path.join(uploadsDir, fileName);
      fs.writeFileSync(filePath, nocHtml, 'utf8');
      const fileUrl = `/uploads/noc/${fileName}`;

      const row = await SaleLegalDocument.create({
        journeyId: journey?.id || null,
        bookingId: booking.id,
        customerUserId: booking.customerUserId,
        documentType: 'NOC',
        title: `No Due Certificate — ${booking.bookingNumber}`,
        fileUrl,
        fileName,
        visibleToCustomer: true,
        uploadedByUserId: null,
      }, { transaction });

      if (booking.customerUserId) {
        await appNotificationService.notify({
          eventType: 'NOC_GENERATED',
          recipientUserId: booking.customerUserId,
          recipientRole: ROLES.CUSTOMER,
          title: 'No Due Certificate Generated',
          message: `Your booking ${booking.bookingNumber} is fully paid. No Due Certificate is available in your documents.`,
          level: 'SUCCESS',
          priority: 'HIGH',
          entityType: 'BOOKING',
          entityId: booking.id,
          metadata: { bookingNumber: booking.bookingNumber, documentId: row.id },
        }, transaction);
      }

      await appNotificationService.notifyAdmins({
        eventType: 'NOC_GENERATED',
        title: 'No Due Certificate Generated',
        message: `Booking ${booking.bookingNumber} fully paid — NOC generated.`,
        level: 'SUCCESS',
        priority: 'HIGH',
        entityType: 'BOOKING',
        entityId: booking.id,
        metadata: { bookingNumber: booking.bookingNumber },
      }, transaction);

      return row;
    } catch {
      return null;
    }
  }

  async maybeSendReservationReminder(booking, entity, daysLeft, transaction = null) {
    const reminderDays = [15, 10, 7, 3, 1, 0];
    if (!reminderDays.includes(daysLeft)) return;

    const label = daysLeft === 0 ? 'expires today' : `${daysLeft} day(s) remaining`;
    const remaining = roundMoney(booking.remainingBalance);
    const metadata = {
      bookingNumber: booking.bookingNumber,
      bookingId: booking.id,
      bookingUuid: booking.uuid,
      daysLeft,
    };

    const message = `Reservation for ${entity?.title || 'property'} (${booking.bookingNumber}) — ${label}. Outstanding balance: ₹${remaining.toLocaleString('en-IN')}.`;

    if (booking.customerUserId) {
      await appNotificationService.notify({
        eventType: daysLeft === 0 ? 'RESERVATION_EXPIRED' : 'RESERVATION_REMINDER',
        recipientUserId: booking.customerUserId,
        recipientRole: ROLES.CUSTOMER,
        title: daysLeft === 0 ? 'Reservation Expired' : 'Reservation Reminder',
        message,
        level: daysLeft <= 3 ? 'WARNING' : 'INFO',
        priority: priorityForDaysLeft(daysLeft),
        entityType: 'BOOKING',
        entityId: booking.id,
        metadata,
      }, transaction);
    }

    if (booking.assigneeUserId) {
      const assignee = await User.findByPk(booking.assigneeUserId, { transaction });
      if (assignee) {
        await appNotificationService.notify({
          eventType: daysLeft === 0 ? 'RESERVATION_EXPIRED' : 'RESERVATION_REMINDER',
          recipientUserId: assignee.id,
          recipientRole: assignee.role,
          title: daysLeft === 0 ? 'Customer Reservation Expired' : 'Reservation Follow-up Required',
          message,
          level: daysLeft <= 3 ? 'WARNING' : 'INFO',
          priority: priorityForDaysLeft(daysLeft),
          entityType: 'BOOKING',
          entityId: booking.id,
          metadata,
        }, transaction);
      }
    }

    await appNotificationService.notifyAdmins({
      eventType: daysLeft === 0 ? 'RESERVATION_EXPIRED' : 'RESERVATION_REMINDER',
      title: daysLeft === 0 ? 'Reservation Expired' : 'Reservation Reminder',
      message,
      level: daysLeft <= 3 ? 'WARNING' : 'INFO',
      priority: priorityForDaysLeft(daysLeft),
      entityType: 'BOOKING',
      entityId: booking.id,
      metadata,
    }, transaction);
  }
}

module.exports = new PaymentSyncService();
