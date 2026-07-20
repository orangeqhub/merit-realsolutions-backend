'use strict';

const {
  SalesNegotiation,
  CustomerSalesJourney,
  SiteVisitRequest,
  Property,
  User,
} = require('../models');
const salesLifecycleService = require('./salesLifecycleService');
const leadLifecycleService = require('./leadLifecycleService');
const appNotificationService = require('./appNotificationService');
const { ROLES } = require('../constants/hierarchy');

const USER_ATTRS = ['id', 'name', 'mobile', 'email', 'role'];

class SalesNegotiationService {
  formatRow(row) {
    const plain = row.get ? row.get({ plain: true }) : row;
    return {
      id: plain.id,
      journeyId: plain.journeyId,
      siteVisitRequestId: plain.siteVisitRequestId,
      customer: plain.customer || null,
      property: plain.property ? {
        id: plain.property.id,
        title: plain.property.propertyTitle,
        price: plain.property.price,
        location: [plain.property.locality, plain.property.city].filter(Boolean).join(', '),
      } : null,
      assignee: plain.assignee || null,
      listPrice: plain.listPrice != null ? Number(plain.listPrice) : null,
      negotiationAmount: plain.negotiationAmount != null ? Number(plain.negotiationAmount) : null,
      discount: plain.discount != null ? Number(plain.discount) : null,
      finalPrice: plain.finalPrice != null ? Number(plain.finalPrice) : null,
      customerDecision: plain.customerDecision,
      expectedClosingDate: plain.expectedClosingDate,
      negotiationNotes: plain.negotiationNotes,
      salesRemarks: plain.salesRemarks,
      customerVisibleNotes: plain.customerVisibleNotes,
      createdBy: plain.createdBy || null,
      createdAt: plain.createdAt,
      updatedAt: plain.updatedAt,
    };
  }

  listIncludes() {
    return [
      { model: User, as: 'customer', attributes: USER_ATTRS },
      { model: Property, as: 'property', attributes: ['id', 'propertyTitle', 'city', 'locality', 'price'] },
      { model: User, as: 'assignee', attributes: USER_ATTRS },
      { model: User, as: 'createdBy', attributes: USER_ATTRS },
    ];
  }

  async resolveContext(payload) {
    let journey = null;
    let siteVisit = null;

    if (payload.journeyId) {
      journey = await CustomerSalesJourney.findByPk(payload.journeyId);
    }
    if (payload.siteVisitRequestId) {
      siteVisit = await SiteVisitRequest.findByPk(payload.siteVisitRequestId);
      if (siteVisit && !journey) {
        journey = await salesLifecycleService.ensureJourneyFromSiteVisit(siteVisit);
      }
    }

    return { journey, siteVisit };
  }

  async list(query = {}) {
    const where = {};
    if (query.customerUserId) where.customerUserId = query.customerUserId;
    if (query.propertyId) where.propertyId = query.propertyId;
    if (query.journeyId) where.journeyId = query.journeyId;

    const rows = await SalesNegotiation.findAll({
      where,
      include: this.listIncludes(),
      order: [['updatedAt', 'DESC']],
    });
    return rows.map((row) => this.formatRow(row));
  }

  async getById(id) {
    const row = await SalesNegotiation.findByPk(id, { include: this.listIncludes() });
    if (!row) return null;
    return this.formatRow(row);
  }

  async create(actor, payload) {
    const { journey, siteVisit } = await this.resolveContext(payload);
    if (!journey && !payload.customerUserId) throw new Error('JOURNEY_REQUIRED');

    const listPrice = payload.listPrice ?? siteVisit?.property?.price ?? null;
    const finalPrice = payload.finalPrice
      ?? (payload.negotiationAmount != null && payload.discount != null
        ? Number(payload.negotiationAmount) - Number(payload.discount)
        : payload.negotiationAmount ?? listPrice);

    const row = await SalesNegotiation.create({
      journeyId: journey?.id || null,
      siteVisitRequestId: siteVisit?.id || payload.siteVisitRequestId || null,
      customerUserId: payload.customerUserId || siteVisit?.customerUserId || journey?.customerUserId,
      propertyId: payload.propertyId || siteVisit?.propertyId || journey?.propertyId,
      assigneeUserId: payload.assigneeUserId || siteVisit?.assigneeUserId || journey?.assigneeUserId,
      listPrice,
      negotiationAmount: payload.negotiationAmount ?? finalPrice,
      discount: payload.discount ?? 0,
      finalPrice,
      customerDecision: payload.customerDecision || 'PENDING',
      expectedClosingDate: payload.expectedClosingDate || null,
      negotiationNotes: payload.negotiationNotes || null,
      salesRemarks: payload.salesRemarks || null,
      customerVisibleNotes: payload.customerVisibleNotes || payload.negotiationNotes || null,
      createdByUserId: actor.id,
    });

    if (journey) {
      await journey.update({ currentStage: 'NEGOTIATION_IN_PROGRESS' });
    }
    if (siteVisit) {
      await siteVisit.update({ currentLifecycleStage: 'NEGOTIATION_IN_PROGRESS' });
    }

    const customerMessage = payload.customerVisibleNotes || payload.negotiationNotes
      || `Negotiation updated. Final price: ₹${Number(finalPrice || 0).toLocaleString('en-IN')}.`;

    if (row.customerUserId && row.propertyId) {
      await leadLifecycleService.transition({
        customerId: row.customerUserId,
        propertyId: row.propertyId,
        newStage: journey ? 'NEGOTIATION_IN_PROGRESS' : 'NEGOTIATION_STARTED',
        actor,
        sourceModule: 'NEGOTIATION',
        remarks: customerMessage,
        assignedSalesUserId: row.assigneeUserId,
        siteVisitRequestId: row.siteVisitRequestId,
        metadata: { negotiationId: row.id, finalPrice },
        force: true,
      });
    }

    await salesLifecycleService.recordEvent({
      journeyId: journey?.id,
      siteVisitRequestId: row.siteVisitRequestId,
      customerUserId: row.customerUserId,
      eventType: 'NEGOTIATION_UPDATED',
      title: 'Negotiation Updated',
      description: customerMessage,
      actorUserId: actor.id,
      metadata: {
        negotiationId: row.id,
        finalPrice,
        discount: payload.discount,
        customerDecision: row.customerDecision,
      },
    });

    await this.notifyNegotiationUpdated(row, customerMessage);
    return this.getById(row.id);
  }

  async update(id, actor, payload) {
    const row = await SalesNegotiation.findByPk(id);
    if (!row) throw new Error('NEGOTIATION_NOT_FOUND');

    const finalPrice = payload.finalPrice
      ?? (payload.negotiationAmount != null
        ? Number(payload.negotiationAmount) - Number(payload.discount ?? row.discount ?? 0)
        : row.finalPrice);

    await row.update({
      listPrice: payload.listPrice ?? row.listPrice,
      negotiationAmount: payload.negotiationAmount ?? row.negotiationAmount,
      discount: payload.discount ?? row.discount,
      finalPrice,
      customerDecision: payload.customerDecision ?? row.customerDecision,
      expectedClosingDate: payload.expectedClosingDate ?? row.expectedClosingDate,
      negotiationNotes: payload.negotiationNotes ?? row.negotiationNotes,
      salesRemarks: payload.salesRemarks ?? row.salesRemarks,
      customerVisibleNotes: payload.customerVisibleNotes ?? row.customerVisibleNotes,
      assigneeUserId: payload.assigneeUserId ?? row.assigneeUserId,
    });

    const customerMessage = payload.customerVisibleNotes || payload.negotiationNotes
      || `Negotiation updated. Final price: ₹${Number(finalPrice || 0).toLocaleString('en-IN')}.`;

    await salesLifecycleService.recordEvent({
      journeyId: row.journeyId,
      siteVisitRequestId: row.siteVisitRequestId,
      customerUserId: row.customerUserId,
      eventType: 'NEGOTIATION_UPDATED',
      title: 'Negotiation Updated',
      description: customerMessage,
      actorUserId: actor.id,
      metadata: { negotiationId: row.id, finalPrice },
    });

    await this.notifyNegotiationUpdated(row, customerMessage);
    return this.getById(row.id);
  }

  async notifyNegotiationUpdated(row, message) {
    await appNotificationService.notifyAdmins({
      eventType: 'NEGOTIATION_UPDATED',
      title: 'Negotiation Updated',
      message,
      level: 'INFO',
      priority: 'MEDIUM',
      entityType: 'NEGOTIATION',
      entityId: row.id,
    });

    if (row.customerUserId) {
      await appNotificationService.notify({
        eventType: 'NEGOTIATION_UPDATED',
        recipientUserId: row.customerUserId,
        recipientRole: ROLES.CUSTOMER,
        title: 'Negotiation Update',
        message,
        level: 'INFO',
        priority: 'MEDIUM',
        entityType: 'NEGOTIATION',
        entityId: row.id,
      });
    }

    if (row.assigneeUserId) {
      const assignee = await User.findByPk(row.assigneeUserId, { attributes: ['id', 'role'] });
      if (assignee) {
        await appNotificationService.notify({
          eventType: 'NEGOTIATION_UPDATED',
          recipientUserId: assignee.id,
          recipientRole: assignee.role,
          title: 'Negotiation Updated',
          message,
          level: 'INFO',
          priority: 'MEDIUM',
          entityType: 'NEGOTIATION',
          entityId: row.id,
        });
      }
    }
  }

  async listHistory(journeyId) {
    const rows = await SalesNegotiation.findAll({
      where: { journeyId },
      include: this.listIncludes(),
      order: [['createdAt', 'DESC']],
    });
    return rows.map((row) => this.formatRow(row));
  }
}

module.exports = new SalesNegotiationService();
