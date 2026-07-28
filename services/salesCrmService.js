'use strict';
const { Op } = require('sequelize');
const {
  sequelize,
  Property,
  PartnerPropertyAssignment,
  PartnerVentureAssignment,
  PartnerCustomerAssignment,
  PartnerLead,
  PartnerFollowup,
  PartnerMeeting,
  PartnerNotification,
  SiteVisitRequest,
  User,
} = require('../models');
const entityAssignmentService = require('./entityAssignmentService');
const userService = require('./userService');
const hierarchyService = require('./hierarchyService');
const appNotificationService = require('./appNotificationService');
const salesAssignmentService = require('./salesAssignmentService');
const salesAccessService = require('./salesAccessService');
const salesCommissionService = require('./salesCommissionService');
const salesTeamPerformanceService = require('./salesTeamPerformanceService');
const meetingManagementService = require('./meetingManagementService');
const { LEAD_STATUSES } = require('../constants/salesCrm');
const { ROLES, SALES_ROLES, ROLE_LABELS } = require('../constants/hierarchy');

const ASSIGNEE_ATTRS = ['id', 'name', 'employeeCode', 'role', 'username', 'mobile'];

class SalesCrmService {
  todayDateOnly() {
    return new Date().toISOString().slice(0, 10);
  }

  async generateCode(prefix, Model, field, transaction) {
    const last = await Model.findOne({
      attributes: [field],
      order: [['id', 'DESC']],
      paranoid: false,
      transaction,
    });
    if (!last) return `${prefix}-000001`;
    const num = parseInt(String(last[field]).replace(`${prefix}-`, ''), 10);
    const next = Number.isNaN(num) ? 1 : num + 1;
    return `${prefix}-${String(next).padStart(6, '0')}`;
  }

  resolveSalesContext(user) {
    return salesAccessService.resolveContext(user);
  }

  async createNotification(payload, transaction) {
    return appNotificationService.notify({
      eventType: payload.type,
      recipientUserId: payload.recipientId,
      recipientRole: payload.recipientType,
      senderUserId: payload.createdBy,
      title: payload.title,
      message: payload.message,
      metadata: payload.metadata,
      level: payload.level,
      priority: payload.priority,
      entityType: payload.entityType || payload.metadata?.entityType,
      entityId: payload.entityId ?? payload.metadata?.entityId ?? payload.metadata?.leadId ?? payload.metadata?.meetingId,
      actionUrl: payload.actionUrl,
      showBanner: payload.showBanner,
    }, transaction);
  }

  async deactivateActiveAssignments(Model, where, transaction) {
    await Model.update(
      { isActive: false, unassignedAt: new Date() },
      { where: { ...where, isActive: true }, transaction }
    );
  }

  async assignProperty(propertyId, payload, assignedBy) {
    return salesAssignmentService.assignProperty(propertyId, payload, assignedBy);
  }

  async getPropertyAssignmentHistory(propertyId) {
    return salesAssignmentService.getPropertyAssignmentHistory(propertyId);
  }

  async listPropertyAssignments(query = {}) {
    return salesAssignmentService.listPropertyAssignments(query);
  }

  async assignVenture(payload, assignedBy) {
    return salesAssignmentService.assignVenture(payload, assignedBy);
  }

  async listVentureAssignments(query = {}) {
    return salesAssignmentService.listVentureAssignments(query);
  }

  async assignArea(payload, assignedBy) {
    return salesAssignmentService.assignArea(payload, assignedBy);
  }

  async listAreaAssignments(query = {}) {
    return salesAssignmentService.listAreaAssignments(query);
  }

  async unassignArea(id, actorId) {
    return salesAssignmentService.unassignArea(id, actorId);
  }

  async getAssignedInventory(userId) {
    return salesAssignmentService.getAssignedInventory(userId);
  }

  async createCustomer(payload, actor) {
    const created = await userService.createUser({
      ...payload,
      role: ROLES.CUSTOMER,
      createdByRole: actor.role,
      customerNotes: payload.notes || payload.customerNotes || null,
    }, actor);

    const legacyCustomerFacade = require('./customer/legacyCustomerFacade');
    await legacyCustomerFacade.afterLegacyCustomerCreated(created, {
      actorUserId: actor.id,
      customerType: payload.customerType || 'BUYER',
      notes: payload.notes || payload.customerNotes || null,
    });

    return created;
  }

  async listCustomers(query = {}, actor = null) {
    return userService.listUsers(actor || { role: ROLES.ADMIN }, {
      ...query,
      role: ROLES.CUSTOMER,
    });
  }

  async assignCustomer(customerUserId, { assigneeUserId, notes }, assignedBy) {
    const customer = await User.findByPk(customerUserId);
    if (!customer || customer.role !== ROLES.CUSTOMER) throw new Error('CUSTOMER_NOT_FOUND');

    const assignee = await User.findByPk(assigneeUserId);
    if (!assignee || ![...SALES_ROLES, ROLES.CHANNEL_AGENT].includes(assignee.role)) {
      throw new Error('INVALID_ASSIGNEE');
    }

    const tx = await sequelize.transaction();
    try {
      await this.deactivateActiveAssignments(PartnerCustomerAssignment, { customerUserId }, tx);

      await entityAssignmentService.assign('CUSTOMER', customerUserId, assigneeUserId, assignedBy, tx);

      const record = await PartnerCustomerAssignment.create({
        customerUserId,
        assigneeUserId,
        assignedBy,
        notes: notes || null,
        isActive: true,
      }, { transaction: tx });

      await this.createNotification({
        type: 'CUSTOMER_ASSIGNED',
        recipientType: assignee.role,
        recipientId: assigneeUserId,
        title: 'New Customer Assigned',
        message: `Customer "${customer.name}" has been assigned to you.`,
        metadata: { customerUserId, assignmentId: record.id, entityType: 'CUSTOMER', entityId: customerUserId },
        createdBy: assignedBy,
      }, tx);

      await this.createNotification({
        type: 'CUSTOMER_ASSIGNED',
        recipientType: ROLES.CUSTOMER,
        recipientId: customerUserId,
        title: 'Sales Advisor Assigned',
        message: `${assignee.name} has been assigned as your sales advisor.`,
        metadata: { assigneeUserId, assignmentId: record.id, entityType: 'CUSTOMER', entityId: customerUserId },
        createdBy: assignedBy,
      }, tx);

      await tx.commit();
      return record;
    } catch (error) {
      await tx.rollback();
      throw error;
    }
  }

  async listCustomerAssignments(query = {}) {
    const where = { isActive: true };
    if (query.assigneeUserId) where.assigneeUserId = Number(query.assigneeUserId);

    return PartnerCustomerAssignment.findAll({
      where,
      include: [
        { model: User, as: 'customer', attributes: ['id', 'name', 'mobile', 'email', 'username', 'createdBy'] },
        { model: User, as: 'assignee', attributes: ASSIGNEE_ATTRS },
      ],
      order: [['assignedAt', 'DESC']],
    });
  }

  async createLead(payload, createdBy) {
    const tx = await sequelize.transaction();
    try {
      const leadCode = await this.generateCode('LEAD', PartnerLead, 'leadCode', tx);
      const lead = await PartnerLead.create({
        ...payload,
        leadCode,
        createdBy,
      }, { transaction: tx });

      if (lead.assigneeUserId) {
        const assignee = await User.findByPk(lead.assigneeUserId, { transaction: tx });
        if (assignee) {
          await this.createNotification({
            type: 'LEAD_ASSIGNED',
            recipientType: assignee.role,
            recipientId: lead.assigneeUserId,
            title: 'New Lead Assigned',
            message: `Lead "${lead.name}" has been assigned to you.`,
            metadata: { leadId: lead.id, entityType: 'LEAD', entityId: lead.id },
            createdBy,
          }, tx);
        }
      }

      await tx.commit();
      return lead;
    } catch (error) {
      await tx.rollback();
      throw error;
    }
  }

  async importLeads(leads = [], createdBy) {
    const created = [];
    for (const item of leads) {
      // eslint-disable-next-line no-await-in-loop
      const lead = await this.createLead(item, createdBy);
      created.push(lead);
    }
    return created;
  }

  async assignLead(leadId, { assigneeUserId }, assignedBy) {
    const lead = await PartnerLead.findByPk(leadId);
    if (!lead) throw new Error('LEAD_NOT_FOUND');

    const assignee = await User.findByPk(assigneeUserId);
    if (!assignee || !SALES_ROLES.includes(assignee.role)) throw new Error('INVALID_ASSIGNEE');

    const tx = await sequelize.transaction();
    try {
      await lead.update({ assigneeUserId }, { transaction: tx });

      await this.createNotification({
        type: 'LEAD_ASSIGNED',
        recipientType: assignee.role,
        recipientId: assigneeUserId,
        title: 'Lead Reassigned',
        message: `Lead "${lead.name}" has been assigned to you.`,
        metadata: { leadId: lead.id, entityType: 'LEAD', entityId: lead.id },
        createdBy: assignedBy,
      }, tx);

      await tx.commit();
      return lead;
    } catch (error) {
      await tx.rollback();
      throw error;
    }
  }

  async listLeads(query = {}) {
    const page = parseInt(query.page, 10) || 1;
    const pageSize = parseInt(query.pageSize, 10) || 20;
    const where = {};
    if (query.status) where.status = query.status;
    if (query.assigneeUserId) where.assigneeUserId = Number(query.assigneeUserId);
    if (query.search) {
      const term = `%${query.search}%`;
      where[Op.or] = [
        { name: { [Op.iLike]: term } },
        { mobile: { [Op.iLike]: term } },
        { email: { [Op.iLike]: term } },
        { leadCode: { [Op.iLike]: term } },
      ];
    }

    const { count, rows } = await PartnerLead.findAndCountAll({
      where,
      include: [
        { model: User, as: 'assignee', attributes: ASSIGNEE_ATTRS },
        { model: Property, as: 'property', attributes: ['id', 'propertyTitle', 'propertyCode'] },
      ],
      order: [['createdAt', 'DESC']],
      limit: pageSize,
      offset: (page - 1) * pageSize,
    });

    return {
      items: rows,
      meta: { total: count, page, pageSize, totalPages: Math.ceil(count / pageSize) || 1 },
    };
  }

  async getLeadById(id) {
    const lead = await PartnerLead.findByPk(id, {
      include: [
        { model: User, as: 'assignee', attributes: ASSIGNEE_ATTRS },
        { model: Property, as: 'property' },
        { model: PartnerFollowup, as: 'followups', separate: true, order: [['followUpDate', 'ASC'], ['createdAt', 'ASC']] },
      ],
    });
    if (!lead) throw new Error('LEAD_NOT_FOUND');
    return lead;
  }

  async updateLead(id, payload, updatedBy = null) {
    const lead = await PartnerLead.findByPk(id);
    if (!lead) throw new Error('LEAD_NOT_FOUND');
    if (payload.status && !LEAD_STATUSES.includes(payload.status)) {
      throw new Error('INVALID_LEAD_STATUS');
    }
    const previousStatus = lead.status;
    await lead.update(payload);

    if (payload.status && payload.status !== previousStatus && lead.assigneeUserId) {
      const assignee = await User.findByPk(lead.assigneeUserId);
      if (assignee) {
        await this.createNotification({
          type: 'LEAD_STATUS_UPDATED',
          recipientType: assignee.role,
          recipientId: lead.assigneeUserId,
          title: 'Lead Status Updated',
          message: `Lead "${lead.name}" status changed to ${payload.status}.`,
          metadata: { leadId: lead.id, entityType: 'LEAD', entityId: lead.id },
          createdBy: updatedBy,
        });
      }
    }

    return this.getLeadById(id);
  }

  async createFollowup(leadId, payload, createdBy) {
    const lead = await PartnerLead.findByPk(leadId);
    if (!lead) throw new Error('LEAD_NOT_FOUND');

    const tx = await sequelize.transaction();
    try {
      const followup = await PartnerFollowup.create({
        leadId,
        ...payload,
        createdBy,
      }, { transaction: tx });

      if (lead.assigneeUserId) {
        const assignee = await User.findByPk(lead.assigneeUserId, { transaction: tx });
        if (assignee) {
          await this.createNotification({
            type: 'FOLLOWUP_SCHEDULED',
            recipientType: assignee.role,
            recipientId: lead.assigneeUserId,
            title: 'Follow-up Scheduled',
            message: `Follow up scheduled for lead "${lead.name}" on ${payload.followUpDate}.`,
            metadata: { leadId, followupId: followup.id, entityType: 'LEAD', entityId: leadId },
            createdBy,
          }, tx);

          if (payload.reminderAt) {
            await this.createNotification({
              type: 'FOLLOWUP_REMINDER',
              recipientType: assignee.role,
              recipientId: lead.assigneeUserId,
              title: 'Follow Up Reminder',
              message: `Follow up scheduled for lead "${lead.name}" on ${payload.followUpDate}.`,
              metadata: { leadId, followupId: followup.id, entityType: 'LEAD', entityId: leadId },
              createdBy,
            }, tx);
          }
        }
      }

      await tx.commit();
      return followup;
    } catch (error) {
      await tx.rollback();
      throw error;
    }
  }

  async listFollowups(query = {}) {
    const where = {};
    if (query.leadId) where.leadId = Number(query.leadId);
    if (query.status) where.status = query.status;
    if (query.date) where.followUpDate = query.date;

    return PartnerFollowup.findAll({
      where,
      include: [{ model: PartnerLead, as: 'lead' }],
      order: [['followUpDate', 'DESC'], ['createdAt', 'DESC']],
    });
  }

  normalizeMeetingPayload(payload = {}) {
    return meetingManagementService.normalizePayload(payload);
  }

  async resolveMeetingAssigneeIds(payload = {}) {
    return meetingManagementService.resolveAssigneeIds(payload);
  }

  async notifyMeetingScheduled(meeting, createdBy, transaction) {
    return meetingManagementService.notifyMeetingScheduled(meeting, createdBy, transaction);
  }

  async createMeeting(payload, createdBy) {
    const result = await meetingManagementService.createMeeting(payload, createdBy);
    return {
      ...result.meeting.get({ plain: true }),
      participantCount: result.participantCount,
      whatsappLinks: result.whatsappLinks,
    };
  }

  async listMeetings(query = {}) {
    return meetingManagementService.listMeetings(query);
  }

  async updateMeeting(id, payload, updatedBy = null) {
    return meetingManagementService.updateMeeting(id, payload, updatedBy);
  }

  async listNotifications(query = {}, actor = null) {
    if (actor) {
      return appNotificationService.listNotifications(actor, query);
    }
    const where = {};
    if (query.recipientType) where.recipientType = query.recipientType;
    if (query.recipientId) where.recipientId = Number(query.recipientId);
    if (query.isRead !== undefined) where.isRead = query.isRead === 'true' || query.isRead === true;

    const page = parseInt(query.page, 10) || 1;
    const pageSize = parseInt(query.pageSize, 10) || 20;

    const { count, rows } = await PartnerNotification.findAndCountAll({
      where,
      order: [['createdAt', 'DESC']],
      limit: pageSize,
      offset: (page - 1) * pageSize,
    });

    const unreadCount = await PartnerNotification.count({
      where: { ...where, isRead: false },
    });

    return {
      items: rows.map((row) => appNotificationService.formatNotification(row)),
      unreadCount,
      meta: { total: count, page, pageSize, totalPages: Math.ceil(count / pageSize) || 1 },
    };
  }

  async markNotificationRead(id, actor = null) {
    if (actor) {
      return appNotificationService.markRead(actor, id);
    }
    const item = await PartnerNotification.findByPk(id);
    if (!item) throw new Error('NOTIFICATION_NOT_FOUND');
    await item.update({ isRead: true });
    return item;
  }

  async markAllNotificationsRead(recipientType, recipientId, actor = null) {
    if (actor) {
      return appNotificationService.markAllRead(actor);
    }
    await PartnerNotification.update(
      { isRead: true },
      { where: { recipientType, recipientId, isRead: false } }
    );
    return { success: true };
  }

  async getAdminDashboardStats() {
    const today = this.todayDateOnly();

    const [
      totalAbp,
      totalAbc,
      totalAbe,
      totalCustomers,
      assignedProperties,
      assignedVentures,
      assignedCustomers,
      openLeads,
      convertedLeads,
      todaysMeetings,
      todaysFollowUps,
    ] = await Promise.all([
      User.count({ where: { role: ROLES.AREA_BUSINESS_PARTNER } }),
      User.count({ where: { role: ROLES.AREA_BUSINESS_COORDINATOR } }),
      User.count({ where: { role: ROLES.AREA_BUSINESS_EXECUTIVE } }),
      User.count({ where: { role: ROLES.CUSTOMER } }),
      PartnerPropertyAssignment.count({ where: { isActive: true } }),
      PartnerVentureAssignment.count({ where: { isActive: true } }),
      PartnerCustomerAssignment.count({ where: { isActive: true } }),
      PartnerLead.count({ where: { status: { [Op.notIn]: ['CLOSED', 'REJECTED', 'BOOKED'] } } }),
      PartnerLead.count({ where: { status: { [Op.in]: ['BOOKED', 'CLOSED'] } } }),
      PartnerMeeting.count({ where: { meetingDate: today, status: 'UPCOMING' }, distinct: true, col: 'id' }),
      PartnerFollowup.count({ where: { followUpDate: today, status: 'PENDING' } }),
    ]);

    return {
      totalAreaBusinessPartners: totalAbp,
      totalAreaBusinessCoordinators: totalAbc,
      totalAreaBusinessExecutives: totalAbe,
      totalCustomers,
      assignedProperties,
      assignedVentures,
      assignedCustomers,
      openLeads,
      convertedLeads,
      todaysMeetings,
      todaysFollowUps,
    };
  }

  async getPartnerDashboard(user) {
    const ctx = this.resolveSalesContext(user);
    if (!ctx) throw new Error('SALES_USER_NOT_FOUND');

    const today = this.todayDateOnly();
    const userFilter = { assigneeUserId: ctx.userId };

    const inventory = await salesAssignmentService.getAssignedInventory(ctx.userId);

    const [
      assignedCustomers,
      assignedLeads,
      todaysMeetings,
      todaysFollowUps,
      notifications,
      onboardedCustomers,
      commissionSummary,
      plotMetrics,
    ] = await Promise.all([
      PartnerCustomerAssignment.count({ where: { ...userFilter, isActive: true } }),
      PartnerLead.count({
        where: {
          ...userFilter,
          status: { [Op.notIn]: ['CLOSED', 'REJECTED'] },
        },
      }),
      meetingManagementService.listMeetings({ assigneeUserId: ctx.userId, date: today, status: 'UPCOMING' }),
      PartnerFollowup.findAll({
        where: { followUpDate: today, status: 'PENDING' },
        include: [{
          model: PartnerLead,
          as: 'lead',
          where: userFilter,
          required: true,
        }],
        order: [['followUpTime', 'ASC']],
      }),
      this.listNotifications({ pageSize: 10 }, user),
      require('./salesCustomerService').getCustomerCounts(user),
      salesCommissionService.getUserCommissionSummary(ctx.userId),
      require('./salesPlotCrmService').getDashboardMetrics(user).catch(() => null),
    ]);

    const directReports = await User.findAll({
      where: { managerId: ctx.userId },
      attributes: ASSIGNEE_ATTRS,
    });

    const meetingIds = todaysMeetings.map((meeting) => meeting.id);
    const siteVisitRows = meetingIds.length
      ? await SiteVisitRequest.findAll({
        where: { partnerMeetingId: { [Op.in]: meetingIds }, deletedAt: null },
        attributes: ['id', 'partnerMeetingId', 'workflowStatus'],
      })
      : [];
    const siteVisitByMeetingId = Object.fromEntries(
      siteVisitRows.map((row) => [row.partnerMeetingId, row.get({ plain: true })])
    );
    const todaysMeetingsWithSiteVisits = todaysMeetings.map((meeting) => {
      const plain = meeting.get ? meeting.get({ plain: true }) : meeting;
      const siteVisit = siteVisitByMeetingId[plain.id];
      return {
        ...plain,
        siteVisitId: siteVisit?.id || null,
        siteVisitStatus: siteVisit?.workflowStatus || null,
      };
    });

    return {
      context: {
        ...ctx,
        partner: userService.formatUser(ctx.user),
        capabilities: salesAccessService.getCapabilities(user),
      },
      stats: {
        assignedAreas: inventory.counts.areas,
        assignedProperties: inventory.counts.properties,
        assignedVentures: inventory.counts.ventures,
        directProperties: inventory.counts.directProperties,
        directVentures: inventory.counts.directVentures,
        areaProperties: inventory.counts.areaProperties,
        areaVentures: inventory.counts.areaVentures,
        assignedCustomers,
        onboardedCustomers: onboardedCustomers.total,
        activeCustomers: onboardedCustomers.active,
        inactiveCustomers: onboardedCustomers.inactive,
        assignedLeads,
        todaysMeetings: todaysMeetings.length,
        todaysFollowUps: todaysFollowUps.length,
        teamMembers: directReports.length,
        revenue: commissionSummary.totalRevenue,
        commission: commissionSummary.totalCommission,
        activeReservations: plotMetrics?.stats?.activeReservations || 0,
        activeBookings: plotMetrics?.stats?.activeBookings || 0,
        pendingPayments: plotMetrics?.stats?.pendingPayments || 0,
        upcomingSiteVisits: plotMetrics?.stats?.upcomingSiteVisits || todaysMeetings.length,
        revenueGenerated: plotMetrics?.stats?.revenueGenerated || commissionSummary.totalRevenue || 0,
        monthlySalesTarget: plotMetrics?.stats?.monthlySalesTarget || 0,
        achievementPct: plotMetrics?.stats?.achievementPct || 0,
      },
      charts: plotMetrics?.charts || {
        reservationsByStatus: [],
        bookingsByMonth: [],
        revenueTrend: [],
        agentPerformance: [],
      },
      assignedAreas: inventory.areas,
      assignedInventory: inventory,
      teamMembers: directReports,
      todaysMeetings: todaysMeetingsWithSiteVisits,
      todaysFollowUps,
      notifications: notifications.items,
      unreadNotifications: notifications.unreadCount,
      commissionSummary,
    };
  }

  async getPerformance(query = {}) {
    return salesTeamPerformanceService.listPerformance({ role: ROLES.ADMIN }, query);
  }

  requireSalesContext(user) {
    const ctx = this.resolveSalesContext(user);
    if (!ctx) throw new Error('SALES_USER_NOT_FOUND');
    return ctx;
  }

  formatPropertyCard(property) {
    if (!property) return null;
    const data = property.get ? property.get({ plain: true }) : property;
    return {
      id: data.id,
      uuid: data.uuid,
      title: data.propertyTitle,
      location: [data.locality, data.city].filter(Boolean).join(', ') || data.city,
      price: data.price,
      type: data.propertyType || data.category,
      area: data.totalArea ? `${data.totalArea} ${data.unit || 'sq.ft'}` : null,
      status: data.status,
      image: data.thumbnail || data.bannerImage || null,
      description: data.shortDescription || data.description,
      venture: data.ventureName || null,
    };
  }

  formatLeadRow(lead) {
    const plain = lead.get ? lead.get({ plain: true }) : lead;
    return {
      id: plain.id,
      leadCode: plain.leadCode,
      name: plain.name,
      mobile: plain.mobile,
      email: plain.email,
      status: plain.status,
      source: plain.source,
      ventureName: plain.ventureName,
      propertyTitle: plain.property?.propertyTitle || plain.ventureName || '—',
      city: plain.remarks,
      createdAt: plain.createdAt,
    };
  }

  formatMeetingRow(meeting) {
    return meetingManagementService.formatMeetingRow(meeting);
  }

  async listPartnerProperties(user) {
    return salesAccessService.getAccessibleProperties(user);
  }

  async listPartnerVentures(user) {
    return salesAccessService.getAccessibleVentures(user);
  }

  async listPartnerAreas(user) {
    return salesAccessService.getAccessibleAreas(user);
  }

  async getPartnerPerformanceSummary(user) {
    return salesAccessService.getAccessiblePerformance(user);
  }

  async listPartnerCustomers(user) {
    return salesAccessService.getAccessibleCustomers(user);
  }

  async listPartnerLeads(user, query = {}) {
    const result = await salesAccessService.getAccessibleLeads(user, query);
    return result;
  }

  async listPartnerMeetings(user, query = {}) {
    return salesAccessService.getAccessibleMeetings(user, query);
  }

  async createPartnerMeeting(user, payload) {
    const ctx = this.requireSalesContext(user);
    const result = await meetingManagementService.createMeeting({
      ...payload,
      assigneeUserId: ctx.userId,
      meetingType: payload.meetingType || 'SITE_VISIT',
      status: payload.status || 'UPCOMING',
    }, ctx.userId);
    return {
      ...meetingManagementService.formatMeetingRow(result.meeting),
      whatsappLinks: result.whatsappLinks,
    };
  }

  async listPartnerTeam(user, teamViewKey = null) {
    return salesAccessService.getAccessibleTeam(user, teamViewKey);
  }

  async listPartnerBookings(user, query = {}) {
    return salesAccessService.getAccessibleBookings(user, query);
  }

  async getPartnerBookingDetail(user, bookingKey) {
    return salesAccessService.getPartnerBookingDetail(user, bookingKey);
  }

  async listPartnerFollowUps(user, query = {}) {
    return salesAccessService.getAccessibleFollowUps(user, query);
  }

  async listPartnerPayments(user) {
    return salesAccessService.getAccessiblePayments(user);
  }

  getPartnerCapabilities(user) {
    return salesAccessService.getCapabilities(user);
  }

  async listPartnerNotifications(user, query = {}) {
    this.requireSalesContext(user);
    return this.listNotifications(query, user);
  }

  async markPartnerNotificationRead(user, id) {
    this.requireSalesContext(user);
    return this.markNotificationRead(id, user);
  }

  async markAllPartnerNotificationsRead(user) {
    this.requireSalesContext(user);
    return this.markAllNotificationsRead(null, null, user);
  }
}

module.exports = new SalesCrmService();
