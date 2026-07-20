'use strict';

const { Op } = require('sequelize');
const {
  LeadLifecycle,
  LeadLifecycleHistory,
  CustomerSalesJourney,
  SalesTimelineEvent,
  User,
  Property,
  Booking,
} = require('../models');
const appNotificationService = require('./appNotificationService');
const { ROLES } = require('../constants/hierarchy');
const {
  ALL_LIFECYCLE_STAGES,
  STAGE_INDEX,
  TIMELINE_DISPLAY_STEPS,
  STAGE_LABELS,
  STAGE_NOTIFICATIONS,
  END_LIFECYCLE_STAGES,
} = require('../constants/leadLifecycle');

class LeadLifecycleService {
  canTransition(customerId, propertyId) {
    return Boolean(customerId && propertyId);
  }

  async ensure({
    customerId,
    propertyId,
    assignedSalesUserId = null,
    propertyEnquiryId = null,
    siteVisitRequestId = null,
    bookingId = null,
    currentStage = 'NEW_ENQUIRY',
    transaction = null,
  }) {
    if (!this.canTransition(customerId, propertyId)) {
      throw new Error('LIFECYCLE_CONTEXT_REQUIRED');
    }

    const opts = transaction ? { transaction } : {};
    let lifecycle = await LeadLifecycle.findOne({
      where: { customerId, propertyId },
      ...opts,
    });

    if (!lifecycle) {
      lifecycle = await LeadLifecycle.create({
        customerId,
        propertyId,
        assignedSalesUserId,
        propertyEnquiryId,
        siteVisitRequestId,
        bookingId,
        currentStage,
        changedAt: new Date(),
        sourceModule: 'SYSTEM',
      }, opts);

      await LeadLifecycleHistory.create({
        leadLifecycleId: lifecycle.id,
        previousStage: null,
        newStage: currentStage,
        changedAt: new Date(),
        sourceModule: 'SYSTEM',
        remarks: 'Lead lifecycle created.',
      }, opts);
    } else {
      const updates = {};
      if (assignedSalesUserId && !lifecycle.assignedSalesUserId) updates.assignedSalesUserId = assignedSalesUserId;
      if (propertyEnquiryId && !lifecycle.propertyEnquiryId) updates.propertyEnquiryId = propertyEnquiryId;
      if (siteVisitRequestId && !lifecycle.siteVisitRequestId) updates.siteVisitRequestId = siteVisitRequestId;
      if (bookingId && !lifecycle.bookingId) updates.bookingId = bookingId;
      if (Object.keys(updates).length) {
        await lifecycle.update(updates, opts);
      }
    }

    await this.syncJourney(lifecycle, transaction);
    return lifecycle;
  }

  async syncJourney(lifecycle, transaction = null) {
    const opts = transaction ? { transaction } : {};
    const plain = lifecycle.get ? lifecycle.get({ plain: true }) : lifecycle;
    let journey = await CustomerSalesJourney.findOne({
      where: { leadLifecycleId: plain.id },
      ...opts,
    });

    if (!journey) {
      journey = await CustomerSalesJourney.findOne({
        where: {
          customerUserId: plain.customerId,
          propertyId: plain.propertyId,
        },
        ...opts,
      });
    }

    const journeyPayload = {
      leadLifecycleId: plain.id,
      customerUserId: plain.customerId,
      propertyId: plain.propertyId,
      assigneeUserId: plain.assignedSalesUserId,
      propertyEnquiryId: plain.propertyEnquiryId,
      siteVisitRequestId: plain.siteVisitRequestId,
      bookingId: plain.bookingId,
      currentStage: plain.currentStage,
    };

    if (journey) {
      await journey.update(journeyPayload, opts);
    } else {
      await CustomerSalesJourney.create(journeyPayload, opts);
    }
  }

  shouldAdvance(previousStage, newStage) {
    if (!previousStage || previousStage === newStage) return previousStage !== newStage;
    if (END_LIFECYCLE_STAGES.includes(newStage)) return true;
    const prevIndex = STAGE_INDEX[previousStage];
    const nextIndex = STAGE_INDEX[newStage];
    if (prevIndex == null || nextIndex == null) return true;
    return nextIndex >= prevIndex;
  }

  async transition({
    customerId,
    propertyId,
    newStage,
    actor = null,
    remarks = null,
    sourceModule = 'SYSTEM',
    metadata = {},
    assignedSalesUserId = null,
    propertyEnquiryId = null,
    siteVisitRequestId = null,
    bookingId = null,
    force = false,
    transaction = null,
  }) {
    if (!this.canTransition(customerId, propertyId)) return null;
    if (!ALL_LIFECYCLE_STAGES.includes(newStage)) {
      throw new Error('INVALID_LIFECYCLE_STAGE');
    }

    const lifecycle = await this.ensure({
      customerId,
      propertyId,
      assignedSalesUserId,
      propertyEnquiryId,
      siteVisitRequestId,
      bookingId,
      transaction,
    });

    const previousStage = lifecycle.currentStage;
    if (previousStage === newStage) return lifecycle;
    if (!force && !this.shouldAdvance(previousStage, newStage)) return lifecycle;

    const changedAt = new Date();
    const opts = transaction ? { transaction } : {};

    await LeadLifecycleHistory.create({
      leadLifecycleId: lifecycle.id,
      previousStage,
      newStage,
      changedBy: actor?.id || null,
      changedByRole: actor?.role || null,
      changedAt,
      remarks,
      sourceModule,
      metadata,
    }, opts);

    await lifecycle.update({
      currentStage: newStage,
      previousStage,
      remarks,
      changedBy: actor?.id || null,
      changedByRole: actor?.role || null,
      sourceModule,
      changedAt,
      metadata,
      assignedSalesUserId: assignedSalesUserId ?? lifecycle.assignedSalesUserId,
      propertyEnquiryId: propertyEnquiryId ?? lifecycle.propertyEnquiryId,
      siteVisitRequestId: siteVisitRequestId ?? lifecycle.siteVisitRequestId,
      bookingId: bookingId ?? lifecycle.bookingId,
    }, opts);

    await this.syncJourney(lifecycle, transaction);

    const journey = await CustomerSalesJourney.findOne({
      where: { leadLifecycleId: lifecycle.id },
      ...opts,
    });

    await SalesTimelineEvent.create({
      journeyId: journey?.id || null,
      leadLifecycleId: lifecycle.id,
      siteVisitRequestId: lifecycle.siteVisitRequestId,
      propertyEnquiryId: lifecycle.propertyEnquiryId,
      customerUserId: lifecycle.customerId,
      eventType: newStage,
      title: STAGE_LABELS[newStage] || newStage.replace(/_/g, ' '),
      description: remarks || STAGE_NOTIFICATIONS[newStage]?.customer || null,
      actorUserId: actor?.id || null,
      metadata: { ...metadata, previousStage, newStage, sourceModule },
    }, opts);

    await this.notifyStageChange(lifecycle, newStage, remarks);
    return lifecycle.reload(opts);
  }

  async notifyStageChange(lifecycle, newStage, remarks = null) {
    const plain = lifecycle.get ? lifecycle.get({ plain: true }) : lifecycle;
    const copy = STAGE_NOTIFICATIONS[newStage];
    if (!copy) return;

    const customerMessage = remarks || copy.customer;
    const target = await this.resolveStageNotificationTarget(plain, newStage);

    await appNotificationService.notifyAdmins({
      eventType: target.eventType,
      title: copy.title,
      message: copy.admin,
      level: END_LIFECYCLE_STAGES.includes(newStage) ? 'WARNING' : 'INFO',
      priority: 'MEDIUM',
      entityType: target.entityType,
      entityId: target.entityId,
      metadata: target.metadata,
    });

    if (plain.customerId) {
      await appNotificationService.notify({
        eventType: target.eventType,
        recipientUserId: plain.customerId,
        recipientRole: ROLES.CUSTOMER,
        title: copy.title,
        message: customerMessage,
        level: END_LIFECYCLE_STAGES.includes(newStage) ? 'WARNING' : 'INFO',
        priority: 'HIGH',
        entityType: target.entityType,
        entityId: target.entityId,
        metadata: target.metadata,
      });
    }

    if (plain.assignedSalesUserId) {
      const assignee = await User.findByPk(plain.assignedSalesUserId, { attributes: ['id', 'role'] });
      if (assignee) {
        await appNotificationService.notify({
          eventType: target.eventType,
          recipientUserId: assignee.id,
          recipientRole: assignee.role,
          title: copy.title,
          message: remarks || copy.sales,
          level: 'INFO',
          priority: 'MEDIUM',
          entityType: target.entityType,
          entityId: target.entityId,
          metadata: target.metadata,
        });
      }
    }
  }

  async resolveStageNotificationTarget(lifecycle, newStage) {
    const plain = lifecycle.get ? lifecycle.get({ plain: true }) : lifecycle;
    const baseMetadata = {
      leadLifecycleId: plain.id,
      propertyId: plain.propertyId,
      customerId: plain.customerId,
      bookingId: plain.bookingId,
      siteVisitRequestId: plain.siteVisitRequestId,
      currentStage: newStage,
    };

    if (plain.propertyId) {
      const property = await Property.findByPk(plain.propertyId, {
        attributes: ['id', 'uuid', 'propertyTitle'],
      });
      if (property?.uuid) baseMetadata.propertyUuid = property.uuid;
      if (property?.propertyTitle) baseMetadata.propertyTitle = property.propertyTitle;
    }

    if (['PROPERTY_SOLD', 'REGISTRATION_COMPLETED'].includes(newStage) && plain.bookingId) {
      const booking = await Booking.findByPk(plain.bookingId, {
        attributes: ['id', 'uuid', 'bookingNumber'],
      });
      return {
        eventType: newStage === 'PROPERTY_SOLD' ? 'SALE_COMPLETED' : newStage,
        entityType: 'BOOKING',
        entityId: plain.bookingId,
        metadata: {
          ...baseMetadata,
          bookingNumber: booking?.bookingNumber,
          bookingUuid: booking?.uuid,
          actionType: 'OPEN_BOOKING',
        },
      };
    }

    if (newStage === 'PROPERTY_REOPENED' && plain.propertyId) {
      return {
        eventType: newStage,
        entityType: 'PROPERTY',
        entityId: plain.propertyId,
        metadata: { ...baseMetadata, actionType: 'OPEN_PROPERTY' },
      };
    }

    if ([
      'BOOKING_CREATED',
      'BOOKING_CONFIRMED',
      'RESERVATION_ACTIVE',
      'PAYMENT_PENDING',
      'PAYMENT_COMPLETED',
      'PAYMENT_VERIFIED',
      'RECEIPT_GENERATED',
      'REGISTRATION_IN_PROGRESS',
      'REGISTRATION_COMPLETED',
      'BOOKING_CANCELLED',
      'RESERVATION_EXPIRED',
    ].includes(newStage) && plain.bookingId) {
      const booking = await Booking.findByPk(plain.bookingId, {
        attributes: ['id', 'uuid', 'bookingNumber'],
      });
      return {
        eventType: newStage,
        entityType: 'BOOKING',
        entityId: plain.bookingId,
        metadata: {
          ...baseMetadata,
          bookingNumber: booking?.bookingNumber,
          bookingUuid: booking?.uuid,
          actionType: 'OPEN_BOOKING',
        },
      };
    }

    if ([
      'SITE_VISIT_REQUESTED',
      'SITE_VISIT_SCHEDULED',
      'SITE_VISIT_CONFIRMED',
      'SITE_VISIT_COMPLETED',
    ].includes(newStage) && plain.siteVisitRequestId) {
      return {
        eventType: newStage,
        entityType: 'SITE_VISIT',
        entityId: plain.siteVisitRequestId,
        metadata: {
          ...baseMetadata,
          siteVisitId: plain.siteVisitRequestId,
          actionType: 'OPEN_SITE_VISIT',
        },
      };
    }

    return {
      eventType: 'LEAD_LIFECYCLE_UPDATED',
      entityType: 'LEAD',
      entityId: plain.id,
      metadata: { ...baseMetadata, leadId: plain.id, actionType: 'OPEN_LEAD' },
    };
  }

  async getByCustomerProperty(customerId, propertyId) {
    return LeadLifecycle.findOne({
      where: { customerId, propertyId },
      include: [
        { model: User, as: 'customer', attributes: ['id', 'name', 'mobile', 'email'] },
        { model: Property, as: 'property', attributes: ['id', 'uuid', 'propertyTitle', 'city', 'locality'] },
        { model: User, as: 'assignee', attributes: ['id', 'name', 'mobile', 'email', 'role'] },
      ],
    });
  }

  async getById(id) {
    return LeadLifecycle.findByPk(id, {
      include: [
        { model: User, as: 'customer', attributes: ['id', 'name', 'mobile', 'email'] },
        { model: Property, as: 'property', attributes: ['id', 'uuid', 'propertyTitle', 'city', 'locality'] },
        { model: User, as: 'assignee', attributes: ['id', 'name', 'mobile', 'email', 'role'] },
      ],
    });
  }

  formatLifecycle(lifecycle) {
    if (!lifecycle) return null;
    const plain = lifecycle.get ? lifecycle.get({ plain: true }) : lifecycle;
    return {
      id: plain.id,
      customerId: plain.customerId,
      propertyId: plain.propertyId,
      customer: plain.customer || null,
      property: plain.property ? {
        id: plain.property.id,
        uuid: plain.property.uuid,
        title: plain.property.propertyTitle,
        location: [plain.property.locality, plain.property.city].filter(Boolean).join(', '),
      } : null,
      assignee: plain.assignee || null,
      currentStage: plain.currentStage,
      currentStageLabel: STAGE_LABELS[plain.currentStage] || plain.currentStage,
      previousStage: plain.previousStage,
      remarks: plain.remarks,
      changedAt: plain.changedAt,
      changedByRole: plain.changedByRole,
      sourceModule: plain.sourceModule,
      propertyEnquiryId: plain.propertyEnquiryId,
      siteVisitRequestId: plain.siteVisitRequestId,
      bookingId: plain.bookingId,
    };
  }

  buildMasterTimeline(currentStage) {
    const currentIndex = STAGE_INDEX[currentStage] ?? -1;
    const isEndState = END_LIFECYCLE_STAGES.includes(currentStage);

    return TIMELINE_DISPLAY_STEPS.map((step) => {
      const stepMaxIndex = Math.max(...step.stages.map((stage) => STAGE_INDEX[stage] ?? -1));
      const stepMinIndex = Math.min(...step.stages.map((stage) => STAGE_INDEX[stage] ?? 999));
      let status = 'upcoming';
      if (isEndState) {
        status = stepMaxIndex <= currentIndex ? 'completed' : 'upcoming';
      } else if (currentIndex >= stepMaxIndex) {
        status = 'completed';
      } else if (currentIndex >= stepMinIndex && currentIndex <= stepMaxIndex) {
        status = 'current';
      }
      return {
        key: step.key,
        label: step.label,
        status,
        completed: status === 'completed',
        current: status === 'current',
        upcoming: status === 'upcoming',
      };
    });
  }

  async getTimelineView(customerId, propertyId) {
    const lifecycle = await this.getByCustomerProperty(customerId, propertyId);
    if (!lifecycle) return { lifecycle: null, steps: [], history: [] };

    const history = await LeadLifecycleHistory.findAll({
      where: { leadLifecycleId: lifecycle.id },
      include: [{ model: User, as: 'changedByUser', attributes: ['id', 'name', 'role'] }],
      order: [['changedAt', 'ASC']],
    });

    return {
      lifecycle: this.formatLifecycle(lifecycle),
      steps: this.buildMasterTimeline(lifecycle.currentStage),
      history: history.map((row) => {
        const plain = row.get({ plain: true });
        return {
          id: plain.id,
          previousStage: plain.previousStage,
          previousStageLabel: plain.previousStage ? (STAGE_LABELS[plain.previousStage] || plain.previousStage) : null,
          newStage: plain.newStage,
          newStageLabel: STAGE_LABELS[plain.newStage] || plain.newStage,
          changedBy: plain.changedByUser?.name || 'System',
          changedByRole: plain.changedByRole,
          changedAt: plain.changedAt,
          remarks: plain.remarks,
          sourceModule: plain.sourceModule,
        };
      }),
    };
  }

  async getReports() {
    const [
      salesAssigned,
      siteVisits,
      negotiations,
      bookings,
      reservations,
      payments,
      sold,
      lost,
      cancelled,
      expired,
      active,
    ] = await Promise.all([
      LeadLifecycle.count({ where: { currentStage: { [Op.notIn]: ['NEW_ENQUIRY'] } } }),
      LeadLifecycle.count({ where: { currentStage: { [Op.in]: ['SITE_VISIT_REQUESTED', 'SITE_VISIT_SCHEDULED', 'SITE_VISIT_CONFIRMED', 'SITE_VISIT_COMPLETED'] } } }),
      LeadLifecycle.count({ where: { currentStage: { [Op.in]: ['NEGOTIATION_STARTED', 'NEGOTIATION_IN_PROGRESS', 'PRICE_FINALIZED'] } } }),
      LeadLifecycle.count({ where: { currentStage: { [Op.in]: ['BOOKING_CREATED', 'BOOKING_CONFIRMED'] } } }),
      LeadLifecycle.count({ where: { currentStage: 'RESERVATION_ACTIVE' } }),
      LeadLifecycle.count({ where: { currentStage: { [Op.in]: ['PAYMENT_PENDING', 'PAYMENT_COMPLETED', 'PAYMENT_VERIFIED', 'RECEIPT_GENERATED'] } } }),
      LeadLifecycle.count({ where: { currentStage: 'PROPERTY_SOLD' } }),
      LeadLifecycle.count({ where: { currentStage: { [Op.in]: ['LOST', 'NOT_INTERESTED'] } } }),
      LeadLifecycle.count({ where: { currentStage: { [Op.in]: ['BOOKING_CANCELLED', 'CUSTOMER_CANCELLED'] } } }),
      LeadLifecycle.count({ where: { currentStage: { [Op.in]: ['RESERVATION_EXPIRED', 'PROPERTY_REOPENED'] } } }),
      LeadLifecycle.count(),
    ]);

    const totalEnquiryCount = await LeadLifecycle.count();
    const newEnquiryCount = await LeadLifecycle.count({ where: { currentStage: 'NEW_ENQUIRY' } });
    const conversionRate = totalEnquiryCount > 0
      ? Math.round((sold / totalEnquiryCount) * 1000) / 10
      : 0;

    return {
      totalEnquiries: totalEnquiryCount,
      siteVisits,
      negotiations,
      bookings,
      reservations,
      payments,
      soldProperties: sold,
      lostCustomers: lost,
      cancelledBookings: cancelled,
      reservationExpired: expired,
      conversionRate,
      activeLeads: active,
      salesAssigned,
      newEnquiries: newEnquiryCount,
    };
  }

  async resolveContextFromSiteVisit(record) {
    const plain = record.get ? record.get({ plain: true }) : record;
    return {
      customerId: plain.customerUserId,
      propertyId: plain.propertyId,
      assignedSalesUserId: plain.assigneeUserId,
      propertyEnquiryId: plain.propertyEnquiryId,
      siteVisitRequestId: plain.id,
    };
  }

  async resolveContextFromBooking(booking) {
    const plain = booking.get ? booking.get({ plain: true }) : booking;
    return {
      customerId: plain.customerUserId,
      propertyId: plain.entityType === 'PROPERTY' ? plain.entityId : null,
      assignedSalesUserId: plain.assigneeUserId,
      bookingId: plain.id,
    };
  }

  async resolveContextFromEnquiry(enquiry, property) {
    const plain = enquiry.get ? enquiry.get({ plain: true }) : enquiry;
    return {
      customerId: plain.customerUserId,
      propertyId: property?.id || plain.propertyId,
      assignedSalesUserId: plain.assigneeUserId,
      propertyEnquiryId: plain.id,
    };
  }
}

module.exports = new LeadLifecycleService();
