'use strict';

const { Op } = require('sequelize');
const {
  User,
  PartnerLead,
  PartnerFollowup,
  PartnerMeeting,
  PlotReservation,
  Booking,
  SalesCommissionTransaction,
} = require('../models');
const { ROLES } = require('../constants/hierarchy');
const userService = require('./userService');
const salesCustomerService = require('./salesCustomerService');
const salesCrmService = require('./salesCrmService');
const salesCommissionService = require('./salesCommissionService');
const meetingManagementService = require('./meetingManagementService');
const reservationService = require('./plotSalesEngine/reservationService');
const bookingService = require('./plotSalesEngine/bookingService');
const appNotificationService = require('./appNotificationService');
const { RESERVATION_STATUS } = require('./plotSalesEngine/constants');

function roundMoney(value) {
  return Number(Number(value || 0).toFixed(2));
}

function monthKey(date) {
  const d = new Date(date);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

class AgentPortalService {
  assertAgent(user) {
    if (!user || user.role !== ROLES.CHANNEL_AGENT) {
      const error = new Error('AGENT_NOT_FOUND');
      error.status = 403;
      throw error;
    }
    if (user.status === 'PENDING') {
      const error = new Error('ACCOUNT_PENDING_APPROVAL');
      error.status = 403;
      throw error;
    }
    return user;
  }

  async register({
    name,
    mobile,
    email,
    agencyName,
    city,
    gstNumber,
    panNumber,
    reraNumber,
    message,
  } = {}) {
    const normalizedMobile = userService.normalizeMobile(mobile);
    if (!name?.trim() || !normalizedMobile) {
      const error = new Error('Name and mobile are required');
      error.status = 400;
      throw error;
    }

    const existing = await User.findOne({
      where: {
        role: ROLES.CHANNEL_AGENT,
        [Op.or]: [
          { mobile: normalizedMobile },
          ...(email ? [{ email: String(email).trim().toLowerCase() }] : []),
        ],
      },
    });
    if (existing) {
      const error = new Error('AGENT_ALREADY_EXISTS');
      error.status = 409;
      throw error;
    }

    const admin = await User.findOne({
      where: { role: ROLES.ADMIN, status: 'ACTIVE' },
      order: [['id', 'ASC']],
    });
    if (!admin) {
      const error = new Error('SYSTEM_ADMIN_NOT_FOUND');
      error.status = 503;
      throw error;
    }

    const tempPassword = userService.generateTempPassword();
    const created = await userService.createUser({
      name: name.trim(),
      mobile: normalizedMobile,
      email: email || null,
      city: city || null,
      role: ROLES.CHANNEL_AGENT,
      password: tempPassword,
      status: 'PENDING',
      createdByRole: 'WEBSITE',
      agencyName: agencyName || null,
      gstNumber: gstNumber || null,
      panNumber: panNumber || null,
      reraNumber: reraNumber || null,
      customerNotes: message || 'Registered via agent portal. Awaiting admin approval.',
      mustChangePassword: true,
    }, admin);

    try {
      await appNotificationService.notifyAdmins({
        eventType: 'AGENT_REGISTERED',
        senderUserId: admin.id,
        title: 'New Agent Registration',
        message: `${created.name} registered as a channel agent and awaits approval.`,
        level: 'INFO',
        priority: 'HIGH',
        entityType: 'USER',
        entityId: created.id,
      });
    } catch {
      // Non-blocking
    }

    return {
      id: created.id,
      name: created.name,
      username: created.username,
      mobile: created.mobile,
      status: 'PENDING',
      message: 'Registration submitted. An administrator must approve your account before you can log in.',
    };
  }

  async forgotPassword({ mobile, email } = {}) {
    const normalizedMobile = userService.normalizeMobile(mobile);
    let user = null;
    if (normalizedMobile) {
      user = await User.findOne({
        where: { role: ROLES.CHANNEL_AGENT, mobile: normalizedMobile },
      });
    }
    if (!user && email) {
      user = await User.findOne({
        where: { role: ROLES.CHANNEL_AGENT, email: String(email).trim().toLowerCase() },
      });
    }

    if (!user || user.status !== 'ACTIVE') {
      return {
        sent: false,
        message: 'If an approved agent account exists, a temporary password has been issued.',
      };
    }

    const admin = await User.findOne({
      where: { role: ROLES.ADMIN, status: 'ACTIVE' },
      order: [['id', 'ASC']],
    });
    const result = await userService.resetPassword(user.id, admin || user, { forceChange: true });
    return {
      sent: true,
      message: 'A temporary password has been issued. Please sign in and change it immediately.',
      temporaryPassword: result?.credentials?.temporaryPassword || null,
      username: user.username,
    };
  }

  async approveAgent(agentId, adminUser) {
    if (!adminUser || adminUser.role !== ROLES.ADMIN) {
      const error = new Error('FORBIDDEN');
      error.status = 403;
      throw error;
    }
    const agent = await User.findByPk(agentId);
    if (!agent || agent.role !== ROLES.CHANNEL_AGENT) {
      const error = new Error('AGENT_NOT_FOUND');
      error.status = 404;
      throw error;
    }

    await agent.update({
      status: 'ACTIVE',
      agentApprovedAt: new Date(),
      agentApprovedBy: adminUser.id,
      mustChangePassword: true,
    });

    const reset = await userService.resetPassword(agent.id, adminUser, { forceChange: true });

    try {
      await appNotificationService.notify({
        eventType: 'AGENT_APPROVED',
        recipientUserId: agent.id,
        recipientRole: ROLES.CHANNEL_AGENT,
        senderUserId: adminUser.id,
        title: 'Agent Account Approved',
        message: 'Your channel agent account has been approved. Please log in and set your password.',
        level: 'SUCCESS',
        priority: 'HIGH',
        entityType: 'USER',
        entityId: agent.id,
      });
    } catch {
      // Non-blocking
    }

    return {
      user: userService.formatUser(agent),
      credentials: reset?.credentials || null,
    };
  }

  async listPendingAgents() {
    const rows = await User.findAll({
      where: { role: ROLES.CHANNEL_AGENT, status: 'PENDING' },
      order: [['createdAt', 'DESC']],
    });
    return rows.map((row) => userService.formatUser(row));
  }

  async getDashboard(user) {
    this.assertAgent(user);
    const filter = { assigneeUserId: user.id };
    const [
      customers,
      leads,
      reservations,
      bookings,
      pendingPayments,
      commissionSummary,
      commissionRows,
      notifications,
      bookingRows,
    ] = await Promise.all([
      salesCustomerService.getCustomerCounts(user).catch(() => ({ total: 0 })),
      PartnerLead.count({
        where: { ...filter, status: { [Op.notIn]: ['CLOSED', 'REJECTED'] } },
      }),
      PlotReservation.count({
        where: {
          ...filter,
          status: {
            [Op.in]: [
              RESERVATION_STATUS.PENDING_APPROVAL,
              RESERVATION_STATUS.ACTIVE,
              RESERVATION_STATUS.APPROVED,
            ],
          },
        },
      }),
      Booking.count({
        where: {
          ...filter,
          entityType: 'PLOT',
          status: { [Op.notIn]: ['CANCELLED', 'EXPIRED'] },
        },
      }),
      Booking.count({
        where: {
          ...filter,
          entityType: 'PLOT',
          remainingBalance: { [Op.gt]: 0 },
          status: { [Op.notIn]: ['CANCELLED', 'EXPIRED'] },
        },
      }),
      salesCommissionService.getUserCommissionSummary(user.id),
      SalesCommissionTransaction.findAll({
        where: { userId: user.id },
        order: [['createdAt', 'DESC']],
        limit: 200,
      }),
      appNotificationService.listNotifications(user, { limit: 10 }),
      Booking.findAll({
        where: { ...filter, entityType: 'PLOT' },
        attributes: ['createdAt', 'totalPaid', 'propertyPrice'],
        order: [['createdAt', 'DESC']],
        limit: 200,
      }),
    ]);

    const paidCommission = commissionRows
      .filter((row) => ['PAID', 'RELEASED'].includes(row.status))
      .reduce((sum, row) => sum + Number(row.calculatedAmount || 0), 0);
    const pendingCommission = Math.max(
      0,
      roundMoney((commissionSummary.totalCommission || 0) - paidCommission)
    );

    const bookingsByMonth = {};
    const revenueTrend = {};
    const commissionTrend = {};
    bookingRows.forEach((row) => {
      const key = monthKey(row.createdAt);
      bookingsByMonth[key] = (bookingsByMonth[key] || 0) + 1;
      revenueTrend[key] = roundMoney((revenueTrend[key] || 0) + Number(row.totalPaid || 0));
    });
    commissionRows.forEach((row) => {
      const key = monthKey(row.createdAt || row.verifiedAt);
      commissionTrend[key] = roundMoney((commissionTrend[key] || 0) + Number(row.calculatedAmount || 0));
    });

    return {
      user: userService.formatUser(user),
      stats: {
        totalCustomers: customers.total || 0,
        activeLeads: leads,
        activeReservations: reservations,
        bookings,
        pendingPayments,
        totalCommission: roundMoney(commissionSummary.totalCommission || 0),
        paidCommission: roundMoney(paidCommission),
        pendingCommission,
        revenueGenerated: roundMoney(commissionSummary.totalRevenue || 0),
      },
      charts: {
        monthlyBookings: Object.entries(bookingsByMonth)
          .sort(([a], [b]) => a.localeCompare(b))
          .slice(-6)
          .map(([month, count]) => ({ month, count })),
        revenueGenerated: Object.entries(revenueTrend)
          .sort(([a], [b]) => a.localeCompare(b))
          .slice(-6)
          .map(([month, amount]) => ({ month, amount })),
        commissionTrend: Object.entries(commissionTrend)
          .sort(([a], [b]) => a.localeCompare(b))
          .slice(-6)
          .map(([month, amount]) => ({ month, amount })),
      },
      notifications: notifications.items || [],
      unreadNotifications: notifications.unreadCount || 0,
    };
  }

  async listCustomers(user, query = {}) {
    this.assertAgent(user);
    return salesCustomerService.listCustomers(user, query);
  }

  async createCustomer(user, payload = {}) {
    this.assertAgent(user);
    const customer = await salesCustomerService.createCustomer(user, payload);
    if (payload.ventureName || payload.plotRef || payload.layoutRef) {
      await salesCrmService.createLead({
        name: customer.name,
        mobile: customer.mobile,
        email: customer.email,
        source: 'CHANNEL_AGENT',
        status: 'NEW',
        budget: payload.budget || null,
        ventureRef: payload.ventureRef || null,
        ventureName: payload.ventureName || null,
        layoutRef: payload.layoutRef || null,
        layoutName: payload.layoutName || null,
        plotRef: payload.plotRef || null,
        plotNumber: payload.plotNumber || null,
        customerUserId: customer.id,
        assigneeUserId: user.id,
        remarks: payload.notes || null,
      }, user.id).catch(() => null);
    }
    return customer;
  }

  async getCustomer(user, customerId) {
    this.assertAgent(user);
    return salesCustomerService.getCustomerProfile(user, customerId);
  }

  async listLeads(user, query = {}) {
    this.assertAgent(user);
    const page = parseInt(query.page, 10) || 1;
    const pageSize = parseInt(query.pageSize || query.limit, 10) || 50;
    const where = { assigneeUserId: user.id };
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
      order: [['createdAt', 'DESC']],
      limit: pageSize,
      offset: (page - 1) * pageSize,
    });

    return {
      items: rows.map((row) => {
        const plain = row.get({ plain: true });
        return {
          id: plain.id,
          leadCode: plain.leadCode,
          name: plain.name,
          mobile: plain.mobile,
          email: plain.email,
          status: plain.status,
          budget: plain.budget != null ? Number(plain.budget) : null,
          interestedVenture: plain.ventureName || '—',
          interestedLayout: plain.layoutName || plain.layoutRef || '—',
          interestedPlot: plain.plotNumber || plain.plotRef || '—',
          ventureRef: plain.ventureRef,
          layoutRef: plain.layoutRef,
          plotRef: plain.plotRef,
          customerUserId: plain.customerUserId,
          createdAt: plain.createdAt,
        };
      }),
      meta: { total: count, page, pageSize, totalPages: Math.ceil(count / pageSize) || 1 },
    };
  }

  async createReservation(user, payload = {}) {
    this.assertAgent(user);
    return reservationService.createReservation(
      {
        ...payload,
        source: 'SALES_CRM',
        assigneeUserId: user.id,
        autoApprove: payload.autoApprove === true,
        metadata: {
          ...(payload.metadata || {}),
          channelAgentId: user.id,
        },
      },
      user
    );
  }

  async listReservations(user, query = {}) {
    this.assertAgent(user);
    return reservationService.list({
      ...query,
      assigneeUserId: user.id,
    });
  }

  async requestReservationExtension(user, reservationId, payload = {}) {
    this.assertAgent(user);
    const reservation = await PlotReservation.findByPk(reservationId);
    if (!reservation || reservation.assigneeUserId !== user.id) {
      const error = new Error('FORBIDDEN');
      error.status = 403;
      throw error;
    }
    return reservationService.extendReservation(
      reservationId,
      { days: payload.days || 7, expiryDate: payload.expiryDate },
      user
    );
  }

  async continueBooking(user, reservationId, payload = {}) {
    this.assertAgent(user);
    const reservation = await PlotReservation.findByPk(reservationId);
    if (!reservation || reservation.assigneeUserId !== user.id) {
      const error = new Error('FORBIDDEN');
      error.status = 403;
      throw error;
    }
    return bookingService.convertReservationToBooking(reservationId, payload, user);
  }

  async listBookings(user, query = {}) {
    this.assertAgent(user);
    return bookingService.listPlotBookings({
      ...query,
      assigneeUserId: user.id,
    });
  }

  async getCommissions(user) {
    this.assertAgent(user);
    const summary = await salesCommissionService.getUserCommissionSummary(user.id);
    const rows = await SalesCommissionTransaction.findAll({
      where: { userId: user.id },
      order: [['createdAt', 'DESC']],
      limit: 200,
    });

    const items = rows.map((row) => {
      const plain = row.get({ plain: true });
      return {
        id: plain.id,
        bookingId: plain.bookingId,
        bookingNumber: plain.booking?.bookingNumber || plain.bookingId,
        commissionPercent: plain.commissionType === 'PERCENTAGE' ? Number(plain.commissionValue) : null,
        commissionAmount: roundMoney(plain.calculatedAmount),
        paymentStatus: plain.status,
        paymentDate: plain.verifiedAt || plain.createdAt,
        invoiceNumber: `INV-COM-${plain.id}`,
        commissionType: plain.commissionType,
        baseAmount: roundMoney(plain.baseAmount),
      };
    });

    const paid = items
      .filter((item) => ['PAID', 'RELEASED'].includes(item.paymentStatus))
      .reduce((sum, item) => sum + item.commissionAmount, 0);
    const total = roundMoney(summary.totalCommission || 0);

    return {
      summary: {
        totalEarned: total,
        paid: roundMoney(paid),
        pending: roundMoney(Math.max(0, total - paid)),
        transactionCount: items.length,
      },
      items,
      statement: {
        generatedAt: new Date().toISOString(),
        agentName: user.name,
        agencyName: user.agencyName || null,
        lines: items,
      },
    };
  }

  async listDocuments(user) {
    this.assertAgent(user);
    const { CompanyVenture } = require('../models');
    const rows = await CompanyVenture.findAll({
      where: { isActive: true },
      order: [['name', 'ASC']],
      limit: 100,
    });

    const items = [];
    rows.forEach((row) => {
      const plain = row.get({ plain: true });
      const meta = plain.metadata || {};
      const push = (type, title, url, category) => {
        if (!url) return;
        items.push({
          id: `${plain.refId}-${type}-${items.length}`,
          title,
          type,
          category,
          ventureName: plain.name,
          ventureRef: plain.refId,
          url,
        });
      };

      push('brochure', `${plain.name} Brochure`, meta.brochure, 'Brochures');
      push('layout', `${plain.name} Layout Plan`, meta.layoutPlan, 'Layout Plans');
      push('master', `${plain.name} Master Plan`, meta.masterPlan, 'Layout Plans');
      push('price', `${plain.name} Price List`, meta.priceList, 'Price Lists');
      if (Array.isArray(meta.documents)) {
        meta.documents.forEach((doc, index) => {
          push(
            doc.type || 'document',
            doc.name || doc.title || `Document ${index + 1}`,
            doc.url || doc.href,
            doc.category || 'Project Documents'
          );
        });
      }
      if (Array.isArray(meta.marketingMaterial)) {
        meta.marketingMaterial.forEach((doc, index) => {
          push('marketing', doc.name || `Marketing ${index + 1}`, doc.url, 'Marketing Material');
        });
      }
    });

    return { items };
  }

  async listSiteVisits(user, query = {}) {
    this.assertAgent(user);
    const where = {
      assigneeUserId: user.id,
      meetingType: query.meetingType || 'SITE_VISIT',
    };
    if (query.status) where.status = query.status;
    if (query.date) where.meetingDate = query.date;
    const rows = await PartnerMeeting.findAll({
      where,
      order: [['meetingDate', 'ASC'], ['meetingTime', 'ASC']],
    });
    return rows.map((meeting) => meetingManagementService.formatMeetingRow(meeting));
  }

  async scheduleSiteVisit(user, payload = {}) {
    this.assertAgent(user);
    const title = payload.title
      || (payload.customerName ? `Site visit — ${payload.customerName}` : 'Site Visit');
    const remarks = [
      payload.notes,
      payload.remarks,
      payload.customerName ? `Customer: ${payload.customerName}` : null,
      payload.customerMobile ? `Mobile: ${payload.customerMobile}` : null,
    ].filter(Boolean).join('\n') || null;

    const result = await meetingManagementService.createMeeting({
      title,
      meetingDate: payload.meetingDate,
      meetingTime: payload.meetingTime,
      meetingType: payload.meetingType || 'SITE_VISIT',
      status: payload.status || 'UPCOMING',
      assigneeUserId: user.id,
      customerUserId: payload.customerUserId || null,
      ventureRef: payload.ventureRef || null,
      ventureName: payload.ventureName || null,
      location: payload.location || null,
      remarks,
      agenda: payload.agenda || remarks,
    }, user.id);
    return {
      ...meetingManagementService.formatMeetingRow(result.meeting),
      whatsappLinks: result.whatsappLinks,
    };
  }

  async cancelSiteVisit(user, meetingId, reason = 'Cancelled by agent') {
    this.assertAgent(user);
    const meeting = await PartnerMeeting.findByPk(meetingId);
    if (!meeting || meeting.assigneeUserId !== user.id) {
      const error = new Error('FORBIDDEN');
      error.status = 403;
      throw error;
    }
    if (typeof meetingManagementService.cancelMeeting === 'function') {
      const cancelled = await meetingManagementService.cancelMeeting(meetingId, user.id, reason);
      return meetingManagementService.formatMeetingRow(cancelled);
    }
    await meeting.update({ status: 'CANCELLED', notes: reason });
    return meetingManagementService.formatMeetingRow(meeting);
  }

  async listNotifications(user, query = {}) {
    this.assertAgent(user);
    return appNotificationService.listNotifications(user, query);
  }

  async markNotificationRead(user, id) {
    this.assertAgent(user);
    return appNotificationService.markRead(user, id);
  }

  async markAllNotificationsRead(user) {
    this.assertAgent(user);
    return appNotificationService.markAllRead(user);
  }
}

module.exports = new AgentPortalService();
