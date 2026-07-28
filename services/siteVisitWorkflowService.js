'use strict';

const { Op } = require('sequelize');
const {
  SiteVisitRequest,
  SiteVisitVehicleRequest,
  SiteVisitAssignment,
  SiteVisitStatusHistory,
  SiteVisitNote,
  PartnerMeeting,
  PropertyEnquiry,
  Property,
  User,
  sequelize,
} = require('../models');
const appNotificationService = require('./appNotificationService');
const salesLifecycleService = require('./salesLifecycleService');
const leadLifecycleService = require('./leadLifecycleService');
const siteVisitAccessService = require('./siteVisitAccessService');
const { SITE_VISIT_STATUS_TO_STAGE } = require('../constants/leadLifecycle');
const { ROLES, SALES_ROLES } = require('../constants/hierarchy');
const { buildWhatsAppUrl, buildSiteVisitWhatsAppMessage } = require('../utils/whatsappMessage');

const USER_ATTRS = ['id', 'name', 'mobile', 'email', 'employeeCode', 'role', 'address', 'houseNumber', 'street', 'locality', 'city', 'state'];

const LEGACY_STATUS_MAP = {
  CONFIRMED: 'VISIT_CONFIRMED',
  VEHICLE_APPROVED: 'VEHICLE_ASSIGNED',
};

class SiteVisitWorkflowService {
  normalizeStatus(status) {
    return LEGACY_STATUS_MAP[status] || status;
  }

  statusAtLeast(current, targets = []) {
    const normalized = this.normalizeStatus(current);
    return targets.includes(normalized);
  }
  async recordStatus(request, toStatus, actor, notes = null, transaction = null) {
    await SiteVisitStatusHistory.create({
      siteVisitRequestId: request.id,
      fromStatus: request.workflowStatus,
      toStatus,
      changedByUserId: actor?.id || null,
      notes,
    }, { transaction });
    await request.update({ workflowStatus: toStatus }, { transaction });

    const lifecycleStage = SITE_VISIT_STATUS_TO_STAGE[this.normalizeStatus(toStatus)];
    if (lifecycleStage && request.customerUserId && request.propertyId) {
      try {
        await leadLifecycleService.transition({
          customerId: request.customerUserId,
          propertyId: request.propertyId,
          newStage: lifecycleStage,
          actor,
          remarks: notes,
          sourceModule: 'SITE_VISIT_WORKFLOW',
          assignedSalesUserId: request.assigneeUserId,
          propertyEnquiryId: request.propertyEnquiryId,
          siteVisitRequestId: request.id,
          transaction,
        });
      } catch {
        // Non-blocking lifecycle sync.
      }
    }
  }

  async addNote(requestId, actor, content, noteType = 'GENERAL') {
    return SiteVisitNote.create({
      siteVisitRequestId: requestId,
      authorUserId: actor?.id || null,
      content,
      noteType,
    });
  }

  detailIncludes() {
    return [
      { model: PartnerMeeting, as: 'meeting' },
      { model: PropertyEnquiry, as: 'enquiry' },
      {
        model: Property,
        as: 'property',
        attributes: ['id', 'uuid', 'propertyTitle', 'propertyType', 'city', 'locality', 'state', 'thumbnail', 'bannerImage', 'address', 'price'],
      },
      { model: User, as: 'customer', attributes: USER_ATTRS },
      { model: User, as: 'assignee', attributes: USER_ATTRS },
      { model: SiteVisitVehicleRequest, as: 'vehicleRequests', order: [['createdAt', 'DESC']] },
      { model: SiteVisitAssignment, as: 'assignments', order: [['createdAt', 'DESC']] },
      { model: SiteVisitStatusHistory, as: 'statusHistory', include: [{ model: User, as: 'changedBy', attributes: USER_ATTRS }] },
      { model: SiteVisitNote, as: 'notes', include: [{ model: User, as: 'author', attributes: USER_ATTRS }] },
      { model: User, as: 'outcomeUpdatedBy', attributes: USER_ATTRS },
    ];
  }

  formatDetail(record, actor = null) {
    const plain = record.get ? record.get({ plain: true }) : record;
    const property = plain.property || {};
    const enquiry = plain.enquiry || {};
    const customerUser = plain.customer || {};
    const assignee = plain.assignee || {};
    const latestVehicle = (plain.vehicleRequests || [])[0] || null;
    const latestAssignment = (plain.assignments || [])[0] || null;
    const workflowStatus = this.normalizeStatus(plain.workflowStatus);
    const customerAddress = [
      customerUser.address,
      [customerUser.houseNumber, customerUser.street, customerUser.locality].filter(Boolean).join(', '),
      [customerUser.city, customerUser.state].filter(Boolean).join(', '),
      enquiry.city,
    ].filter(Boolean).join(' · ') || null;
    const whatsappMessage = buildSiteVisitWhatsAppMessage({
      customerName: plain.customerName,
      salesName: assignee.name,
      propertyTitle: property.propertyTitle,
      visitDate: plain.preferredDate,
    });

    const isCustomer = actor?.role === ROLES.CUSTOMER;
    const outcomeLabel = plain.visitOutcome
      ? String(plain.visitOutcome).replace(/_/g, ' ')
      : null;

    return {
      id: plain.id,
      siteVisitId: plain.id,
      uuid: plain.uuid,
      partnerMeetingId: plain.partnerMeetingId,
      referenceNumber: `SV-${String(plain.id).padStart(6, '0')}`,
      workflowStatus,
      displayStatus: workflowStatus.replace(/_/g, ' '),
      visitOutcome: plain.visitOutcome,
      visitOutcomeLabel: outcomeLabel,
      outcomeRemarks: isCustomer ? null : plain.outcomeRemarks,
      customerVisibleRemarks: plain.customerVisibleRemarks || (isCustomer ? plain.outcomeRemarks : null),
      currentLifecycleStage: plain.currentLifecycleStage || salesLifecycleService.stageFromOutcome(plain.visitOutcome) || 'SITE_VISIT_REQUESTED',
      currentLifecycleStageLabel: (plain.currentLifecycleStage || 'SITE_VISIT_REQUESTED').replace(/_/g, ' '),
      outcomeUpdatedAt: plain.outcomeUpdatedAt,
      outcomeUpdatedBy: plain.outcomeUpdatedBy || null,
      nextFollowUpDate: plain.nextFollowUpDate,
      nextMeetingDate: plain.nextMeetingDate,
      customer: {
        id: plain.customerUserId,
        name: plain.customerName,
        mobile: plain.customerMobile,
        email: plain.customerEmail,
        address: customerAddress,
      },
      property: {
        id: property.id,
        uuid: property.uuid,
        title: property.propertyTitle,
        type: property.propertyType,
        location: [property.locality, property.city, property.state].filter(Boolean).join(', '),
        price: property.price,
        thumbnail: property.thumbnail || property.bannerImage,
        address: property.address,
      },
      preferredDate: plain.preferredDate,
      preferredTime: plain.preferredTime,
      requestDate: plain.createdAt,
      purpose: enquiry.purpose || null,
      customerNotes: plain.customerNotes,
      assignee,
      meeting: plain.meeting,
      vehicleRequest: latestVehicle,
      assignment: latestAssignment,
      statusHistory: (plain.statusHistory || []).map((entry) => ({
        ...entry,
        fromStatus: entry.fromStatus ? this.normalizeStatus(entry.fromStatus) : entry.fromStatus,
        toStatus: this.normalizeStatus(entry.toStatus),
      })),
      notes: plain.notes || [],
      timeline: this.buildTimeline({ ...plain, workflowStatus }),
      actions: {
        whatsappUrl: buildWhatsAppUrl(plain.customerMobile, whatsappMessage),
        callUrl: plain.customerMobile ? `tel:${plain.customerMobile}` : null,
        propertyUrl: property.uuid ? `/properties/${property.uuid}` : null,
        customerProfileUrl: plain.customerUserId ? `/sales/customers/${plain.customerUserId}` : null,
      },
      createdAt: plain.createdAt,
      updatedAt: plain.updatedAt,
    };
  }

  buildTimeline(record) {
    const status = this.normalizeStatus(record.workflowStatus);
    const steps = [
      { key: 'enquiry', label: 'Enquiry', completed: true },
      { key: 'sales_contact', label: 'Sales Contact', completed: this.statusAtLeast(status, ['SALES_CONTACTED', 'CUSTOMER_CONFIRMED', 'VEHICLE_REQUESTED', 'VEHICLE_ASSIGNED', 'VISIT_CONFIRMED', 'IN_PROGRESS', 'COMPLETED', 'OUTCOME_UPDATED']) },
      { key: 'vehicle_assigned', label: 'Vehicle Assigned', completed: this.statusAtLeast(status, ['VEHICLE_ASSIGNED', 'VISIT_CONFIRMED', 'IN_PROGRESS', 'COMPLETED', 'OUTCOME_UPDATED']) },
      { key: 'visit_confirmed', label: 'Visit Confirmed', completed: this.statusAtLeast(status, ['VISIT_CONFIRMED', 'IN_PROGRESS', 'COMPLETED', 'OUTCOME_UPDATED']) },
      { key: 'visit_completed', label: 'Visit Completed', completed: this.statusAtLeast(status, ['COMPLETED', 'OUTCOME_UPDATED']) },
      { key: 'negotiation', label: 'Negotiation', completed: record.visitOutcome === 'NEGOTIATION' || record.visitOutcome === 'BOOKED' },
      { key: 'booking', label: 'Booking', completed: record.visitOutcome === 'BOOKED' },
      { key: 'payment', label: 'Payment', completed: false },
    ];
    return steps;
  }

  async createFromMeeting(meeting, enquiry = null, transaction = null) {
    const plain = meeting.get ? meeting.get({ plain: true }) : meeting;
    const existing = await SiteVisitRequest.findOne({ where: { partnerMeetingId: plain.id }, transaction });
    if (existing) return existing;

    const request = await SiteVisitRequest.create({
      partnerMeetingId: plain.id,
      propertyEnquiryId: plain.propertyEnquiryId || enquiry?.id || null,
      propertyId: plain.propertyId,
      customerUserId: plain.customerUserId,
      assigneeUserId: plain.assigneeUserId,
      customerName: enquiry?.name || plain.title?.replace(/^Site Visit —\s*/, '') || 'Customer',
      customerMobile: enquiry?.mobile || null,
      customerEmail: enquiry?.email || null,
      preferredDate: plain.meetingDate,
      preferredTime: plain.meetingTime,
      customerNotes: plain.remarks,
      workflowStatus: 'REQUESTED',
      createdBy: plain.createdBy,
    }, { transaction });

    await SiteVisitStatusHistory.create({
      siteVisitRequestId: request.id,
      fromStatus: null,
      toStatus: 'REQUESTED',
      changedByUserId: plain.createdBy,
      notes: 'Site visit request created from enquiry.',
    }, { transaction });

    try {
      if (request.customerUserId && request.propertyId) {
        await leadLifecycleService.transition({
          customerId: request.customerUserId,
          propertyId: request.propertyId,
          newStage: 'SITE_VISIT_REQUESTED',
          sourceModule: 'SITE_VISIT_WORKFLOW',
          propertyEnquiryId: request.propertyEnquiryId,
          siteVisitRequestId: request.id,
          assignedSalesUserId: request.assigneeUserId,
          remarks: 'Site visit request created.',
          transaction,
        });
      }
    } catch {
      // Non-blocking within transaction.
    }

    return request;
  }

  async ensureFromMeetingId(meetingId) {
    let request = await SiteVisitRequest.findOne({ where: { partnerMeetingId: meetingId, deletedAt: null } });
    if (request) return request;
    const meeting = await PartnerMeeting.findByPk(meetingId, {
      include: [{ model: PropertyEnquiry, as: 'enquiry' }],
    });
    if (!meeting || meeting.meetingType !== 'SITE_VISIT') return null;
    const enquiry = meeting.propertyEnquiryId
      ? await PropertyEnquiry.findByPk(meeting.propertyEnquiryId)
      : null;
    return this.createFromMeeting(meeting, enquiry);
  }

  async findRequestByKey(key, options = {}) {
    const query = {};
    if (options.include) query.include = options.include;
    if (options.transaction) query.transaction = options.transaction;

    if (/^\d+$/.test(String(key))) {
      const numericKey = Number(key);

      let record = await SiteVisitRequest.findOne({
        where: { id: numericKey, deletedAt: null },
        ...query,
      });
      if (record) return record;

      record = await SiteVisitRequest.findOne({
        where: { partnerMeetingId: numericKey, deletedAt: null },
        ...query,
      });
      if (record) return record;

      if (!options.include) {
        return this.ensureFromMeetingId(numericKey);
      }
      return null;
    }

    return SiteVisitRequest.findOne({
      where: { uuid: String(key), deletedAt: null },
      ...query,
    });
  }

  async resolveRequest(key) {
    return this.findRequestByKey(key);
  }

  async getByKey(key, actor) {
    let record = await this.findRequestByKey(key, { include: this.detailIncludes() });
    if (!record && /^\d+$/.test(String(key))) {
      await this.ensureFromMeetingId(Number(key));
      record = await this.findRequestByKey(key, { include: this.detailIncludes() });
    }
    if (!record) return null;
    await siteVisitAccessService.assertCanView(actor, record);
    const formatted = this.formatDetail(record, actor);
    const activityTimeline = await salesLifecycleService.getUnifiedTimeline(record.id, actor);
    let leadLifecycle = null;
    if (record.customerUserId && record.propertyId) {
      leadLifecycle = await leadLifecycleService.getTimelineView(record.customerUserId, record.propertyId);
    }
    return {
      ...formatted,
      activityTimeline,
      leadLifecycle,
      masterTimeline: leadLifecycle?.steps || [],
    };
  }

  async recordTimelineEvent(request, actor, eventType, title, description, metadata = {}) {
    try {
      const journey = await salesLifecycleService.ensureJourneyFromSiteVisit(request);
      await salesLifecycleService.recordEvent({
        journeyId: journey?.id,
        siteVisitRequestId: request.id,
        propertyEnquiryId: request.propertyEnquiryId,
        customerUserId: request.customerUserId,
        eventType,
        title,
        description,
        actorUserId: actor?.id || null,
        metadata,
        visibleToCustomer: true,
        visibleToAdmin: true,
        visibleToSales: true,
      });
    } catch {
      // Non-blocking timeline sync.
    }
  }

  async notifySiteVisitStakeholders({
    eventType,
    request,
    actor,
    title,
    message,
    customerMessage,
    salesMessage,
    adminMessage,
    level = 'INFO',
    priority = 'HIGH',
    extraMetadata = {},
    notifyAdmin = true,
    notifyCustomer = true,
    notifyAssignee = true,
  }) {
    const baseMetadata = {
      actionType: 'OPEN_SITE_VISIT',
      siteVisitRequestId: request.id,
      siteVisitId: request.id,
      meetingId: request.partnerMeetingId,
      propertyId: request.propertyId,
      ...extraMetadata,
    };

    if (notifyAdmin && !siteVisitAccessService.isAdmin(actor)) {
      await appNotificationService.notifyAdmins({
        eventType,
        title: title || 'Site Visit Update',
        message: adminMessage || message,
        level,
        priority,
        entityType: 'SITE_VISIT',
        entityId: request.partnerMeetingId,
        metadata: baseMetadata,
      });
    }

    if (notifyAssignee && request.assigneeUserId && Number(request.assigneeUserId) !== Number(actor?.id)) {
      const assignee = await User.findByPk(request.assigneeUserId, { attributes: ['id', 'role'] });
      await this.notifyWorkflow({
        eventType,
        request,
        recipientUserId: request.assigneeUserId,
        recipientRole: assignee?.role,
        title: title || 'Site Visit Update',
        message: salesMessage || message,
        level,
        priority,
        extraMetadata: baseMetadata,
      });
    }

    if (notifyCustomer && request.customerUserId) {
      await this.notifyWorkflow({
        eventType,
        request,
        recipientUserId: request.customerUserId,
        recipientRole: ROLES.CUSTOMER,
        title: title || 'Site Visit Update',
        message: customerMessage || message,
        level,
        priority,
        extraMetadata: baseMetadata,
      });
    }
  }

  buildAssignmentPayload(payload, vehicleRequest = null) {
    return {
      vehicleName: payload.vehicleName,
      vehicleNumber: payload.vehicleNumber,
      driverName: payload.driverName,
      driverMobile: payload.driverMobile,
      pickupTime: payload.pickupTime,
      pickupLocation: payload.pickupLocation || vehicleRequest?.pickupLocation,
      destination: payload.destination || vehicleRequest?.propertyLocation,
      meetingPoint: payload.meetingPoint,
      additionalNotes: payload.additionalNotes,
    };
  }

  buildCustomerVehicleMessage(assignment) {
    return `Your site visit is confirmed. Driver: ${assignment.driverName}. Pickup: ${assignment.pickupTime || 'as scheduled'}.`;
  }

  async createAssignmentRecord(request, actor, assignmentPayload, vehicleRequestId = null, vehicleRequest = null) {
    return SiteVisitAssignment.create({
      siteVisitRequestId: request.id,
      vehicleRequestId,
      ...this.buildAssignmentPayload(assignmentPayload, vehicleRequest),
      assignedByUserId: actor.id,
    });
  }

  async finalizeVehicleAssignment(request, actor, assignment, options = {}) {
    const {
      eventType = 'VEHICLE_ASSIGNED',
      timelineTitle = 'Vehicle Assigned',
      timelineDescription = 'Vehicle and driver assigned.',
      notifyAdmin = !siteVisitAccessService.isAdmin(actor),
      notifyAssignee = siteVisitAccessService.isAdmin(actor),
      salesMessage = 'Vehicle has been arranged by Admin.',
      customerMessage = this.buildCustomerVehicleMessage(assignment),
      adminMessage = `${actor.name} arranged vehicle for ${request.customerName}.`,
    } = options;

    const normalized = this.normalizeStatus(request.workflowStatus);
    if (!this.statusAtLeast(normalized, ['VEHICLE_ASSIGNED'])) {
      await this.recordStatus(request, 'VEHICLE_ASSIGNED', actor, timelineDescription);
    }
    if (!this.statusAtLeast(this.normalizeStatus(request.workflowStatus), ['VISIT_CONFIRMED'])) {
      await this.recordStatus(request, 'VISIT_CONFIRMED', actor, 'Visit confirmed with vehicle details.');
    }

    await this.recordTimelineEvent(request, actor, eventType, timelineTitle, timelineDescription, {
      vehicleName: assignment.vehicleName,
      driverName: assignment.driverName,
      pickupTime: assignment.pickupTime,
    });

    await this.notifySiteVisitStakeholders({
      eventType,
      request,
      actor,
      title: timelineTitle,
      message: adminMessage,
      adminMessage,
      salesMessage,
      customerMessage,
      notifyAdmin,
      notifyAssignee,
    });
  }

  detectAssignmentChanges(previous, next) {
    const changes = [];
    if (previous.vehicleName !== next.vehicleName || previous.vehicleNumber !== next.vehicleNumber) {
      changes.push('VEHICLE_CHANGED');
    }
    if (previous.driverName !== next.driverName || previous.driverMobile !== next.driverMobile) {
      changes.push('DRIVER_CHANGED');
    }
    if (previous.pickupTime !== next.pickupTime) {
      changes.push('PICKUP_TIME_CHANGED');
    }
    if (previous.meetingPoint !== next.meetingPoint || previous.pickupLocation !== next.pickupLocation) {
      changes.push('MEETING_POINT_CHANGED');
    }
    return changes;
  }

  async notifyWorkflow({ eventType, request, title, message, recipientUserId, recipientRole, level = 'INFO', actionType = 'OPEN_SITE_VISIT', extraMetadata = {} }) {
    await appNotificationService.notify({
      eventType,
      recipientUserId,
      recipientRole,
      title,
      message,
      level,
      priority: 'HIGH',
      entityType: 'SITE_VISIT',
      entityId: request.partnerMeetingId,
      metadata: {
        actionType,
        siteVisitRequestId: request.id,
        siteVisitId: request.id,
        meetingId: request.partnerMeetingId,
        propertyId: request.propertyId,
        ...extraMetadata,
      },
    });
  }

  async markSalesContacted(id, actor, notes) {
    const record = await this.resolveRequest(id);
    if (!record) throw new Error('SITE_VISIT_NOT_FOUND');
    await siteVisitAccessService.assertCanManage(actor, record);
    if (record.workflowStatus === 'REQUESTED') {
      await this.recordStatus(record, 'SALES_CONTACTED', actor, notes);
    }
    if (notes) await this.addNote(record.id, actor, notes, 'SALES_CONTACT');
    return this.getByKey(record.id, actor);
  }

  async confirmCustomer(id, actor, notes) {
    const record = await this.resolveRequest(id);
    if (!record) throw new Error('SITE_VISIT_NOT_FOUND');
    await siteVisitAccessService.assertCanManage(actor, record);
    if (['REQUESTED'].includes(record.workflowStatus)) {
      await this.recordStatus(record, 'SALES_CONTACTED', actor, 'Customer contacted before confirmation.');
    }
    await this.recordStatus(record, 'CUSTOMER_CONFIRMED', actor, notes || 'Customer confirmed visit availability.');
    if (notes) await this.addNote(record.id, actor, notes, 'CONFIRMATION');
    await this.recordTimelineEvent(record, actor, 'SITE_VISIT_APPROVED', 'Site Visit Approved', notes || 'Customer confirmed visit availability.');
    await this.notifySiteVisitStakeholders({
      eventType: 'SITE_VISIT_APPROVED',
      request: record,
      actor,
      title: 'Site Visit Approved',
      message: `${record.customerName} site visit approved by ${actor.name}.`,
      customerMessage: `Your site visit request has been approved for ${record.preferredDate}.`,
      notifyAssignee: false,
    });
    return this.getByKey(record.id, actor);
  }

  async requestVehicle(id, actor, payload) {
    const resolved = await this.resolveRequest(id);
    if (!resolved) throw new Error('SITE_VISIT_NOT_FOUND');
    const record = await SiteVisitRequest.findByPk(resolved.id, { include: [{ model: Property, as: 'property' }] });
    if (!record) throw new Error('SITE_VISIT_NOT_FOUND');
    await siteVisitAccessService.assertCanManage(actor, record);

    const vehiclePreference = payload.vehiclePreference === 'SELF' ? 'SELF' : 'COMPANY';
    if (vehiclePreference === 'SELF' && payload.selfArrangementConfirmed !== true) {
      throw new Error('SELF_ARRANGEMENT_CONFIRMATION_REQUIRED');
    }
    const vehicleRequest = await SiteVisitVehicleRequest.create({
      siteVisitRequestId: record.id,
      visitDate: payload.visitDate,
      visitTime: payload.visitTime,
      pickupLocation: payload.pickupLocation,
      pickupAddress: payload.pickupAddress,
      propertyLocation: payload.propertyLocation || record.property?.city,
      numberOfVisitors: payload.numberOfVisitors || 1,
      specialInstructions: payload.specialInstructions,
      remarks: payload.remarks,
      vehiclePreference,
      selfArrangementConfirmed: vehiclePreference === 'SELF',
      expectedArrivalTime: payload.expectedArrivalTime || null,
      requestedByUserId: actor.id,
      status: vehiclePreference === 'SELF' ? 'CUSTOMER_CONFIRMED' : 'PENDING',
    });

    await record.update({ vehiclePreference, transportStatus: vehiclePreference === 'SELF' ? 'CUSTOMER_CONFIRMED' : 'REQUESTED' });

    if (vehiclePreference === 'SELF') {
      await this.recordStatus(record, 'SELF_SELECTED', actor, 'Customer selected self-arranged transport.');
      await this.recordTimelineEvent(record, actor, 'SELF_VEHICLE_SELECTED', 'Self Vehicle Selected', 'Customer confirmed self-arranged transport.', { expectedArrivalTime: payload.expectedArrivalTime || null });
      await this.notifySiteVisitStakeholders({ eventType: 'SELF_VEHICLE_SELECTED', request: record, actor, title: 'Self Vehicle Confirmed', message: `${record.customerName} will travel to the site independently.`, salesMessage: 'Customer has arranged self vehicle.', customerMessage: 'Your self-arranged site visit transport is confirmed.', notifyAssignee: true, notifyAdmin: true });
      return this.getByKey(record.id, actor);
    }

    await this.recordStatus(record, 'VEHICLE_REQUESTED', actor, 'Vehicle arrangement requested.');
    await appNotificationService.notifyAdmins({
      eventType: 'VEHICLE_REQUESTED',
      title: 'Vehicle Arrangement Request',
      message: `${actor.name} requested vehicle arrangement for ${record.customerName}.`,
      level: 'WARNING',
      priority: 'HIGH',
      entityType: 'SITE_VISIT',
      entityId: record.partnerMeetingId,
      metadata: {
        actionType: 'OPEN_VEHICLE_REQUEST',
        siteVisitRequestId: record.id,
        siteVisitId: record.id,
        vehicleRequestId: vehicleRequest.id,
        meetingId: record.partnerMeetingId,
      },
    });

    return this.getByKey(record.id, actor);
  }

  async approveVehicle(vehicleRequestId, actor, assignmentPayload) {
    const vehicleRequest = await SiteVisitVehicleRequest.findByPk(vehicleRequestId, {
      include: [{ model: SiteVisitRequest, as: 'siteVisit', include: [{ model: User, as: 'assignee' }, { model: User, as: 'customer' }] }],
    });
    if (!vehicleRequest) throw new Error('VEHICLE_REQUEST_NOT_FOUND');

    const request = vehicleRequest.siteVisit;
    if (!request) throw new Error('SITE_VISIT_NOT_FOUND');
    await siteVisitAccessService.assertCanManage(actor, request);

    await vehicleRequest.update({ status: 'APPROVED', reviewedByUserId: actor.id, reviewedAt: new Date() });

    const assignment = await this.createAssignmentRecord(
      request,
      actor,
      assignmentPayload,
      vehicleRequest.id,
      vehicleRequest,
    );

    await this.finalizeVehicleAssignment(request, actor, assignment, {
      notifyAdmin: SALES_ROLES.includes(actor.role),
      notifyAssignee: siteVisitAccessService.isAdmin(actor),
      salesMessage: 'Vehicle has been arranged by Admin.',
      adminMessage: `${actor.name} arranged vehicle for ${request.customerName}.`,
    });

    return this.getByKey(request.id, actor);
  }

  async rejectVehicle(vehicleRequestId, actor, reason) {
    const vehicleRequest = await SiteVisitVehicleRequest.findByPk(vehicleRequestId, {
      include: [{ model: SiteVisitRequest, as: 'siteVisit' }],
    });
    if (!vehicleRequest) throw new Error('VEHICLE_REQUEST_NOT_FOUND');
    const request = vehicleRequest.siteVisit;
    if (!request) throw new Error('SITE_VISIT_NOT_FOUND');
    await siteVisitAccessService.assertCanManage(actor, request);

    await vehicleRequest.update({
      status: 'REJECTED',
      reviewedByUserId: actor.id,
      reviewedAt: new Date(),
      rejectionReason: reason,
    });
    await this.recordStatus(request, 'CUSTOMER_CONFIRMED', actor, reason || 'Vehicle request rejected.');
    await this.recordTimelineEvent(request, actor, 'VEHICLE_REQUEST_REJECTED', 'Vehicle Request Rejected', reason || 'Vehicle request rejected.');
    await this.notifySiteVisitStakeholders({
      eventType: 'VEHICLE_REQUEST_REJECTED',
      request,
      actor,
      title: 'Vehicle Request Rejected',
      message: `Vehicle request for ${request.customerName} was rejected.${reason ? ` Reason: ${reason}` : ''}`,
      customerMessage: `Vehicle arrangement for your site visit could not be confirmed.${reason ? ` ${reason}` : ''}`,
    });
    return this.getByKey(request.id, actor);
  }

  async assignVehicle(id, actor, assignmentPayload) {
    const resolved = await this.resolveRequest(id);
    if (!resolved) throw new Error('SITE_VISIT_NOT_FOUND');
    const record = await SiteVisitRequest.findByPk(resolved.id);
    if (!record) throw new Error('SITE_VISIT_NOT_FOUND');
    await siteVisitAccessService.assertCanManage(actor, record);

    const assignment = await this.createAssignmentRecord(record, actor, assignmentPayload);
    await this.finalizeVehicleAssignment(record, actor, assignment, {
      notifyAdmin: SALES_ROLES.includes(actor.role),
      notifyAssignee: siteVisitAccessService.isAdmin(actor),
      salesMessage: 'Vehicle has been arranged by Admin.',
      adminMessage: `${actor.name} arranged vehicle for ${record.customerName}.`,
    });

    return this.getByKey(record.id, actor);
  }

  async updateAssignment(id, actor, payload) {
    const resolved = await this.resolveRequest(id);
    if (!resolved) throw new Error('SITE_VISIT_NOT_FOUND');
    const record = await SiteVisitRequest.findByPk(resolved.id, {
      include: [{ model: SiteVisitAssignment, as: 'assignments', separate: true, order: [['createdAt', 'DESC']] }],
    });
    if (!record) throw new Error('SITE_VISIT_NOT_FOUND');
    await siteVisitAccessService.assertCanManage(actor, record);

    const previous = await SiteVisitAssignment.findOne({
      where: { siteVisitRequestId: record.id },
      order: [['createdAt', 'DESC']],
    });
    if (!previous) throw new Error('ASSIGNMENT_NOT_FOUND');

    const previousPlain = previous.get ? previous.get({ plain: true }) : previous;
    const nextValues = {
      vehicleName: payload.vehicleName ?? previousPlain.vehicleName,
      vehicleNumber: payload.vehicleNumber ?? previousPlain.vehicleNumber,
      driverName: payload.driverName ?? previousPlain.driverName,
      driverMobile: payload.driverMobile ?? previousPlain.driverMobile,
      pickupTime: payload.pickupTime ?? previousPlain.pickupTime,
      pickupLocation: payload.pickupLocation ?? previousPlain.pickupLocation,
      destination: payload.destination ?? previousPlain.destination,
      meetingPoint: payload.meetingPoint ?? previousPlain.meetingPoint,
      additionalNotes: payload.additionalNotes ?? previousPlain.additionalNotes,
    };

    const changes = this.detectAssignmentChanges(previousPlain, nextValues);
    const wasSalesArranged = previousPlain.assignedByUserId
      && Number(previousPlain.assignedByUserId) !== Number(actor.id)
      && siteVisitAccessService.isAdmin(actor);

    await previous.update({
      ...nextValues,
      assignedByUserId: actor.id,
    });

    for (const changeType of changes) {
      const labels = {
        VEHICLE_CHANGED: 'Vehicle Changed',
        DRIVER_CHANGED: 'Driver Changed',
        PICKUP_TIME_CHANGED: 'Pickup Time Changed',
        MEETING_POINT_CHANGED: 'Meeting Point Changed',
      };
      await this.recordTimelineEvent(record, actor, changeType, labels[changeType], `${labels[changeType]} by ${actor.name}.`, nextValues);
      await this.notifySiteVisitStakeholders({
        eventType: changeType,
        request: record,
        actor,
        title: labels[changeType],
        message: `${labels[changeType]} for ${record.customerName} by ${actor.name}.`,
        customerMessage: `${labels[changeType]} for your site visit. Driver: ${nextValues.driverName}. Pickup: ${nextValues.pickupTime || 'as scheduled'}.`,
        salesMessage: wasSalesArranged ? `${labels[changeType]} by Admin for ${record.customerName}.` : `${labels[changeType]} for ${record.customerName}.`,
        notifyAdmin: !siteVisitAccessService.isAdmin(actor),
        notifyAssignee: wasSalesArranged || siteVisitAccessService.isAdmin(actor),
      });
    }

    return this.getByKey(record.id, actor);
  }

  async updateStatus(id, actor, status, notes) {
    const record = await this.resolveRequest(id);
    if (!record) throw new Error('SITE_VISIT_NOT_FOUND');
    await siteVisitAccessService.assertCanManage(actor, record);
    await this.recordStatus(record, status, actor, notes);
    if (record.vehiclePreference === 'SELF' && ['JOURNEY_STARTED', 'ARRIVED', 'COMPLETED', 'CANCELLED'].includes(status)) {
      await record.update({ transportStatus: status });
      const title = status === 'JOURNEY_STARTED' ? 'Self Vehicle Journey Started' : status === 'ARRIVED' ? 'Customer Arrived at Site' : `Self Vehicle ${status}`;
      await this.recordTimelineEvent(record, actor, status, title, notes || title);
      if (status === 'JOURNEY_STARTED') {
        await this.notifySiteVisitStakeholders({ eventType: 'SELF_VEHICLE_JOURNEY_STARTED', request: record, actor, title, message: `${record.customerName} is travelling by self vehicle.`, salesMessage: 'Customer is travelling by self vehicle.', notifyAdmin: true, notifyAssignee: true });
      }
    }
    if (notes) await this.addNote(record.id, actor, notes, 'STATUS');

    if (status === 'REJECTED') {
      await this.recordTimelineEvent(record, actor, 'SITE_VISIT_REJECTED', 'Site Visit Rejected', notes || 'Visit rejected.');
      await this.notifySiteVisitStakeholders({
        eventType: 'SITE_VISIT_REJECTED',
        request: record,
        actor,
        title: 'Site Visit Rejected',
        message: `${record.customerName} site visit rejected by ${actor.name}.${notes ? ` ${notes}` : ''}`,
        customerMessage: `Your site visit request was not confirmed.${notes ? ` ${notes}` : ''}`,
      });
    }

    return this.getByKey(record.id, actor);
  }

  async updateOutcome(id, actor, payload) {
    const record = await this.resolveRequest(id);
    if (!record) throw new Error('SITE_VISIT_NOT_FOUND');
    await siteVisitAccessService.assertCanManage(actor, record);

    if (!['COMPLETED', 'OUTCOME_UPDATED'].includes(this.normalizeStatus(record.workflowStatus))) {
      await this.recordStatus(record, 'COMPLETED', actor, 'Site visit marked completed.');
      await this.recordTimelineEvent(record, actor, 'VISIT_COMPLETED', 'Visit Completed', payload.outcomeRemarks || 'Site visit marked completed.');
      await this.notifySiteVisitStakeholders({
        eventType: 'VISIT_COMPLETED',
        request: record,
        actor,
        title: 'Site Visit Completed',
        message: `${record.customerName} site visit completed by ${actor.name}.`,
        customerMessage: `Your site visit has been marked completed.${payload.customerVisibleRemarks ? ` ${payload.customerVisibleRemarks}` : ''}`,
        notifyAssignee: false,
      });
    }
    await this.recordStatus(record, 'OUTCOME_UPDATED', actor, payload.outcomeRemarks || 'Visit outcome updated.');
    if (payload.outcomeRemarks) await this.addNote(record.id, actor, payload.outcomeRemarks, 'OUTCOME');

    await salesLifecycleService.syncVisitOutcome(record, actor, payload);

    return this.getByKey(record.id, actor);
  }

  async reschedule(id, actor, payload) {
    const resolved = await this.resolveRequest(id);
    const record = resolved ? await SiteVisitRequest.findByPk(resolved.id, { include: [{ model: PartnerMeeting, as: 'meeting' }] }) : null;
    if (!record) throw new Error('SITE_VISIT_NOT_FOUND');
    await siteVisitAccessService.assertCanManage(actor, record);

    const transaction = await sequelize.transaction();
    try {
      await record.update({
        preferredDate: payload.preferredDate || payload.visitDate,
        preferredTime: payload.preferredTime || payload.visitTime,
      }, { transaction });
      if (record.meeting) {
        await record.meeting.update({
          meetingDate: payload.preferredDate || payload.visitDate,
          meetingTime: payload.preferredTime || payload.visitTime,
        }, { transaction });
      }
      await this.recordStatus(record, 'RESCHEDULED', actor, payload.notes, transaction);
      await transaction.commit();
    } catch (error) {
      await transaction.rollback();
      throw error;
    }

    const newDate = payload.preferredDate || payload.visitDate || record.preferredDate;
    const newTime = payload.preferredTime || payload.visitTime || record.preferredTime;
    await this.recordTimelineEvent(record, actor, 'SITE_VISIT_RESCHEDULED', 'Site Visit Rescheduled', payload.notes || `Rescheduled to ${newDate} ${newTime}.`);
    await this.notifySiteVisitStakeholders({
      eventType: 'SITE_VISIT_RESCHEDULED',
      request: record,
      actor,
      title: 'Site Visit Rescheduled',
      message: `${record.customerName} site visit rescheduled to ${newDate} ${newTime}.`,
      customerMessage: `Your site visit has been rescheduled to ${newDate} at ${newTime}.`,
    });

    return this.getByKey(record.id, actor);
  }

  async listForActor(actor, query = {}) {
    const where = { deletedAt: null };
    if (actor.role === ROLES.CUSTOMER) {
      where.customerUserId = actor.id;
    } else if (siteVisitAccessService.isAdmin(actor)) {
      if (query.assigneeUserId) where.assigneeUserId = Number(query.assigneeUserId);
    } else {
      const accessibleIds = await siteVisitAccessService.getAccessibleAssigneeIds(actor);
      where.assigneeUserId = accessibleIds.length === 1 ? accessibleIds[0] : { [Op.in]: accessibleIds };
    }

    const rows = await SiteVisitRequest.findAll({
      where,
      include: [
        { model: Property, as: 'property', attributes: ['id', 'uuid', 'propertyTitle', 'city', 'thumbnail'] },
        { model: User, as: 'assignee', attributes: USER_ATTRS },
        { model: User, as: 'outcomeUpdatedBy', attributes: USER_ATTRS },
      ],
      order: [['preferredDate', 'DESC'], ['createdAt', 'DESC']],
    });
    return rows.map((row) => this.formatDetail(row, actor));
  }

  async listVehicleRequests(actor) {
    if (!siteVisitAccessService.hasManageCapability(actor)) throw new Error('ACCESS_DENIED');

    const includeSiteVisit = {
      model: SiteVisitRequest,
      as: 'siteVisit',
      include: [
        { model: Property, as: 'property', attributes: ['propertyTitle', 'city'] },
        { model: User, as: 'assignee', attributes: USER_ATTRS },
      ],
    };

    if (!siteVisitAccessService.isAdmin(actor)) {
      const accessibleIds = await siteVisitAccessService.getAccessibleAssigneeIds(actor);
      includeSiteVisit.where = { assigneeUserId: { [Op.in]: accessibleIds } };
      includeSiteVisit.required = true;
    }

    const rows = await SiteVisitVehicleRequest.findAll({
      where: { status: { [Op.in]: ['PENDING', 'CUSTOMER_CONFIRMED'] } },
      include: [includeSiteVisit, { model: User, as: 'requester', attributes: USER_ATTRS }],
      order: [['createdAt', 'DESC']],
    });

    return rows
      .filter((row) => row.siteVisit)
      .map((row) => {
        const plain = row.get({ plain: true });
        return {
          id: plain.id,
          uuid: plain.uuid,
          siteVisitRequestId: plain.siteVisitRequestId,
          partnerMeetingId: plain.siteVisit?.partnerMeetingId,
          customerName: plain.siteVisit?.customerName,
          propertyTitle: plain.siteVisit?.property?.propertyTitle,
          salesRepresentative: plain.siteVisit?.assignee?.name,
          visitDate: plain.visitDate,
          visitTime: plain.visitTime,
          pickupAddress: plain.pickupAddress,
          destination: plain.propertyLocation,
          remarks: plain.remarks,
          vehiclePreference: plain.vehiclePreference || 'COMPANY',
          expectedArrivalTime: plain.expectedArrivalTime || null,
          requestedBy: plain.requester?.name,
          createdAt: plain.createdAt,
        };
      });
  }

  async calendarEvents(actor, from, to) {
    const items = await this.listForActor(actor);
    return items
      .filter((item) => {
        if (!from && !to) return true;
        const date = item.preferredDate;
        if (from && date < from) return false;
        if (to && date > to) return false;
        return true;
      })
      .map((item) => ({
        id: item.id,
        meetingId: item.partnerMeetingId,
        title: item.property?.title || item.customer?.name,
        date: item.preferredDate,
        time: item.preferredTime,
        status: item.workflowStatus,
        customerName: item.customer?.name,
      }));
  }
}

module.exports = new SiteVisitWorkflowService();
