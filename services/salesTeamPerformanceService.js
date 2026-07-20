'use strict';

const { Op, fn, col } = require('sequelize');
const {
  User,
  sequelize,
  PartnerCustomerAssignment,
  PartnerLead,
  PartnerMeeting,
  PropertyEnquiry,
  SiteVisitRequest,
  SalesNegotiation,
  SalesFollowUp,
  Booking,
  Property,
  SalesAreaAssignment,
} = require('../models');
const userService = require('./userService');
const salesCommissionService = require('./salesCommissionService');
const hierarchyService = require('./hierarchyService');
const { ROLES, ROLE_LABELS, SALES_ROLES } = require('../constants/hierarchy');

const COMPLETED_SALE_STATUSES = ['COMPLETED', 'REGISTERED', 'SOLD', 'FULLY_PAID'];
const RESERVATION_STATUSES = ['RESERVED', 'PAYMENT_PENDING'];
const TERMINAL_BOOKING_STATUSES = ['CANCELLED', 'EXPIRED'];
const INTERESTED_LEAD_STATUSES = ['INTERESTED', 'NEGOTIATION'];
const APPROVED_PAYMENT_STATUSES = ['APPROVED', 'SUCCESS'];

const METRIC_KEYS = [
  'customers',
  'leads',
  'enquiries',
  'siteVisits',
  'meetings',
  'interestedCustomers',
  'negotiations',
  'bookings',
  'reservations',
  'partialPayments',
  'completedSales',
  'revenueGenerated',
  'outstandingAmount',
  'pendingFollowUps',
  'overdueFollowUps',
  'commission',
  'conversionRate',
];

function emptyMetrics() {
  return Object.fromEntries(METRIC_KEYS.map((key) => [key, key === 'conversionRate' ? 0 : 0]));
}

function toNumber(value) {
  const num = Number(value);
  return Number.isFinite(num) ? num : 0;
}

function roundMoney(value) {
  return Number(toNumber(value).toFixed(2));
}

function formatAreaLabel(row) {
  if (!row) return '—';
  return [row.state, row.city, row.locality].filter(Boolean).join(', ') || row.state || '—';
}

function addMetrics(target, source) {
  METRIC_KEYS.forEach((key) => {
    if (key === 'conversionRate') return;
    target[key] = roundMoney(toNumber(target[key]) + toNumber(source[key]));
  });
  target.conversionRate = target.leads > 0
    ? Number(((target.bookings / target.leads) * 100).toFixed(1))
    : 0;
}

class SalesTeamPerformanceService {
  async getAssignedCustomerMap() {
    const rows = await PartnerCustomerAssignment.findAll({
      where: { isActive: true },
      attributes: ['assigneeUserId', 'customerUserId'],
      raw: true,
    });
    const map = {};
    rows.forEach((row) => {
      if (!map[row.customerUserId]) map[row.customerUserId] = row.assigneeUserId;
    });
    return map;
  }

  async resolveOwnerUserId(record, customerMap, createdByMap) {
    if (record.assigneeUserId) return Number(record.assigneeUserId);
    if (record.customerUserId && customerMap[record.customerUserId]) {
      return Number(customerMap[record.customerUserId]);
    }
    if (record.customerUserId && createdByMap[record.customerUserId]) {
      return Number(createdByMap[record.customerUserId]);
    }
    return null;
  }

  async buildCreatedByMap(userIds) {
    const rows = await User.findAll({
      where: { role: ROLES.CUSTOMER, createdBy: { [Op.in]: userIds } },
      attributes: ['id', 'createdBy'],
      raw: true,
    });
    const map = {};
    rows.forEach((row) => {
      map[row.id] = row.createdBy;
    });
    return map;
  }

  async aggregateMetricsForUsers(userIds) {
    if (!userIds.length) return {};

    const metricsMap = Object.fromEntries(userIds.map((id) => [id, emptyMetrics()]));
    const today = new Date().toISOString().slice(0, 10);
    const customerMap = await this.getAssignedCustomerMap();
    const createdByMap = await this.buildCreatedByMap(userIds);

    const applyGroupedCounts = async (Model, metricKey, extraWhere = {}) => {
      const rows = await Model.findAll({
        attributes: ['assigneeUserId', [fn('COUNT', col('id')), 'count']],
        where: {
          assigneeUserId: { [Op.in]: userIds },
          ...extraWhere,
        },
        group: ['assigneeUserId'],
        raw: true,
      });
      rows.forEach((row) => {
        const id = Number(row.assigneeUserId);
        if (metricsMap[id]) metricsMap[id][metricKey] = toNumber(row.count);
      });
    };

    await Promise.all([
      applyGroupedCounts(PartnerCustomerAssignment, 'customers', { isActive: true }),
      applyGroupedCounts(PartnerLead, 'leads'),
      applyGroupedCounts(PropertyEnquiry, 'enquiries'),
      applyGroupedCounts(SiteVisitRequest, 'siteVisits', { deletedAt: null }),
      applyGroupedCounts(PartnerMeeting, 'meetings'),
      applyGroupedCounts(SalesNegotiation, 'negotiations'),
      applyGroupedCounts(PartnerLead, 'interestedCustomers', { status: { [Op.in]: INTERESTED_LEAD_STATUSES } }),
      applyGroupedCounts(SalesFollowUp, 'pendingFollowUps', { status: { [Op.in]: ['PENDING', 'SCHEDULED'] } }),
      applyGroupedCounts(SalesFollowUp, 'overdueFollowUps', {
        status: { [Op.in]: ['PENDING', 'SCHEDULED', 'OVERDUE'] },
        followUpDate: { [Op.lt]: today },
      }),
    ]);

    const createdCustomers = await User.findAll({
      attributes: ['createdBy', [fn('COUNT', col('id')), 'count']],
      where: { role: ROLES.CUSTOMER, createdBy: { [Op.in]: userIds } },
      group: ['createdBy'],
      raw: true,
    });
    createdCustomers.forEach((row) => {
      const id = Number(row.createdBy);
      if (metricsMap[id]) {
        metricsMap[id].customers = Math.max(metricsMap[id].customers, toNumber(row.count));
      }
    });

    const bookings = await Booking.findAll({
      attributes: [
        'id',
        'assigneeUserId',
        'customerUserId',
        'status',
        'totalPaid',
        'remainingBalance',
        'propertyPrice',
        'totalAmount',
      ],
      raw: true,
    });

    bookings.forEach((booking) => {
      const ownerId = booking.assigneeUserId
        ? Number(booking.assigneeUserId)
        : (customerMap[booking.customerUserId] || createdByMap[booking.customerUserId] || null);
      if (!ownerId || !metricsMap[ownerId]) return;

      const metrics = metricsMap[ownerId];
      metrics.bookings += 1;
      if (RESERVATION_STATUSES.includes(booking.status)) metrics.reservations += 1;
      if (booking.status === 'PARTIALLY_PAID' || (toNumber(booking.totalPaid) > 0 && toNumber(booking.remainingBalance) > 0)) {
        metrics.partialPayments += 1;
      }
      if (COMPLETED_SALE_STATUSES.includes(booking.status)) metrics.completedSales += 1;
      if (!TERMINAL_BOOKING_STATUSES.includes(booking.status)) {
        metrics.revenueGenerated += toNumber(booking.totalPaid);
        metrics.outstandingAmount += toNumber(booking.remainingBalance);
      }
    });

    METRIC_KEYS.forEach((key) => {
      if (['revenueGenerated', 'outstandingAmount', 'commission', 'conversionRate'].includes(key)) return;
      userIds.forEach((id) => {
        if (metricsMap[id][key] == null) metricsMap[id][key] = 0;
      });
    });

    userIds.forEach((id) => {
      metricsMap[id].revenueGenerated = roundMoney(metricsMap[id].revenueGenerated);
      metricsMap[id].outstandingAmount = roundMoney(metricsMap[id].outstandingAmount);
      metricsMap[id].conversionRate = metricsMap[id].leads > 0
        ? Number(((metricsMap[id].bookings / metricsMap[id].leads) * 100).toFixed(1))
        : 0;
    });

    const commissionRows = await Promise.all(
      userIds.map(async (id) => {
        const summary = await salesCommissionService.getUserCommissionSummary(id);
        return { id, commission: roundMoney(summary.totalCommission) };
      })
    );
    commissionRows.forEach(({ id, commission }) => {
      if (metricsMap[id]) metricsMap[id].commission = commission;
    });

    return metricsMap;
  }

  async loadSalesUsers(query = {}) {
    const where = { role: { [Op.in]: SALES_ROLES } };
    if (query.role) where.role = query.role;
    if (query.status) where.status = query.status;
    else where.status = 'ACTIVE';

    const users = await User.findAll({
      where,
      attributes: ['id', 'name', 'employeeCode', 'role', 'status', 'mobile', 'email', 'managerId', 'createdAt'],
      include: [{
        model: User,
        as: 'manager',
        attributes: ['id', 'name', 'employeeCode', 'role'],
        required: false,
      }],
      order: [['role', 'ASC'], ['name', 'ASC']],
    });

    return users;
  }

  async loadAreaMap(userIds) {
    const rows = await SalesAreaAssignment.findAll({
      where: { assigneeUserId: { [Op.in]: userIds }, isActive: true },
      attributes: ['assigneeUserId', 'state', 'city', 'locality'],
      order: [['assignedAt', 'DESC']],
    });
    const map = {};
    rows.forEach((row) => {
      const plain = row.get({ plain: true });
      if (!map[plain.assigneeUserId]) map[plain.assigneeUserId] = [];
      map[plain.assigneeUserId].push(formatAreaLabel(plain));
    });
    return map;
  }

  async resolveSearchUserIds(search) {
    const term = String(search || '').trim();
    if (!term) return null;

    const like = `%${term}%`;
    const matched = new Set();

    const employees = await User.findAll({
      where: {
        role: { [Op.in]: SALES_ROLES },
        [Op.or]: [
          { name: { [Op.iLike]: like } },
          { employeeCode: { [Op.iLike]: like } },
          { mobile: { [Op.iLike]: like } },
          { email: { [Op.iLike]: like } },
        ],
      },
      attributes: ['id'],
    });
    employees.forEach((row) => matched.add(row.id));

    const customers = await User.findAll({
      where: {
        role: ROLES.CUSTOMER,
        [Op.or]: [
          { name: { [Op.iLike]: like } },
          { mobile: { [Op.iLike]: like } },
          { email: { [Op.iLike]: like } },
        ],
      },
      attributes: ['id', 'createdBy'],
    });
    if (customers.length) {
      const customerIds = customers.map((row) => row.id);
      const assignments = await PartnerCustomerAssignment.findAll({
        where: { customerUserId: { [Op.in]: customerIds }, isActive: true },
        attributes: ['assigneeUserId'],
      });
      assignments.forEach((row) => matched.add(row.assigneeUserId));
      customers.forEach((row) => {
        if (row.createdBy) matched.add(row.createdBy);
      });
    }

    const bookings = await Booking.findAll({
      where: { bookingNumber: { [Op.iLike]: like } },
      attributes: ['assigneeUserId', 'customerUserId'],
    });
    if (bookings.length) {
      const customerMap = await this.getAssignedCustomerMap();
      bookings.forEach((booking) => {
        if (booking.assigneeUserId) matched.add(booking.assigneeUserId);
        else if (customerMap[booking.customerUserId]) matched.add(customerMap[booking.customerUserId]);
      });
    }

    const properties = await sequelize.query(
      `SELECT b."assigneeUserId", b."customerUserId"
       FROM "Bookings" b
       INNER JOIN "Properties" p ON p.id = b."entityId" AND b."entityType" = 'PROPERTY'
       WHERE p."propertyTitle" ILIKE :term OR p."propertyCode" ILIKE :term`,
      { replacements: { term: like }, type: sequelize.QueryTypes.SELECT }
    ).catch(() => []);
    if (properties.length) {
      const customerMap = await this.getAssignedCustomerMap();
      properties.forEach((row) => {
        if (row.assigneeUserId) matched.add(row.assigneeUserId);
        else if (customerMap[row.customerUserId]) matched.add(customerMap[row.customerUserId]);
      });
    }

    return [...matched];
  }

  applyFilters(rows, query = {}) {
    let filtered = [...rows];

    if (query.area) {
      const areaTerm = String(query.area).toLowerCase();
      filtered = filtered.filter((row) => (row.assignedAreas || '').toLowerCase().includes(areaTerm));
    }

    if (query.minRevenue) {
      filtered = filtered.filter((row) => row.revenueGenerated >= Number(query.minRevenue));
    }
    if (query.minBookings) {
      filtered = filtered.filter((row) => row.bookings >= Number(query.minBookings));
    }
    if (query.minPayments) {
      filtered = filtered.filter((row) => row.revenueGenerated >= Number(query.minPayments));
    }

    if (query.performance === 'top') {
      filtered.sort((a, b) => b.revenueGenerated - a.revenueGenerated);
      filtered = filtered.slice(0, Math.min(filtered.length, 10));
    } else if (query.performance === 'low') {
      filtered = filtered.filter((row) => row.leads > 0 && row.conversionRate < 10);
    }

    return filtered;
  }

  formatPerformanceRow(user, metrics, areaMap) {
    const plain = user.get ? user.get({ plain: true }) : user;
    const areas = areaMap[plain.id] || [];
    return {
      userId: plain.id,
      employeeCode: plain.employeeCode,
      name: plain.name,
      role: plain.role,
      roleLabel: ROLE_LABELS[plain.role] || plain.role,
      status: plain.status,
      assignedAreas: areas.join(' · ') || '—',
      manager: plain.manager
        ? {
          id: plain.manager.id,
          name: plain.manager.name,
          employeeCode: plain.manager.employeeCode,
          roleLabel: ROLE_LABELS[plain.manager.role] || plain.manager.role,
        }
        : null,
      assignee: userService.formatUser(user),
      assignedCustomers: metrics.customers,
      leadsContacted: metrics.leads,
      interestedLeads: metrics.interestedCustomers,
      interestedCustomers: metrics.interestedCustomers,
      enquiries: metrics.enquiries,
      siteVisits: metrics.siteVisits,
      meetings: metrics.meetings,
      negotiations: metrics.negotiations,
      bookings: metrics.bookings,
      reservations: metrics.reservations,
      partialPayments: metrics.partialPayments,
      completedSales: metrics.completedSales,
      revenue: metrics.revenueGenerated,
      revenueGenerated: metrics.revenueGenerated,
      outstandingAmount: metrics.outstandingAmount,
      pendingFollowUps: metrics.pendingFollowUps,
      overdueFollowUps: metrics.overdueFollowUps,
      commission: metrics.commission,
      conversionRate: metrics.conversionRate,
      averageResponseTime: null,
    };
  }

  async listPerformance(actor, query = {}) {
    let users = await this.loadSalesUsers(query);
    const searchIds = await this.resolveSearchUserIds(query.search);
    if (searchIds) {
      users = users.filter((user) => searchIds.includes(user.id));
    }
    if (query.assigneeUserId) {
      users = users.filter((user) => user.id === Number(query.assigneeUserId));
    }

    const userIds = users.map((user) => user.id);
    const [metricsMap, areaMap] = await Promise.all([
      this.aggregateMetricsForUsers(userIds),
      this.loadAreaMap(userIds),
    ]);

    let rows = users.map((user) => this.formatPerformanceRow(
      user,
      metricsMap[user.id] || emptyMetrics(),
      areaMap
    ));

    rows = this.applyFilters(rows, query);
    return rows;
  }

  async listCustomersForUser(userId) {
    const numericUserId = Number(userId);
    const customerMap = new Map();

    const upsertCustomer = (customer, extras = {}) => {
      if (!customer?.id) return;
      const current = customerMap.get(customer.id) || {
        id: customer.id,
        customer: customer.name,
        mobile: customer.mobile,
        email: customer.email || null,
        assignedDate: extras.assignedDate || customer.createdAt || null,
        property: '—',
        bookingStatus: '—',
        reservationStatus: '—',
        paymentStatus: '—',
        paid: 0,
        pending: 0,
      };
      customerMap.set(customer.id, {
        ...current,
        ...extras,
        customer: customer.name || current.customer,
        mobile: customer.mobile || current.mobile,
        email: customer.email || current.email,
      });
    };

    const [assignments, createdCustomers, bookings] = await Promise.all([
      PartnerCustomerAssignment.findAll({
        where: { assigneeUserId: numericUserId, isActive: true },
        include: [{
          model: User,
          as: 'customer',
          attributes: ['id', 'name', 'mobile', 'email', 'createdAt'],
        }],
      }),
      User.findAll({
        where: { role: ROLES.CUSTOMER, createdBy: numericUserId },
        attributes: ['id', 'name', 'mobile', 'email', 'createdAt'],
      }),
      Booking.findAll({
        where: { assigneeUserId: numericUserId },
        order: [['createdAt', 'DESC']],
      }),
    ]);

    assignments.forEach((row) => {
      const plain = row.get({ plain: true });
      upsertCustomer(plain.customer, { assignedDate: plain.assignedAt });
    });

    createdCustomers.forEach((customer) => {
      upsertCustomer(customer.get({ plain: true }), { assignedDate: customer.createdAt });
    });

    bookings.forEach((booking) => {
      if (!booking.customerUserId) return;
      upsertCustomer({
        id: booking.customerUserId,
        name: booking.customerName,
        mobile: booking.mobile,
        email: booking.email,
      });
    });

    const propertyIds = [...new Set(
      bookings.filter((booking) => booking.entityType === 'PROPERTY').map((booking) => booking.entityId)
    )];
    const properties = propertyIds.length
      ? await Property.findAll({ where: { id: propertyIds }, attributes: ['id', 'propertyTitle', 'propertyCode'] })
      : [];
    const propertyMap = Object.fromEntries(properties.map((property) => [property.id, property.get({ plain: true })]));

    const pickBookingForCustomer = (customerUserId) => {
      const rows = bookings.filter((booking) => booking.customerUserId === customerUserId);
      if (!rows.length) return null;
      const active = rows.filter((booking) => !TERMINAL_BOOKING_STATUSES.includes(booking.status));
      const pool = active.length ? active : rows;
      return pool.sort((a, b) => toNumber(b.totalPaid) - toNumber(a.totalPaid))[0];
    };

    customerMap.forEach((existing, customerUserId) => {
      const booking = pickBookingForCustomer(customerUserId);
      if (!booking) return;
      const property = booking.entityType === 'PROPERTY' ? propertyMap[booking.entityId] : null;
      customerMap.set(customerUserId, {
        ...existing,
        property: property?.propertyTitle || booking.entityType || '—',
        bookingStatus: booking.status,
        reservationStatus: booking.reservationExpiresAt || booking.expiresAt ? 'ACTIVE' : '—',
        paymentStatus: booking.status === 'PARTIALLY_PAID' || toNumber(booking.totalPaid) > 0
          ? (toNumber(booking.remainingBalance) > 0 ? 'PARTIALLY_PAID' : 'FULLY_PAID')
          : '—',
        paid: toNumber(booking.totalPaid),
        pending: toNumber(booking.remainingBalance),
      });
    });

    return [...customerMap.values()].sort(
      (a, b) => new Date(b.assignedDate || 0) - new Date(a.assignedDate || 0)
    );
  }

  async getProfile(actor, userId) {
    const user = await User.findByPk(userId, {
      include: [{
        model: User,
        as: 'manager',
        attributes: ['id', 'name', 'employeeCode', 'role', 'mobile', 'email'],
      }],
    });
    if (!user || !SALES_ROLES.includes(user.role)) throw new Error('SALES_USER_NOT_FOUND');

    const [metricsMap, areaMap] = await Promise.all([
      this.aggregateMetricsForUsers([user.id]),
      this.loadAreaMap([user.id]),
    ]);
    const metrics = metricsMap[user.id] || emptyMetrics();
    const areas = areaMap[user.id] || [];

    const today = new Date().toISOString().slice(0, 10);
    const [todaysMeetings, todaysFollowUps] = await Promise.all([
      PartnerMeeting.count({
        where: { assigneeUserId: user.id, meetingDate: today },
      }),
      SalesFollowUp.count({
        where: {
          assigneeUserId: user.id,
          followUpDate: today,
          status: { [Op.in]: ['PENDING', 'SCHEDULED'] },
        },
      }),
    ]);

    const summary = {
      customers: metrics.customers,
      leads: metrics.leads,
      enquiries: metrics.enquiries,
      siteVisits: metrics.siteVisits,
      meetings: metrics.meetings,
      negotiations: metrics.negotiations,
      bookings: metrics.bookings,
      reservations: metrics.reservations,
      paymentsCollected: metrics.revenueGenerated,
      outstandingAmount: metrics.outstandingAmount,
      completedSales: metrics.completedSales,
      revenue: metrics.revenueGenerated,
      commission: metrics.commission,
      conversionRate: metrics.conversionRate,
      pendingFollowUps: metrics.pendingFollowUps,
      overdueFollowUps: metrics.overdueFollowUps,
    };

    return {
      user: {
        ...userService.formatUser(user),
        phone: user.mobile,
        email: user.email,
        assignedAreas: areas,
        joiningDate: user.createdAt,
        photo: `https://ui-avatars.com/api/?name=${encodeURIComponent(user.name || 'S')}&background=1a2744&color=fff`,
        manager: user.manager ? userService.formatUser(user.manager) : null,
      },
      summary,
      todaysTasks: {
        meetings: todaysMeetings,
        followUps: todaysFollowUps,
      },
      performance: this.formatPerformanceRow(user, metrics, areaMap),
    };
  }

  async getTeamHierarchy(actor, userId) {
    const user = await User.findByPk(userId);
    if (!user || !SALES_ROLES.includes(user.role)) throw new Error('SALES_USER_NOT_FOUND');

    const directReports = await User.findAll({
      where: { managerId: user.id, role: { [Op.in]: SALES_ROLES } },
      attributes: ['id', 'name', 'employeeCode', 'role', 'status'],
      order: [['role', 'ASC'], ['name', 'ASC']],
    });

    const allIds = [user.id, ...directReports.map((row) => row.id)];
    const nestedIds = await Promise.all(directReports.map((row) => hierarchyService.getDescendantIds(row.id, SALES_ROLES)));
    nestedIds.flat().forEach((id) => allIds.push(id));

    const uniqueIds = [...new Set(allIds)];
    const metricsMap = await this.aggregateMetricsForUsers(uniqueIds);

    const members = await Promise.all(directReports.map(async (member) => {
      const descendantIds = await hierarchyService.getDescendantIds(member.id, SALES_ROLES);
      const scopeIds = [member.id, ...descendantIds];
      const rollUp = emptyMetrics();
      scopeIds.forEach((id) => addMetrics(rollUp, metricsMap[id] || emptyMetrics()));
      return {
        ...userService.formatUser(member),
        roleLabel: ROLE_LABELS[member.role] || member.role,
        metrics: rollUp,
        teamSize: descendantIds.length,
      };
    }));

    const selfRollUp = emptyMetrics();
    uniqueIds.forEach((id) => addMetrics(selfRollUp, metricsMap[id] || emptyMetrics()));

    return {
      leader: {
        ...userService.formatUser(user),
        roleLabel: ROLE_LABELS[user.role] || user.role,
      },
      rollUp: selfRollUp,
      members,
    };
  }

  toCsv(rows) {
    const headers = [
      'Employee Code',
      'Employee Name',
      'Role',
      'Assigned Area',
      'Manager',
      'Customers',
      'Leads',
      'Enquiries',
      'Site Visits',
      'Meetings',
      'Interested Customers',
      'Negotiations',
      'Bookings',
      'Reservations',
      'Partial Payments',
      'Completed Sales',
      'Revenue Generated',
      'Outstanding Amount',
      'Pending Follow-ups',
      'Overdue Follow-ups',
      'Conversion %',
      'Status',
    ];

    const escape = (value) => `"${String(value ?? '').replace(/"/g, '""')}"`;
    const lines = [headers.map(escape).join(',')];
    rows.forEach((row) => {
      lines.push([
        row.employeeCode,
        row.name,
        row.roleLabel,
        row.assignedAreas,
        row.manager?.name || '',
        row.assignedCustomers,
        row.leadsContacted,
        row.enquiries,
        row.siteVisits,
        row.meetings,
        row.interestedCustomers,
        row.negotiations,
        row.bookings,
        row.reservations,
        row.partialPayments,
        row.completedSales,
        row.revenueGenerated,
        row.outstandingAmount,
        row.pendingFollowUps,
        row.overdueFollowUps,
        row.conversionRate,
        row.status,
      ].map(escape).join(','));
    });
    return lines.join('\n');
  }

  async exportPerformance(actor, query = {}) {
    const rows = await this.listPerformance(actor, query);
    return {
      filename: `sales-team-performance-${new Date().toISOString().slice(0, 10)}.csv`,
      contentType: 'text/csv',
      body: this.toCsv(rows),
    };
  }
}

module.exports = new SalesTeamPerformanceService();
