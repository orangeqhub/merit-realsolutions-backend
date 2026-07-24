'use strict';

const { Op } = require('sequelize');
const {
  PlotReservation,
  Booking,
  PartnerLead,
  PartnerFollowup,
  PartnerMeeting,
  SiteVisitRequest,
  User,
} = require('../models');
const reservationService = require('./plotSalesEngine/reservationService');
const bookingService = require('./plotSalesEngine/bookingService');
const paymentService = require('./plotSalesEngine/paymentService');
const timelineService = require('./plotSalesEngine/timelineService');
const salesCrmService = require('./salesCrmService');
const salesCommissionService = require('./salesCommissionService');
const { ROLES, SALES_ROLES } = require('../constants/hierarchy');
const { RESERVATION_STATUS } = require('./plotSalesEngine/constants');

function roundMoney(value) {
  return Number(Number(value || 0).toFixed(2));
}

function monthKey(date) {
  const d = new Date(date);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

class SalesPlotCrmService {
  requireSalesUser(user) {
    if (!user || !SALES_ROLES.includes(user.role)) {
      const error = new Error('SALES_USER_NOT_FOUND');
      error.status = 403;
      throw error;
    }
    return user;
  }

  isAdmin(user) {
    return user?.role === ROLES.ADMIN;
  }

  assigneeFilter(user) {
    if (this.isAdmin(user)) return {};
    return { assigneeUserId: user.id };
  }

  async assertLeadAccess(user, leadId) {
    this.requireSalesUser(user);
    const lead = await PartnerLead.findByPk(leadId);
    if (!lead) {
      const error = new Error('LEAD_NOT_FOUND');
      error.status = 404;
      throw error;
    }
    if (!this.isAdmin(user) && lead.assigneeUserId !== user.id) {
      const error = new Error('FORBIDDEN');
      error.status = 403;
      throw error;
    }
    return lead;
  }

  async assertReservationAccess(user, reservationId) {
    this.requireSalesUser(user);
    const reservation = await PlotReservation.findByPk(reservationId);
    if (!reservation) {
      const error = new Error('RESERVATION_NOT_FOUND');
      error.status = 404;
      throw error;
    }
    if (!this.isAdmin(user) && reservation.assigneeUserId !== user.id) {
      const error = new Error('FORBIDDEN');
      error.status = 403;
      throw error;
    }
    return reservation;
  }

  async assertBookingAccess(user, bookingId) {
    this.requireSalesUser(user);
    const booking = await Booking.findByPk(bookingId);
    if (!booking || booking.entityType !== 'PLOT') {
      const error = new Error('BOOKING_NOT_FOUND');
      error.status = 404;
      throw error;
    }
    if (!this.isAdmin(user) && booking.assigneeUserId !== user.id) {
      const error = new Error('FORBIDDEN');
      error.status = 403;
      throw error;
    }
    return booking;
  }

  formatLead(lead) {
    const plain = lead.get ? lead.get({ plain: true }) : lead;
    return {
      id: plain.id,
      leadCode: plain.leadCode,
      name: plain.name,
      mobile: plain.mobile,
      email: plain.email,
      source: plain.source,
      status: plain.status,
      budget: plain.budget != null ? Number(plain.budget) : null,
      ventureRef: plain.ventureRef,
      ventureName: plain.ventureName,
      layoutRef: plain.layoutRef,
      layoutName: plain.layoutName,
      plotRef: plain.plotRef,
      plotNumber: plain.plotNumber,
      propertyTitle: plain.property?.propertyTitle || plain.ventureName || '—',
      interestedVenture: plain.ventureName || plain.property?.propertyTitle || '—',
      interestedLayout: plain.layoutName || plain.layoutRef || '—',
      interestedPlot: plain.plotNumber || plain.plotRef || '—',
      assigneeUserId: plain.assigneeUserId,
      assigneeName: plain.assignee?.name || null,
      assignedDate: plain.createdAt,
      remarks: plain.remarks,
      createdAt: plain.createdAt,
      updatedAt: plain.updatedAt,
    };
  }

  async getDashboardMetrics(user) {
    this.requireSalesUser(user);
    const filter = this.assigneeFilter(user);
    const today = new Date().toISOString().slice(0, 10);
    const monthStart = new Date();
    monthStart.setDate(1);
    monthStart.setHours(0, 0, 0, 0);

    const activeReservationStatuses = [
      RESERVATION_STATUS.PENDING_APPROVAL,
      RESERVATION_STATUS.ACTIVE,
      RESERVATION_STATUS.APPROVED,
    ];

    const [
      assignedLeads,
      todaysFollowUps,
      activeReservations,
      activeBookings,
      pendingPayments,
      upcomingSiteVisits,
      reservationRows,
      bookingRows,
      commissionSummary,
    ] = await Promise.all([
      PartnerLead.count({
        where: { ...filter, status: { [Op.notIn]: ['CLOSED', 'REJECTED'] } },
      }),
      PartnerFollowup.count({
        where: { followUpDate: today, status: 'PENDING' },
        include: [{
          model: PartnerLead,
          as: 'lead',
          where: filter,
          required: true,
          attributes: [],
        }],
      }),
      PlotReservation.count({
        where: { ...filter, status: { [Op.in]: activeReservationStatuses } },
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
      PartnerMeeting.count({
        where: {
          ...filter,
          meetingType: 'SITE_VISIT',
          meetingDate: { [Op.gte]: today },
          status: 'UPCOMING',
          deletedAt: null,
        },
      }).catch(() => 0),
      PlotReservation.findAll({
        where: filter,
        attributes: ['status', 'createdAt', 'tokenAmount'],
        order: [['createdAt', 'DESC']],
        limit: 500,
      }),
      Booking.findAll({
        where: {
          ...filter,
          entityType: 'PLOT',
          status: { [Op.notIn]: ['CANCELLED'] },
        },
        attributes: ['status', 'createdAt', 'propertyPrice', 'totalPaid', 'remainingBalance'],
        order: [['createdAt', 'DESC']],
        limit: 500,
      }),
      salesCommissionService.getUserCommissionSummary(user.id),
    ]);

    let agentPerformance = [];
    try {
      const team = await User.findAll({
        where: { managerId: user.id, role: { [Op.in]: SALES_ROLES }, status: 'ACTIVE' },
        attributes: ['id', 'name'],
        limit: 8,
      });
      if (team.length) {
        agentPerformance = await Promise.all(team.map(async (member) => {
          const summary = await salesCommissionService.getUserCommissionSummary(member.id);
          const bookings = await Booking.count({
            where: { assigneeUserId: member.id, entityType: 'PLOT', status: { [Op.notIn]: ['CANCELLED'] } },
          });
          return {
            name: member.name,
            bookings,
            revenue: summary.totalRevenue || 0,
            commission: summary.totalCommission || 0,
          };
        }));
      } else {
        agentPerformance = [{
          name: user.name || 'You',
          bookings: bookingRows.length,
          revenue: commissionSummary.totalRevenue || 0,
          commission: commissionSummary.totalCommission || 0,
        }];
      }
    } catch {
      agentPerformance = [];
    }

    const reservationsByStatus = {};
    reservationRows.forEach((row) => {
      const status = row.status || 'UNKNOWN';
      reservationsByStatus[status] = (reservationsByStatus[status] || 0) + 1;
    });

    const bookingsByMonth = {};
    const revenueTrend = {};
    bookingRows.forEach((row) => {
      const key = monthKey(row.createdAt);
      bookingsByMonth[key] = (bookingsByMonth[key] || 0) + 1;
      revenueTrend[key] = roundMoney((revenueTrend[key] || 0) + Number(row.totalPaid || 0));
    });

    const monthlyTarget = Number(user.metadata?.monthlySalesTarget || commissionSummary.monthlyTarget || 500000);
    const monthlyRevenue = roundMoney(
      bookingRows
        .filter((row) => new Date(row.createdAt) >= monthStart)
        .reduce((sum, row) => sum + Number(row.totalPaid || 0), 0)
    );
    const achievementPct = monthlyTarget > 0
      ? roundMoney((monthlyRevenue / monthlyTarget) * 100)
      : 0;

    return {
      stats: {
        assignedLeads,
        todaysFollowUps,
        activeReservations,
        activeBookings,
        pendingPayments,
        upcomingSiteVisits,
        revenueGenerated: roundMoney(commissionSummary.totalRevenue || monthlyRevenue),
        monthlySalesTarget: monthlyTarget,
        achievementPct,
        monthlyRevenue,
        commission: roundMoney(commissionSummary.totalCommission || 0),
        paidCommission: roundMoney(commissionSummary.paidCommission || commissionSummary.totalPaid || 0),
        pendingCommission: roundMoney(commissionSummary.pendingCommission || 0),
      },
      charts: {
        reservationsByStatus: Object.entries(reservationsByStatus).map(([status, count]) => ({
          status,
          count,
        })),
        bookingsByMonth: Object.entries(bookingsByMonth)
          .sort(([a], [b]) => a.localeCompare(b))
          .slice(-6)
          .map(([month, count]) => ({ month, count })),
        revenueTrend: Object.entries(revenueTrend)
          .sort(([a], [b]) => a.localeCompare(b))
          .slice(-6)
          .map(([month, amount]) => ({ month, amount })),
        agentPerformance,
      },
    };
  }

  async listLeads(user, query = {}) {
    this.requireSalesUser(user);
    const page = parseInt(query.page, 10) || 1;
    const pageSize = parseInt(query.pageSize || query.limit, 10) || 50;
    const where = { ...this.assigneeFilter(user) };
    if (query.status) where.status = query.status;
    if (query.search) {
      const term = `%${query.search}%`;
      where[Op.or] = [
        { name: { [Op.iLike]: term } },
        { mobile: { [Op.iLike]: term } },
        { email: { [Op.iLike]: term } },
        { leadCode: { [Op.iLike]: term } },
        { ventureName: { [Op.iLike]: term } },
        { plotNumber: { [Op.iLike]: term } },
      ];
    }

    const { count, rows } = await PartnerLead.findAndCountAll({
      where,
      include: [
        { model: User, as: 'assignee', attributes: ['id', 'name', 'mobile', 'email', 'role'] },
        { model: require('../models').Property, as: 'property', attributes: ['id', 'propertyTitle', 'propertyCode'] },
      ],
      order: [['createdAt', 'DESC']],
      limit: pageSize,
      offset: (page - 1) * pageSize,
    });

    return {
      items: rows.map((row) => this.formatLead(row)),
      meta: { total: count, page, pageSize, totalPages: Math.ceil(count / pageSize) || 1 },
    };
  }

  async getLead(user, leadId) {
    const lead = await this.assertLeadAccess(user, leadId);
    const full = await salesCrmService.getLeadById(lead.id);
    const followups = await PartnerFollowup.findAll({
      where: { leadId: lead.id },
      order: [['followUpDate', 'DESC'], ['createdAt', 'DESC']],
    });
    return {
      ...this.formatLead(full),
      followups: followups.map((row) => {
        const plain = row.get({ plain: true });
        return {
          id: plain.id,
          followUpDate: plain.followUpDate,
          followUpTime: plain.followUpTime,
          channel: plain.channel || 'CALL',
          notes: plain.notes,
          status: plain.status,
          reminderAt: plain.reminderAt,
          createdAt: plain.createdAt,
        };
      }),
      timeline: followups.map((row) => {
        const plain = row.get({ plain: true });
        return {
          id: `fu-${plain.id}`,
          type: plain.channel || 'FOLLOW_UP',
          title: `${plain.channel || 'CALL'} follow-up`,
          date: plain.followUpDate,
          notes: plain.notes,
          status: plain.status,
        };
      }),
    };
  }

  async updateLead(user, leadId, payload = {}) {
    await this.assertLeadAccess(user, leadId);
    const allowed = [
      'name', 'mobile', 'email', 'source', 'status', 'budget', 'remarks',
      'ventureRef', 'ventureName', 'layoutRef', 'layoutName', 'plotRef', 'plotNumber',
      'expectedCloseDate', 'propertyId',
    ];
    const patch = {};
    allowed.forEach((key) => {
      if (payload[key] !== undefined) patch[key] = payload[key];
    });
    const updated = await salesCrmService.updateLead(leadId, patch, user.id);
    return this.formatLead(updated);
  }

  async addLeadNote(user, leadId, { channel = 'CALL', notes, followUpDate, followUpTime, reminderAt } = {}) {
    await this.assertLeadAccess(user, leadId);
    if (!notes?.trim()) {
      const error = new Error('Notes are required');
      error.status = 400;
      throw error;
    }
    const date = followUpDate || new Date().toISOString().slice(0, 10);
    const followup = await salesCrmService.createFollowup(leadId, {
      followUpDate: date,
      followUpTime: followUpTime || null,
      notes: notes.trim(),
      channel: String(channel || 'CALL').toUpperCase(),
      status: 'COMPLETED',
      reminderAt: reminderAt || null,
    }, user.id);
    return followup;
  }

  async scheduleFollowUp(user, leadId, payload = {}) {
    await this.assertLeadAccess(user, leadId);
    if (!payload.followUpDate) {
      const error = new Error('followUpDate is required');
      error.status = 400;
      throw error;
    }
    return salesCrmService.createFollowup(leadId, {
      followUpDate: payload.followUpDate,
      followUpTime: payload.followUpTime || null,
      notes: payload.notes || null,
      channel: String(payload.channel || 'CALL').toUpperCase(),
      status: 'PENDING',
      reminderAt: payload.reminderAt || null,
    }, user.id);
  }

  async completeFollowUp(user, followUpId, { notes } = {}) {
    this.requireSalesUser(user);
    const followup = await PartnerFollowup.findByPk(followUpId, {
      include: [{ model: PartnerLead, as: 'lead' }],
    });
    if (!followup) {
      const error = new Error('FOLLOWUP_NOT_FOUND');
      error.status = 404;
      throw error;
    }
    if (!this.isAdmin(user) && followup.lead?.assigneeUserId !== user.id) {
      const error = new Error('FORBIDDEN');
      error.status = 403;
      throw error;
    }
    await followup.update({
      status: 'COMPLETED',
      notes: notes ? `${followup.notes || ''}\n${notes}`.trim() : followup.notes,
    });
    return followup;
  }

  async transferLead(user, leadId, { assigneeUserId, notes } = {}) {
    await this.assertLeadAccess(user, leadId);
    if (!assigneeUserId) {
      const error = new Error('assigneeUserId is required');
      error.status = 400;
      throw error;
    }
    const lead = await salesCrmService.assignLead(leadId, { assigneeUserId }, user.id);
    if (notes) {
      await salesCrmService.createFollowup(leadId, {
        followUpDate: new Date().toISOString().slice(0, 10),
        notes: `Transferred: ${notes}`,
        channel: 'SYSTEM',
        status: 'COMPLETED',
      }, user.id);
    }
    return this.formatLead(lead);
  }

  async convertLeadToReservation(user, leadId, payload = {}) {
    const lead = await this.assertLeadAccess(user, leadId);
    const plotRef = payload.plotRef || lead.plotRef;
    if (!plotRef) {
      const error = new Error('plotRef is required to convert lead to reservation');
      error.status = 400;
      throw error;
    }

    const reservation = await reservationService.createReservation(
      {
        plotRef,
        customerName: payload.customerName || lead.name,
        mobile: payload.mobile || lead.mobile,
        email: payload.email || lead.email,
        tokenAmount: payload.tokenAmount || 0,
        assigneeUserId: user.id,
        customerUserId: lead.customerUserId || null,
        source: 'SALES_CRM',
        autoApprove: payload.autoApprove !== false,
        metadata: {
          leadId: lead.id,
          leadCode: lead.leadCode,
          convertedBy: user.id,
        },
      },
      user
    );

    await salesCrmService.updateLead(lead.id, {
      status: 'NEGOTIATION',
      plotRef: reservation.plotRef,
      plotNumber: reservation.plotNumber,
      layoutRef: reservation.layoutRef,
      layoutName: reservation.layoutName,
      ventureRef: reservation.ventureRef,
      ventureName: reservation.ventureName,
    }, user.id);

    return reservation;
  }

  async listReservations(user, query = {}) {
    this.requireSalesUser(user);
    return reservationService.list({
      ...query,
      assigneeUserId: this.isAdmin(user) ? query.assigneeUserId : user.id,
    });
  }

  async approveReservation(user, reservationId) {
    await this.assertReservationAccess(user, reservationId);
    return reservationService.approveReservation(reservationId, user);
  }

  async rejectReservation(user, reservationId, reason = 'Rejected by sales') {
    await this.assertReservationAccess(user, reservationId);
    return reservationService.cancelReservation(reservationId, user, reason);
  }

  async extendReservation(user, reservationId, payload = {}) {
    await this.assertReservationAccess(user, reservationId);
    return reservationService.extendReservation(reservationId, payload, user);
  }

  async convertReservationToBooking(user, reservationId, payload = {}) {
    await this.assertReservationAccess(user, reservationId);
    return bookingService.convertReservationToBooking(reservationId, payload, user);
  }

  async listPlotBookings(user, query = {}) {
    this.requireSalesUser(user);
    return bookingService.listPlotBookings({
      ...query,
      assigneeUserId: this.isAdmin(user) ? query.assigneeUserId : user.id,
    });
  }

  async getPlotBooking(user, bookingId) {
    await this.assertBookingAccess(user, bookingId);
    return bookingService.getPlotBooking(bookingId);
  }

  async updateBookingStatus(user, bookingId, status) {
    await this.assertBookingAccess(user, bookingId);
    return bookingService.updatePlotBookingStatus(bookingId, status, user);
  }

  async collectPayment(user, bookingId, payload = {}) {
    await this.assertBookingAccess(user, bookingId);
    return paymentService.recordOfflinePayment({
      bookingId,
      amount: payload.amount,
      paymentMethod: payload.paymentMethod || 'CASH',
      notes: payload.notes || null,
      actorUser: user,
    });
  }

  async listPaymentFollowUps(user) {
    this.requireSalesUser(user);
    const filter = this.assigneeFilter(user);
    const rows = await Booking.findAll({
      where: {
        ...filter,
        entityType: 'PLOT',
        remainingBalance: { [Op.gt]: 0 },
        status: { [Op.notIn]: ['CANCELLED', 'EXPIRED'] },
      },
      order: [['updatedAt', 'ASC']],
      limit: 200,
    });

    const today = new Date();
    return rows.map((row) => {
      const plain = row.get({ plain: true });
      const dueMeta = (() => {
        try {
          return JSON.parse(plain.comments || '{}');
        } catch {
          return {};
        }
      })();
      const nextInstallment = dueMeta.nextInstallmentDate || dueMeta.paymentPlan?.[0]?.dueDate || null;
      const dueDate = nextInstallment ? new Date(nextInstallment) : null;
      const overdueDays = dueDate && dueDate < today
        ? Math.floor((today - dueDate) / (1000 * 60 * 60 * 24))
        : 0;

      return {
        bookingId: plain.id,
        bookingNumber: plain.bookingNumber,
        customerName: plain.customerName,
        mobile: plain.mobile,
        email: plain.email,
        outstandingBalance: roundMoney(plain.remainingBalance),
        agreementValue: roundMoney(plain.propertyPrice),
        paidAmount: roundMoney(plain.totalPaid),
        nextInstallment,
        overdueDays,
        reminderStatus: overdueDays > 0 ? 'OVERDUE' : 'SCHEDULED',
        status: plain.status,
      };
    });
  }

  async getReports(user) {
    const metrics = await this.getDashboardMetrics(user);
    const leads = await PartnerLead.findAll({
      where: this.assigneeFilter(user),
      attributes: ['id', 'status', 'createdAt'],
    });
    const closed = leads.filter((row) => ['BOOKED', 'CLOSED'].includes(row.status)).length;
    const conversionPct = leads.length
      ? roundMoney((closed / leads.length) * 100)
      : 0;

    const siteVisits = await SiteVisitRequest.count({
      where: this.isAdmin(user) ? {} : { assignedExecutiveUserId: user.id },
    }).catch(() => 0);

    return {
      dailySales: metrics.charts.bookingsByMonth.slice(-1),
      monthlySales: metrics.charts.bookingsByMonth,
      reservations: metrics.charts.reservationsByStatus,
      bookings: metrics.charts.bookingsByMonth,
      revenue: metrics.charts.revenueTrend,
      pendingPayments: metrics.stats.pendingPayments,
      siteVisits,
      leadConversionPct: conversionPct,
      stats: metrics.stats,
      charts: metrics.charts,
      commission: {
        total: metrics.stats.commission,
        paid: metrics.stats.paidCommission,
        pending: metrics.stats.pendingCommission,
        ranking: metrics.charts.agentPerformance,
      },
    };
  }

  async getCustomerPlotProfile(user, customerUserId) {
    this.requireSalesUser(user);
    const customer = await User.findByPk(customerUserId);
    if (!customer) {
      const error = new Error('CUSTOMER_NOT_FOUND');
      error.status = 404;
      throw error;
    }

    const mobile = customer.mobile;
    const reservationWhere = this.isAdmin(user)
      ? { [Op.or]: [{ customerUserId }, ...(mobile ? [{ mobile }] : [])] }
      : {
        assigneeUserId: user.id,
        [Op.or]: [{ customerUserId }, ...(mobile ? [{ mobile }] : [])],
      };
    const bookingWhere = {
      entityType: 'PLOT',
      ...(this.isAdmin(user) ? {} : { assigneeUserId: user.id }),
      [Op.or]: [{ customerUserId }, ...(mobile ? [{ mobile }] : [])],
    };

    const [reservations, bookings] = await Promise.all([
      PlotReservation.findAll({ where: reservationWhere, order: [['createdAt', 'DESC']], limit: 50 }),
      Booking.findAll({ where: bookingWhere, order: [['createdAt', 'DESC']], limit: 50 }),
    ]);

    const plotBookings = [];
    for (const row of bookings) {
      plotBookings.push(await bookingService.getPlotBooking(row.id).catch(() => ({
        booking: bookingService.mapToClient(row),
        ledger: { installments: [], totalPaid: 0 },
        timeline: [],
      })));
    }

    const timelines = [];
    for (const item of plotBookings) {
      (item.timeline || []).forEach((event) => timelines.push(event));
    }

    return {
      reservations: reservations.map((row) => reservationService.mapToClient(row)),
      bookings: plotBookings.map((item) => item.booking),
      payments: plotBookings.flatMap((item) => item.ledger?.installments || []),
      timeline: timelines.sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0)).slice(0, 50),
    };
  }
}

module.exports = new SalesPlotCrmService();
