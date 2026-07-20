'use strict';

const { Op } = require('sequelize');
const {
  SalesFollowUp,
  CustomerSalesJourney,
  SiteVisitRequest,
  Property,
  User,
} = require('../models');
const salesLifecycleService = require('./salesLifecycleService');
const appNotificationService = require('./appNotificationService');
const { ROLES } = require('../constants/hierarchy');
const { FOLLOWUP_STATUSES } = require('../constants/salesFollowUp');

const USER_ATTRS = ['id', 'name', 'mobile', 'email', 'role'];

class SalesFollowUpService {
  computeStatus(followUp) {
    const plain = followUp.get ? followUp.get({ plain: true }) : followUp;
    if (['COMPLETED', 'CANCELLED'].includes(plain.status)) return plain.status;
    const today = new Date().toISOString().slice(0, 10);
    if (plain.followUpDate && plain.followUpDate < today) return 'OVERDUE';
    if (plain.status === 'PENDING' && plain.followUpDate) return 'SCHEDULED';
    return plain.status || 'PENDING';
  }

  formatRow(row) {
    const plain = row.get ? row.get({ plain: true }) : row;
    const status = this.computeStatus(plain);
    return {
      id: plain.id,
      journeyId: plain.journeyId,
      siteVisitRequestId: plain.siteVisitRequestId,
      customer: plain.customer || null,
      property: plain.property ? {
        id: plain.property.id,
        title: plain.property.propertyTitle,
        location: [plain.property.locality, plain.property.city].filter(Boolean).join(', '),
      } : null,
      assignee: plain.assignee || null,
      stage: plain.stage,
      stageLabel: String(plain.stage || '').replace(/_/g, ' '),
      followUpDate: plain.followUpDate,
      followUpTime: plain.followUpTime,
      notes: plain.notes,
      status,
      reminderAt: plain.reminderAt,
      completedAt: plain.completedAt,
      completedBy: plain.completedBy || null,
      createdBy: plain.createdBy || null,
      createdAt: plain.createdAt,
      updatedAt: plain.updatedAt,
    };
  }

  listIncludes() {
    return [
      { model: User, as: 'customer', attributes: USER_ATTRS },
      { model: Property, as: 'property', attributes: ['id', 'propertyTitle', 'city', 'locality'] },
      { model: User, as: 'assignee', attributes: USER_ATTRS },
      { model: User, as: 'createdBy', attributes: USER_ATTRS },
      { model: User, as: 'completedBy', attributes: USER_ATTRS },
    ];
  }

  async resolveJourney(payload) {
    if (payload.journeyId) {
      return CustomerSalesJourney.findByPk(payload.journeyId);
    }
    if (payload.siteVisitRequestId) {
      const visit = await SiteVisitRequest.findByPk(payload.siteVisitRequestId);
      if (!visit) return null;
      return salesLifecycleService.ensureJourneyFromSiteVisit(visit);
    }
    return null;
  }

  async list(query = {}) {
    const where = {};
    if (query.status && query.status !== 'ALL') {
      if (query.status === 'OVERDUE') {
        where.status = { [Op.notIn]: ['COMPLETED', 'CANCELLED'] };
        where.followUpDate = { [Op.lt]: new Date().toISOString().slice(0, 10) };
      } else {
        where.status = query.status;
      }
    }
    if (query.stage) where.stage = query.stage;
    if (query.assigneeUserId) where.assigneeUserId = query.assigneeUserId;
    if (query.customerUserId) where.customerUserId = query.customerUserId;

    const rows = await SalesFollowUp.findAll({
      where,
      include: this.listIncludes(),
      order: [['followUpDate', 'ASC'], ['createdAt', 'DESC']],
    });
    return rows.map((row) => this.formatRow(row));
  }

  async getById(id) {
    const row = await SalesFollowUp.findByPk(id, { include: this.listIncludes() });
    if (!row) return null;
    return this.formatRow(row);
  }

  async create(actor, payload) {
    const journey = await this.resolveJourney(payload);
    if (!journey && !payload.customerUserId) throw new Error('JOURNEY_REQUIRED');

    let siteVisit = null;
    if (payload.siteVisitRequestId) {
      siteVisit = await SiteVisitRequest.findByPk(payload.siteVisitRequestId);
    } else if (journey?.siteVisitRequestId) {
      siteVisit = await SiteVisitRequest.findByPk(journey.siteVisitRequestId);
    }

    const row = await SalesFollowUp.create({
      journeyId: journey?.id || null,
      siteVisitRequestId: siteVisit?.id || payload.siteVisitRequestId || null,
      customerUserId: payload.customerUserId || siteVisit?.customerUserId || journey?.customerUserId,
      propertyId: payload.propertyId || siteVisit?.propertyId || journey?.propertyId,
      assigneeUserId: payload.assigneeUserId || siteVisit?.assigneeUserId || journey?.assigneeUserId,
      stage: payload.stage || 'SITE_VISIT',
      followUpDate: payload.followUpDate,
      followUpTime: payload.followUpTime || null,
      notes: payload.notes || null,
      status: payload.status || 'SCHEDULED',
      reminderAt: payload.reminderAt || null,
      createdByUserId: actor.id,
    });

    await salesLifecycleService.recordEvent({
      journeyId: journey?.id,
      siteVisitRequestId: row.siteVisitRequestId,
      customerUserId: row.customerUserId,
      eventType: 'FOLLOWUP_SCHEDULED',
      title: 'Follow-up Scheduled',
      description: payload.notes || `Follow-up on ${payload.followUpDate}.`,
      actorUserId: actor.id,
      metadata: { followUpId: row.id, stage: row.stage, followUpDate: row.followUpDate },
    });

    const assignee = row.assigneeUserId
      ? await User.findByPk(row.assigneeUserId, { attributes: ['id', 'role'] })
      : null;
    if (assignee) {
      await appNotificationService.notify({
        eventType: 'FOLLOWUP_SCHEDULED',
        recipientUserId: assignee.id,
        recipientRole: assignee.role,
        title: 'Follow-up Assigned',
        message: payload.notes || `Follow-up scheduled for ${payload.followUpDate}.`,
        level: 'INFO',
        priority: 'MEDIUM',
        entityType: 'FOLLOWUP',
        entityId: row.id,
        metadata: { followUpId: row.id },
      });
    }

    if (row.customerUserId) {
      await appNotificationService.notify({
        eventType: 'FOLLOWUP_SCHEDULED',
        recipientUserId: row.customerUserId,
        recipientRole: ROLES.CUSTOMER,
        title: 'Follow-up Scheduled',
        message: `Your sales representative will follow up on ${payload.followUpDate}.`,
        level: 'INFO',
        priority: 'MEDIUM',
        entityType: 'FOLLOWUP',
        entityId: row.id,
      });
    }

    return this.getById(row.id);
  }

  async update(id, actor, payload) {
    const row = await SalesFollowUp.findByPk(id);
    if (!row) throw new Error('FOLLOWUP_NOT_FOUND');

    await row.update({
      assigneeUserId: payload.assigneeUserId ?? row.assigneeUserId,
      stage: payload.stage ?? row.stage,
      followUpDate: payload.followUpDate ?? row.followUpDate,
      followUpTime: payload.followUpTime ?? row.followUpTime,
      notes: payload.notes ?? row.notes,
      status: payload.status ?? row.status,
      reminderAt: payload.reminderAt ?? row.reminderAt,
    });

    return this.getById(row.id);
  }

  async complete(id, actor, payload = {}) {
    const row = await SalesFollowUp.findByPk(id);
    if (!row) throw new Error('FOLLOWUP_NOT_FOUND');

    await row.update({
      status: 'COMPLETED',
      completedAt: new Date(),
      completedByUserId: actor.id,
      notes: payload.notes ? `${row.notes || ''}\n${payload.notes}`.trim() : row.notes,
    });

    await salesLifecycleService.recordEvent({
      journeyId: row.journeyId,
      siteVisitRequestId: row.siteVisitRequestId,
      customerUserId: row.customerUserId,
      eventType: 'FOLLOWUP_SCHEDULED',
      title: 'Follow-up Completed',
      description: payload.notes || 'Follow-up marked completed.',
      actorUserId: actor.id,
      metadata: { followUpId: row.id, completed: true },
    });

    return this.getById(row.id);
  }

  async reschedule(id, actor, payload) {
    const row = await SalesFollowUp.findByPk(id);
    if (!row) throw new Error('FOLLOWUP_NOT_FOUND');

    await row.update({
      followUpDate: payload.followUpDate,
      followUpTime: payload.followUpTime ?? row.followUpTime,
      status: 'SCHEDULED',
      notes: payload.notes ? `${row.notes || ''}\nRescheduled: ${payload.notes}`.trim() : row.notes,
    });

    await salesLifecycleService.recordEvent({
      journeyId: row.journeyId,
      siteVisitRequestId: row.siteVisitRequestId,
      customerUserId: row.customerUserId,
      eventType: 'FOLLOWUP_SCHEDULED',
      title: 'Follow-up Rescheduled',
      description: `Rescheduled to ${payload.followUpDate}.`,
      actorUserId: actor.id,
      metadata: { followUpId: row.id, followUpDate: payload.followUpDate },
    });

    return this.getById(row.id);
  }

  async cancel(id, actor, payload = {}) {
    const row = await SalesFollowUp.findByPk(id);
    if (!row) throw new Error('FOLLOWUP_NOT_FOUND');
    await row.update({ status: 'CANCELLED', notes: payload.notes ? `${row.notes || ''}\nCancelled: ${payload.notes}`.trim() : row.notes });
    return this.getById(row.id);
  }

  async listHistory(journeyId) {
    const rows = await SalesFollowUp.findAll({
      where: { journeyId },
      include: this.listIncludes(),
      order: [['createdAt', 'DESC']],
    });
    return rows.map((row) => this.formatRow(row));
  }
}

module.exports = new SalesFollowUpService();
