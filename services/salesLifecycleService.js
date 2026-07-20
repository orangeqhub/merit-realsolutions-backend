'use strict';

const { Op } = require('sequelize');
const {
  CustomerSalesJourney,
  SalesTimelineEvent,
  PropertyEnquiry,
  User,
  SiteVisitRequest,
  Booking,
  SalesFollowUp,
  SalesNegotiation,
} = require('../models');
const appNotificationService = require('./appNotificationService');
const leadLifecycleService = require('./leadLifecycleService');
const { ROLES } = require('../constants/hierarchy');
const { OUTCOME_TO_LIFECYCLE_STAGE } = require('../constants/leadLifecycle');
const { OUTCOME_TO_STAGE } = require('../constants/salesLifecycle');
const { SITE_VISIT_OUTCOMES } = require('../constants/siteVisitWorkflow');

const OUTCOME_LABELS = Object.fromEntries(
  SITE_VISIT_OUTCOMES.map((value) => [value, value.replace(/_/g, ' ')]),
);

class SalesLifecycleService {
  stageFromOutcome(outcome) {
    return OUTCOME_TO_LIFECYCLE_STAGE[outcome] || OUTCOME_TO_STAGE[outcome] || 'SITE_VISIT_COMPLETED';
  }

  async transitionLeadFromSiteVisit(record, newStage, actor, options = {}) {
    const ctx = await leadLifecycleService.resolveContextFromSiteVisit(record);
    if (!ctx.customerId || !ctx.propertyId) return null;
    return leadLifecycleService.transition({
      ...ctx,
      newStage,
      actor,
      sourceModule: options.sourceModule || 'SITE_VISIT_WORKFLOW',
      remarks: options.remarks || null,
      metadata: options.metadata || {},
      force: options.force || false,
      transaction: options.transaction || null,
    });
  }

  async transitionLeadFromBooking(booking, newStage, actor, options = {}) {
    const ctx = await leadLifecycleService.resolveContextFromBooking(booking);
    if (!ctx.customerId || !ctx.propertyId) return null;
    return leadLifecycleService.transition({
      ...ctx,
      newStage,
      actor,
      sourceModule: options.sourceModule || 'BOOKING',
      remarks: options.remarks || null,
      metadata: options.metadata || {},
      transaction: options.transaction || null,
    });
  }

  async ensureJourneyFromSiteVisit(record, transaction = null) {
    const plain = record.get ? record.get({ plain: true }) : record;
    const findOpts = transaction ? { transaction } : {};
    let journey = await CustomerSalesJourney.findOne({
      where: { siteVisitRequestId: plain.id },
      ...findOpts,
    });

    if (!journey) {
      journey = await CustomerSalesJourney.create({
        propertyEnquiryId: plain.propertyEnquiryId || null,
        siteVisitRequestId: plain.id,
        customerUserId: plain.customerUserId || null,
        propertyId: plain.propertyId || null,
        assigneeUserId: plain.assigneeUserId || null,
        currentStage: plain.currentLifecycleStage || 'SITE_VISIT_REQUESTED',
        visitOutcome: plain.visitOutcome || null,
      }, findOpts);
    }

    return journey;
  }

  async recordEvent({
    journeyId = null,
    siteVisitRequestId = null,
    propertyEnquiryId = null,
    customerUserId = null,
    eventType,
    title,
    description = null,
    actorUserId = null,
    metadata = {},
    visibleToCustomer = true,
    visibleToAdmin = true,
    visibleToSales = true,
  }, transaction = null) {
    return SalesTimelineEvent.create({
      journeyId,
      siteVisitRequestId,
      propertyEnquiryId,
      customerUserId,
      eventType,
      title,
      description,
      actorUserId,
      metadata,
      visibleToCustomer,
      visibleToAdmin,
      visibleToSales,
    }, transaction ? { transaction } : undefined);
  }

  buildVisibilityFilter(actor) {
    if (actor.role === ROLES.ADMIN) return { visibleToAdmin: true };
    if (actor.role === ROLES.CUSTOMER) return { visibleToCustomer: true };
    return { visibleToSales: true };
  }

  async getUnifiedTimeline(siteVisitRequestId, actor) {
    const siteVisitAccessService = require('./siteVisitAccessService');
    const siteVisitWorkflowService = require('./siteVisitWorkflowService');
    const record = await siteVisitWorkflowService.resolveRequest(siteVisitRequestId);
    if (!record) throw new Error('SITE_VISIT_NOT_FOUND');
    await siteVisitAccessService.assertCanView(actor, record);

    const visibility = this.buildVisibilityFilter(actor);
    const events = await SalesTimelineEvent.findAll({
      where: { siteVisitRequestId: record.id, ...visibility },
      include: [{ model: User, as: 'actor', attributes: ['id', 'name', 'role'] }],
      order: [['createdAt', 'ASC']],
    });

    return events.map((event) => {
      const plain = event.get({ plain: true });
      return {
        id: plain.id,
        key: plain.eventType,
        label: plain.title,
        description: plain.description,
        at: plain.createdAt,
        completed: true,
        actor: plain.actor?.name || 'System',
        metadata: plain.metadata || {},
      };
    });
  }

  async syncVisitOutcome(record, actor, payload) {
    const journey = await this.ensureJourneyFromSiteVisit(record);
    const nextStage = this.stageFromOutcome(payload.visitOutcome);
    const outcomeLabel = OUTCOME_LABELS[payload.visitOutcome] || payload.visitOutcome;

    await journey.update({
      visitOutcome: payload.visitOutcome,
      currentStage: nextStage,
      assigneeUserId: record.assigneeUserId || journey.assigneeUserId,
    });

    await record.update({
      visitOutcome: payload.visitOutcome,
      outcomeRemarks: payload.outcomeRemarks ?? record.outcomeRemarks,
      nextFollowUpDate: payload.nextFollowUpDate ?? record.nextFollowUpDate,
      nextMeetingDate: payload.nextMeetingDate ?? record.nextMeetingDate,
      currentLifecycleStage: nextStage,
      customerVisibleRemarks: payload.customerVisibleRemarks ?? payload.outcomeRemarks ?? record.customerVisibleRemarks,
      outcomeUpdatedAt: new Date(),
      outcomeUpdatedByUserId: actor.id,
    });

    if (record.propertyEnquiryId) {
      const enquiryStatus = payload.visitOutcome === 'BOOKED'
        ? 'CONVERTED'
        : (payload.visitOutcome === 'NOT_INTERESTED' || payload.visitOutcome === 'LOST' ? 'CLOSED' : 'ASSIGNED');
      await PropertyEnquiry.update(
        { status: enquiryStatus },
        { where: { id: record.propertyEnquiryId } },
      );
    }

    const customerMessage = payload.customerVisibleRemarks
      || payload.outcomeRemarks
      || `Visit outcome updated to ${outcomeLabel}.`;

    await this.transitionLeadFromSiteVisit(record, nextStage, actor, {
      sourceModule: 'SITE_VISIT_OUTCOME',
      remarks: customerMessage,
      metadata: { visitOutcome: payload.visitOutcome },
      force: true,
    });

    if (payload.visitOutcome === 'NEGOTIATION') {
      await this.transitionLeadFromSiteVisit(record, 'NEGOTIATION_STARTED', actor, {
        sourceModule: 'SITE_VISIT_OUTCOME',
        remarks: customerMessage,
        force: true,
      });
    }

    await this.recordEvent({
      journeyId: journey.id,
      siteVisitRequestId: record.id,
      propertyEnquiryId: record.propertyEnquiryId,
      customerUserId: record.customerUserId,
      eventType: 'VISIT_OUTCOME_UPDATED',
      title: `Visit Outcome: ${outcomeLabel}`,
      description: customerMessage,
      actorUserId: actor.id,
      metadata: {
        visitOutcome: payload.visitOutcome,
        nextFollowUpDate: payload.nextFollowUpDate || null,
        currentStage: nextStage,
        internalRemarks: payload.outcomeRemarks || null,
      },
      visibleToCustomer: true,
      visibleToAdmin: true,
      visibleToSales: true,
    });

    if (payload.visitOutcome === 'NEGOTIATION') {
      await this.recordEvent({
        journeyId: journey.id,
        siteVisitRequestId: record.id,
        propertyEnquiryId: record.propertyEnquiryId,
        customerUserId: record.customerUserId,
        eventType: 'NEGOTIATION_STARTED',
        title: 'Negotiation Started',
        description: customerMessage,
        actorUserId: actor.id,
        metadata: { visitOutcome: payload.visitOutcome },
      });
    }

    await this.notifyVisitOutcomeUpdated(record, actor, payload, outcomeLabel, customerMessage);
    return journey;
  }

  async notifyVisitOutcomeUpdated(record, actor, payload, outcomeLabel, customerMessage) {
    const baseMetadata = {
      actionType: 'OPEN_SITE_VISIT',
      siteVisitRequestId: record.id,
      siteVisitId: record.id,
      meetingId: record.partnerMeetingId,
      visitOutcome: payload.visitOutcome,
      currentStage: this.stageFromOutcome(payload.visitOutcome),
    };

    await appNotificationService.notifyAdmins({
      eventType: 'VISIT_OUTCOME_UPDATED',
      title: 'Visit Outcome Updated',
      message: `${record.customerName}: ${outcomeLabel}${payload.outcomeRemarks ? ` — ${payload.outcomeRemarks}` : ''}`,
      level: 'INFO',
      priority: 'HIGH',
      entityType: 'SITE_VISIT',
      entityId: record.partnerMeetingId,
      metadata: baseMetadata,
    });

    if (record.customerUserId) {
      await appNotificationService.notify({
        eventType: 'VISIT_OUTCOME_UPDATED',
        recipientUserId: record.customerUserId,
        recipientRole: ROLES.CUSTOMER,
        title: 'Site Visit Update',
        message: customerMessage,
        level: 'INFO',
        priority: 'HIGH',
        entityType: 'SITE_VISIT',
        entityId: record.partnerMeetingId,
        metadata: baseMetadata,
      });
    }

    if (record.assigneeUserId && Number(record.assigneeUserId) !== Number(actor.id)) {
      await appNotificationService.notify({
        eventType: 'VISIT_OUTCOME_UPDATED',
        recipientUserId: record.assigneeUserId,
        recipientRole: actor.role,
        title: 'Visit Outcome Recorded',
        message: `${record.customerName}: ${outcomeLabel}`,
        level: 'INFO',
        priority: 'MEDIUM',
        entityType: 'SITE_VISIT',
        entityId: record.partnerMeetingId,
        metadata: baseMetadata,
      });
    }

    if (payload.visitOutcome === 'NEED_FOLLOWUP' && payload.nextFollowUpDate) {
      await this.recordEvent({
        siteVisitRequestId: record.id,
        propertyEnquiryId: record.propertyEnquiryId,
        customerUserId: record.customerUserId,
        eventType: 'FOLLOWUP_SCHEDULED',
        title: 'Follow-up Scheduled',
        description: `Next follow-up on ${payload.nextFollowUpDate}.`,
        actorUserId: actor.id,
        metadata: { nextFollowUpDate: payload.nextFollowUpDate },
      });
    }
  }

  formatLifecycleSummary(record, journey = null, actor = null) {
    const plain = record.get ? record.get({ plain: true }) : record;
    return {
      currentStage: plain.currentLifecycleStage || journey?.currentStage || 'SITE_VISIT_REQUESTED',
      visitOutcome: plain.visitOutcome || journey?.visitOutcome || null,
      visitOutcomeLabel: plain.visitOutcome ? (OUTCOME_LABELS[plain.visitOutcome] || plain.visitOutcome) : null,
      customerVisibleRemarks: plain.customerVisibleRemarks || null,
      outcomeRemarks: plain.outcomeRemarks || null,
      nextFollowUpDate: plain.nextFollowUpDate || null,
      outcomeUpdatedAt: plain.outcomeUpdatedAt || null,
      outcomeUpdatedBy: plain.outcomeUpdatedBy || null,
      assignee: plain.assignee || null,
    };
  }

  async ensureJourneyFromBooking(booking, transaction = null) {
    const plain = booking.get ? booking.get({ plain: true }) : booking;
    const findOpts = transaction ? { transaction } : {};
    let journey = await CustomerSalesJourney.findOne({
      where: {
        customerUserId: plain.customerUserId,
        propertyId: plain.entityType === 'PROPERTY' ? plain.entityId : null,
      },
      order: [['updatedAt', 'DESC']],
      ...findOpts,
    });

    if (!journey) {
      journey = await CustomerSalesJourney.create({
        customerUserId: plain.customerUserId,
        propertyId: plain.entityType === 'PROPERTY' ? plain.entityId : null,
        assigneeUserId: plain.assigneeUserId || null,
        bookingId: plain.id,
        currentStage: 'BOOKING',
      }, findOpts);
    } else if (!journey.bookingId) {
      await journey.update({ bookingId: plain.id }, findOpts);
    }

    return journey;
  }

  async syncBookingCreated(booking, entity = null) {
    return this.syncReservationCreated(booking, entity);
  }

  async syncReservationCreated(booking, entity = null, transaction = null) {
    const txOpts = transaction ? { transaction } : undefined;
    const journey = await this.ensureJourneyFromBooking(booking, transaction);
    await journey.update({ currentStage: 'RESERVATION_ACTIVE' }, txOpts);

    await this.transitionLeadFromBooking(booking, 'BOOKING_CREATED', null, {
      sourceModule: 'BOOKING',
      remarks: `Booking ${booking.bookingNumber} created${entity?.title ? ` for ${entity.title}` : ''}.`,
      metadata: { bookingId: booking.id, bookingNumber: booking.bookingNumber },
      transaction,
    });

    await this.transitionLeadFromBooking(booking, 'RESERVATION_ACTIVE', null, {
      sourceModule: 'BOOKING',
      remarks: `Property reserved until ${booking.reservationExpiresAt || booking.expiresAt
        ? new Date(booking.reservationExpiresAt || booking.expiresAt).toLocaleDateString('en-IN')
        : 'expiry'}.`,
      metadata: {
        bookingId: booking.id,
        bookingNumber: booking.bookingNumber,
        reservationExpiresAt: booking.reservationExpiresAt || booking.expiresAt,
      },
      transaction,
    });

    await this.recordEvent({
      journeyId: journey.id,
      customerUserId: booking.customerUserId,
      eventType: 'BOOKING_CREATED',
      title: 'Booking Created',
      description: `Booking ${booking.bookingNumber} created${entity?.title ? ` for ${entity.title}` : ''}.`,
      metadata: {
        bookingId: booking.id,
        bookingNumber: booking.bookingNumber,
        status: booking.status,
      },
    }, transaction);

    await this.recordEvent({
      journeyId: journey.id,
      customerUserId: booking.customerUserId,
      eventType: 'RESERVATION_ACTIVE',
      title: 'Reservation Active',
      description: `Property reserved for booking ${booking.bookingNumber}.`,
      metadata: {
        bookingId: booking.id,
        bookingNumber: booking.bookingNumber,
        reservationExpiresAt: booking.reservationExpiresAt || booking.expiresAt,
      },
    }, transaction);

    if (!transaction) {
      await appNotificationService.notifyAdmins({
        eventType: 'BOOKING_CREATED',
        title: 'Booking Created',
        message: `Booking ${booking.bookingNumber} initiated with active reservation.`,
        level: 'INFO',
        priority: 'HIGH',
        entityType: 'BOOKING',
        entityId: booking.id,
      });
    }
  }

  async syncBookingCreatedLegacy(booking, entity = null) {
    const journey = await this.ensureJourneyFromBooking(booking);
    await journey.update({ currentStage: 'BOOKING_CREATED' });

    await this.transitionLeadFromBooking(booking, 'BOOKING_CREATED', null, {
      sourceModule: 'BOOKING',
      remarks: `Booking ${booking.bookingNumber} created${entity?.title ? ` for ${entity.title}` : ''}.`,
      metadata: { bookingId: booking.id, bookingNumber: booking.bookingNumber },
    });

    await this.transitionLeadFromBooking(booking, 'PAYMENT_PENDING', null, {
      sourceModule: 'BOOKING',
      remarks: 'Awaiting payment.',
      metadata: { bookingId: booking.id, status: booking.status },
    });

    await this.recordEvent({
      journeyId: journey.id,
      customerUserId: booking.customerUserId,
      eventType: 'BOOKING_CREATED',
      title: 'Booking Created',
      description: `Booking ${booking.bookingNumber} created${entity?.title ? ` for ${entity.title}` : ''}.`,
      metadata: {
        bookingId: booking.id,
        bookingNumber: booking.bookingNumber,
        status: booking.status,
      },
    });

    await appNotificationService.notifyAdmins({
      eventType: 'BOOKING_CREATED',
      title: 'Booking Created',
      message: `Booking ${booking.bookingNumber} initiated.`,
      level: 'INFO',
      priority: 'HIGH',
      entityType: 'BOOKING',
      entityId: booking.id,
    });
  }

  async syncPaymentPending(booking, payment, entity = null, transaction = null) {
    const journey = await this.ensureJourneyFromBooking(booking, transaction);
    const txOpts = transaction ? { transaction } : {};
    await journey.update({ currentStage: 'PAYMENT_PENDING' }, txOpts);

    await this.transitionLeadFromBooking(booking, 'PAYMENT_PENDING', null, {
      sourceModule: 'PAYMENT',
      remarks: `Payment ${payment.paymentNumber} submitted for approval.`,
      metadata: { bookingId: booking.id, paymentId: payment.id, paymentNumber: payment.paymentNumber },
      transaction,
    });

    await this.recordEvent({
      journeyId: journey.id,
      customerUserId: booking.customerUserId,
      eventType: 'PAYMENT_PENDING',
      title: 'Payment Pending Approval',
      description: `Payment of ₹${Number(payment.amount).toLocaleString('en-IN')} submitted for booking ${booking.bookingNumber}.`,
      metadata: { bookingId: booking.id, paymentNumber: payment.paymentNumber },
    }, transaction);
  }

  async syncPaymentRejected(booking, payment, entity = null, remarks = null, transaction = null) {
    const journey = await this.ensureJourneyFromBooking(booking, transaction);

    await this.transitionLeadFromBooking(booking, 'PAYMENT_FAILED', null, {
      sourceModule: 'PAYMENT',
      remarks: remarks || `Payment ${payment.paymentNumber} rejected.`,
      metadata: { bookingId: booking.id, paymentId: payment.id },
      transaction,
    });

    await this.recordEvent({
      journeyId: journey.id,
      customerUserId: booking.customerUserId,
      eventType: 'PAYMENT_FAILED',
      title: 'Payment Rejected',
      description: remarks || `Payment ${payment.paymentNumber} was rejected.`,
      metadata: { bookingId: booking.id, paymentNumber: payment.paymentNumber },
    }, transaction);
  }

  async syncPaymentCompleted(booking, payment, entity = null) {
    const journey = await this.ensureJourneyFromBooking(booking);
    await journey.update({ currentStage: 'RESERVATION_ACTIVE' });

    const amount = payment?.amount != null ? Number(payment.amount) : Number(booking.totalAmount);
    const description = `Payment of ₹${amount.toLocaleString('en-IN')} received for booking ${booking.bookingNumber}.`;

    await this.transitionLeadFromBooking(booking, 'PAYMENT_COMPLETED', null, {
      sourceModule: 'PAYMENT',
      remarks: description,
      metadata: { bookingId: booking.id, transactionId: payment?.transactionId },
    });

    await this.transitionLeadFromBooking(booking, 'PAYMENT_VERIFIED', null, {
      sourceModule: 'PAYMENT',
      remarks: 'Payment verified.',
    });

    await this.transitionLeadFromBooking(booking, 'RESERVATION_ACTIVE', null, {
      sourceModule: 'BOOKING',
      remarks: `Property reserved until ${booking.expiresAt ? new Date(booking.expiresAt).toLocaleDateString('en-IN') : 'expiry'}.`,
    });

    await this.transitionLeadFromBooking(booking, 'RECEIPT_GENERATED', null, {
      sourceModule: 'PAYMENT',
      remarks: `Receipt for booking ${booking.bookingNumber}.`,
    });

    await this.recordEvent({
      journeyId: journey.id,
      customerUserId: booking.customerUserId,
      eventType: 'PAYMENT_COMPLETED',
      title: 'Payment Completed',
      description,
      metadata: {
        bookingId: booking.id,
        bookingNumber: booking.bookingNumber,
        transactionId: payment?.transactionId || null,
        amount,
      },
    });

    await this.recordEvent({
      journeyId: journey.id,
      customerUserId: booking.customerUserId,
      eventType: 'RESERVATION_ACTIVE',
      title: 'Reservation Active',
      description: `Property reserved until ${booking.expiresAt ? new Date(booking.expiresAt).toLocaleDateString('en-IN') : 'expiry'}.`,
      metadata: { bookingId: booking.id, expiresAt: booking.expiresAt },
    });

    await this.recordEvent({
      journeyId: journey.id,
      customerUserId: booking.customerUserId,
      eventType: 'RECEIPT_GENERATED',
      title: 'Receipt Generated',
      description: `Receipt for payment on booking ${booking.bookingNumber}.`,
      metadata: { bookingId: booking.id, paymentReference: payment?.paymentReference },
    });

    if (booking.customerUserId) {
      await appNotificationService.notify({
        eventType: 'PAYMENT_RECEIVED',
        recipientUserId: booking.customerUserId,
        recipientRole: ROLES.CUSTOMER,
        title: 'Payment Received',
        message: description,
        level: 'SUCCESS',
        priority: 'HIGH',
        entityType: 'BOOKING',
        entityId: booking.id,
      });
    }

    await appNotificationService.notifyAdmins({
      eventType: 'PAYMENT_VERIFIED',
      title: 'Payment Verified',
      message: description,
      level: 'SUCCESS',
      priority: 'HIGH',
      entityType: 'BOOKING',
      entityId: booking.id,
    });
  }

  async syncBookingCompleted(booking, actor = null, options = {}) {
    const journey = await this.ensureJourneyFromBooking(booking);
    await journey.update({ currentStage: 'PROPERTY_SOLD' });

    await this.transitionLeadFromBooking(booking, 'REGISTRATION_COMPLETED', actor, {
      sourceModule: 'REGISTRATION',
      remarks: options.remarks || 'Registration completed.',
      force: true,
    });

    await this.transitionLeadFromBooking(booking, 'PROPERTY_SOLD', actor, {
      sourceModule: 'REGISTRATION',
      remarks: 'Sale completed.',
      force: true,
    });

    await this.recordEvent({
      journeyId: journey.id,
      customerUserId: booking.customerUserId,
      eventType: 'REGISTRATION_COMPLETED',
      title: 'Registration Completed',
      description: `Registration completed for booking ${booking.bookingNumber}.`,
      metadata: { bookingId: booking.id, bookingNumber: booking.bookingNumber },
    });

    await this.recordEvent({
      journeyId: journey.id,
      customerUserId: booking.customerUserId,
      eventType: 'SALE_CLOSED',
      title: 'Sale Closed',
      description: `Property sold for booking ${booking.bookingNumber}.`,
      metadata: { bookingId: booking.id, propertyId: booking.entityId },
    });
  }

  async syncReservationExpired(booking, entity = null) {
    const journey = await CustomerSalesJourney.findOne({
      where: { bookingId: booking.id },
    });

    await this.transitionLeadFromBooking(booking, 'RESERVATION_EXPIRED', null, {
      sourceModule: 'BOOKING',
      remarks: `Booking ${booking.bookingNumber} expired.`,
      force: true,
    });

    await this.transitionLeadFromBooking(booking, 'PROPERTY_REOPENED', null, {
      sourceModule: 'BOOKING',
      remarks: entity?.title ? `${entity.title} is available again.` : 'Property is available again.',
      force: true,
    });

    await this.recordEvent({
      journeyId: journey?.id,
      customerUserId: booking.customerUserId,
      eventType: 'RESERVATION_EXPIRED',
      title: 'Reservation Expired',
      description: `Booking ${booking.bookingNumber} expired. Property is available again.`,
      metadata: { bookingId: booking.id, bookingNumber: booking.bookingNumber },
    });

    await this.recordEvent({
      journeyId: journey?.id,
      customerUserId: booking.customerUserId,
      eventType: 'PROPERTY_REOPENED',
      title: 'Property Reopened',
      description: entity?.title ? `${entity.title} is available again.` : 'Property is available again.',
      metadata: { propertyId: booking.entityId },
    });

    if (journey) {
      await journey.update({ currentStage: 'CANCELLED' });
    }

    const assignee = booking.assigneeUserId
      ? await User.findByPk(booking.assigneeUserId, { attributes: ['id', 'role'] })
      : null;

    const notifications = [];
    if (booking.customerUserId) {
      notifications.push(appNotificationService.notify({
        eventType: 'RESERVATION_EXPIRED',
        recipientUserId: booking.customerUserId,
        recipientRole: ROLES.CUSTOMER,
        title: 'Reservation Expired',
        message: `Your reservation for booking ${booking.bookingNumber} has expired.`,
        level: 'WARNING',
        priority: 'HIGH',
        entityType: 'BOOKING',
        entityId: booking.id,
      }));
    }
    if (assignee) {
      notifications.push(appNotificationService.notify({
        eventType: 'RESERVATION_EXPIRED',
        recipientUserId: assignee.id,
        recipientRole: assignee.role,
        title: 'Reservation Expired',
        message: `Booking ${booking.bookingNumber} expired.`,
        level: 'WARNING',
        priority: 'HIGH',
        entityType: 'BOOKING',
        entityId: booking.id,
      }));
    }
    notifications.push(appNotificationService.notifyAdmins({
      eventType: 'PROPERTY_REOPENED',
      title: 'Property Reopened',
      message: entity?.title ? `${entity.title} is available again after reservation expiry.` : 'Property reopened after reservation expiry.',
      level: 'INFO',
      priority: 'MEDIUM',
      entityType: 'PROPERTY',
      entityId: booking.entityId,
    }));
    await Promise.all(notifications);
  }

  async getLifecycleReports() {
    const leadReports = await leadLifecycleService.getReports();
    const followUpOverdue = await SalesFollowUp.count({
      where: {
        status: { [Op.notIn]: ['COMPLETED', 'CANCELLED'] },
        followUpDate: { [Op.lt]: new Date().toISOString().slice(0, 10) },
      },
    });

    return {
      ...leadReports,
      enquiries: leadReports.totalEnquiries,
      completedSales: leadReports.soldProperties,
      expiredReservations: leadReports.reservationExpired,
      reopenedProperties: leadReports.reservationExpired,
      overdueFollowUps: followUpOverdue,
      activeJourneys: leadReports.activeLeads,
    };
  }

  async getLeadTimeline(customerId, propertyId) {
    return leadLifecycleService.getTimelineView(customerId, propertyId);
  }
}

module.exports = new SalesLifecycleService();
