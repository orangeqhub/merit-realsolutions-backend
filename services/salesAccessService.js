'use strict';

const { Op } = require('sequelize');
const {
  User,
  Property,
  PartnerLead,
  PartnerFollowup,
  PartnerCustomerAssignment,
  Booking,
} = require('../models');
const { SALES_ROLES, ROLE_LABELS } = require('../constants/hierarchy');
const { getSalesCapabilities, resolveTeamView } = require('../constants/salesCapabilities');
const salesAssignmentService = require('./salesAssignmentService');
const salesCommissionService = require('./salesCommissionService');
const meetingManagementService = require('./meetingManagementService');
const appNotificationService = require('./appNotificationService');
const salesTeamPerformanceService = require('./salesTeamPerformanceService');
const userService = require('./userService');
const { ROLES } = require('../constants/hierarchy');

const ASSIGNEE_ATTRS = ['id', 'name', 'employeeCode', 'role', 'username', 'mobile'];

function formatLeadRow(lead) {
  const plain = lead.get ? lead.get({ plain: true }) : lead;
  return {
    id: plain.id,
    leadCode: plain.leadCode,
    name: plain.name,
    mobile: plain.mobile,
    email: plain.email,
    status: plain.status,
    source: plain.source,
    budget: plain.budget != null ? Number(plain.budget) : null,
    ventureRef: plain.ventureRef,
    ventureName: plain.ventureName,
    layoutRef: plain.layoutRef,
    layoutName: plain.layoutName,
    plotRef: plain.plotRef,
    plotNumber: plain.plotNumber,
    interestedVenture: plain.ventureName || plain.property?.propertyTitle || '—',
    interestedLayout: plain.layoutName || plain.layoutRef || '—',
    interestedPlot: plain.plotNumber || plain.plotRef || '—',
    propertyTitle: plain.property?.propertyTitle || plain.ventureName || '—',
    assigneeUserId: plain.assigneeUserId,
    assigneeName: plain.assignee?.name || null,
    assignedDate: plain.createdAt,
    city: plain.remarks,
    createdAt: plain.createdAt,
  };
}

function formatMeetingRow(meeting) {
  return meetingManagementService.formatMeetingRow(meeting);
}

class SalesAccessService {
  resolveContext(user) {
    if (!user || !SALES_ROLES.includes(user.role)) return null;
    return {
      userId: user.id,
      role: user.role,
      roleLabel: ROLE_LABELS[user.role] || user.role,
      user,
      capabilities: getSalesCapabilities(user.role),
    };
  }

  requireContext(user) {
    const ctx = this.resolveContext(user);
    if (!ctx) throw new Error('SALES_USER_NOT_FOUND');
    return ctx;
  }

  getCapabilities(user) {
    const ctx = this.requireContext(user);
    return {
      role: ctx.role,
      roleLabel: ctx.roleLabel,
      nav: ctx.capabilities.nav,
      teamViews: ctx.capabilities.teamViews,
      permissions: ctx.capabilities.permissions,
    };
  }

  async getAccessibleInventory(user) {
    const ctx = this.requireContext(user);
    return salesAssignmentService.getAssignedInventory(ctx.userId);
  }

  async getAccessibleProperties(user) {
    const inventory = await this.getAccessibleInventory(user);
    return inventory.properties;
  }

  async getAccessibleVentures(user) {
    const inventory = await this.getAccessibleInventory(user);
    return inventory.ventures;
  }

  async getAccessibleAreas(user) {
    const inventory = await this.getAccessibleInventory(user);
    return inventory.areas;
  }

  async getAccessibleLayouts(user) {
    return [];
  }

  async getAccessiblePlots(user) {
    return [];
  }

  async getAccessibleCustomers(user) {
    const ctx = this.requireContext(user);
    const rows = await PartnerCustomerAssignment.findAll({
      where: { isActive: true, assigneeUserId: ctx.userId },
      include: [
        { model: User, as: 'customer', attributes: ['id', 'name', 'mobile', 'email', 'username', 'createdBy'] },
        { model: User, as: 'assignee', attributes: ASSIGNEE_ATTRS },
      ],
      order: [['assignedAt', 'DESC']],
    });

    return rows.map((row) => {
      const plain = row.get ? row.get({ plain: true }) : row;
      const customer = plain.customer || {};
      return {
        id: customer.id,
        name: customer.name,
        mobile: customer.mobile,
        email: customer.email,
        city: customer.city || '—',
        status: 'Active',
        interestedProperty: plain.notes || '—',
        lastFollowUp: plain.assignedAt ? new Date(plain.assignedAt).toLocaleDateString('en-IN') : '—',
        photo: `https://ui-avatars.com/api/?name=${encodeURIComponent(customer.name || 'C')}&background=1a2744&color=fff`,
      };
    });
  }

  async getAccessibleLeads(user, query = {}) {
    const ctx = this.requireContext(user);
    const page = parseInt(query.page, 10) || 1;
    const pageSize = parseInt(query.pageSize, 10) || 100;
    const where = { assigneeUserId: ctx.userId };
    if (query.status) where.status = query.status;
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
      items: rows.map((lead) => formatLeadRow(lead)),
      meta: { total: count, page, pageSize, totalPages: Math.ceil(count / pageSize) || 1 },
    };
  }

  async getAccessibleMeetings(user, query = {}) {
    const ctx = this.requireContext(user);
    const rows = await meetingManagementService.listMeetings({
      ...query,
      assigneeUserId: ctx.userId,
    });
    return rows.map((meeting) => formatMeetingRow(meeting));
  }

  async getAccessibleBookings(user, query = {}) {
    const ctx = this.requireContext(user);
    const page = parseInt(query.page, 10) || 1;
    const pageSize = parseInt(query.limit || query.pageSize, 10) || 10;
    const where = {
      assigneeUserId: ctx.userId,
      status: { [Op.in]: ['BOOKED', 'CLOSED'] },
    };
    if (query.status) where.status = query.status;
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
      order: [['updatedAt', 'DESC']],
      limit: pageSize,
      offset: (page - 1) * pageSize,
    });

    return {
      items: rows.map((lead) => formatLeadRow(lead)),
      meta: { total: count, page, pageSize, totalPages: Math.ceil(count / pageSize) || 1 },
    };
  }

  async getPartnerBookingDetail(user, bookingKey) {
    const ctx = this.requireContext(user);
    const paymentEligibilityService = require('./paymentEligibilityService');
    const financialSummaryService = require('./financialSummaryService');
    const booking = await paymentEligibilityService.resolveBooking(bookingKey);
    if (!booking) throw new Error('BOOKING_NOT_FOUND');

    const plain = booking.get ? booking.get({ plain: true }) : booking;
    const canAccess = plain.assigneeUserId === ctx.userId;
    let allowed = canAccess;
    if (!allowed && plain.customerUserId) {
      const assignment = await PartnerCustomerAssignment.findOne({
        where: {
          customerUserId: plain.customerUserId,
          assigneeUserId: ctx.userId,
          isActive: true,
        },
        attributes: ['id'],
      });
      allowed = !!assignment;
    }
    if (!allowed) throw new Error('ACCESS_DENIED');

    return financialSummaryService.forBooking(plain.id);
  }

  async getAccessibleFollowUps(user, query = {}) {
    const ctx = this.requireContext(user);
    const page = parseInt(query.page, 10) || 1;
    const pageSize = parseInt(query.limit || query.pageSize, 10) || 10;
    const leadWhere = { assigneeUserId: ctx.userId };
    if (query.search) {
      const term = `%${query.search}%`;
      leadWhere[Op.or] = [
        { name: { [Op.iLike]: term } },
        { leadCode: { [Op.iLike]: term } },
        { ventureName: { [Op.iLike]: term } },
      ];
    }

    const where = {};
    if (query.status) where.status = query.status;
    if (query.date) where.followUpDate = query.date;

    const { count, rows } = await PartnerFollowup.findAndCountAll({
      where,
      include: [{
        model: PartnerLead,
        as: 'lead',
        where: leadWhere,
        required: true,
        include: [{ model: Property, as: 'property', attributes: ['id', 'propertyTitle'] }],
      }],
      order: [['followUpDate', 'DESC'], ['createdAt', 'DESC']],
      limit: pageSize,
      offset: (page - 1) * pageSize,
    });

    return {
      items: rows.map((row) => {
        const plain = row.get ? row.get({ plain: true }) : row;
        return {
          id: plain.id,
          leadId: plain.leadId,
          leadName: plain.lead?.name || '—',
          leadCode: plain.lead?.leadCode || '—',
          followUpDate: plain.followUpDate,
          followUpTime: plain.followUpTime,
          status: plain.status,
          notes: plain.notes,
          propertyTitle: plain.lead?.property?.propertyTitle || plain.lead?.ventureName || '—',
          channel: plain.channel || 'CALL',
          reminderAt: plain.reminderAt,
          createdAt: plain.createdAt,
        };
      }),
      meta: { total: count, page, pageSize, totalPages: Math.ceil(count / pageSize) || 1 },
    };
  }

  async getAccessiblePayments(user) {
    const ctx = this.requireContext(user);
    const summary = await salesCommissionService.getUserCommissionSummary(ctx.userId);
    return {
      summary,
      items: [],
    };
  }

  async getAccessibleNotifications(user, query = {}) {
    this.requireContext(user);
    return appNotificationService.listNotifications(user, query);
  }

  async getAccessibleTeam(user, teamViewKey = null) {
    const ctx = this.requireContext(user);
    const teamView = resolveTeamView(ctx.role, teamViewKey);
    const where = { managerId: ctx.userId, status: 'ACTIVE' };

    if (teamView?.roles?.length) {
      where.role = { [Op.in]: teamView.roles };
    } else if (teamViewKey) {
      return [];
    }

    const rows = await User.findAll({
      where,
      attributes: ASSIGNEE_ATTRS,
      order: [['name', 'ASC']],
    });
    return rows.map((row) => userService.formatUser(row));
  }

  async getAccessiblePerformance(user) {
    const ctx = this.requireContext(user);
    const [performance] = await salesTeamPerformanceService.listPerformance(
      { role: ROLES.ADMIN },
      { assigneeUserId: ctx.userId }
    );
    const commissionSummary = await salesCommissionService.getUserCommissionSummary(ctx.userId);
    return {
      ...(performance || {
        assignedCustomers: 0,
        leadsContacted: 0,
        interestedLeads: 0,
        siteVisits: 0,
        bookings: 0,
        conversionRate: 0,
        averageResponseTime: null,
      }),
      revenue: commissionSummary.totalRevenue,
      commission: commissionSummary.totalCommission,
    };
  }
}

module.exports = new SalesAccessService();
