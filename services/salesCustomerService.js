'use strict';

const { Op } = require('sequelize');
const {
  User,
  sequelize,
  PartnerCustomerAssignment,
  PartnerLead,
  PartnerMeeting,
  PartnerFollowup,
  Property,
  Booking,
  Payment,
} = require('../models');
const userService = require('./userService');
const hierarchyService = require('./hierarchyService');
const salesCrmService = require('./salesCrmService');
const appNotificationService = require('./appNotificationService');
const legacyCustomerFacade = require('./customer/legacyCustomerFacade');
const { ROLES, ROLE_LABELS, USER_STATUSES } = require('../constants/hierarchy');

const CREATOR_INCLUDE = {
  model: User,
  as: 'creator',
  attributes: ['id', 'name', 'employeeCode', 'role', 'username', 'mobile'],
};

class SalesCustomerService {
  formatCustomer(user, extras = {}) {
    const formatted = userService.formatUser(user, extras);
    if (!formatted) return null;
    return {
      ...formatted,
      createdByRoleLabel: ROLE_LABELS[formatted.createdByRole] || formatted.createdByRole,
      notes: formatted.customerNotes || null,
    };
  }

  async buildCustomerWhere(actor, extraWhere = {}) {
    const where = { role: ROLES.CUSTOMER, ...extraWhere };
    const creatorIds = await hierarchyService.getAccessibleCustomerCreatorIds(actor);
    if (creatorIds !== null) {
      where.createdBy = { [Op.in]: creatorIds.length ? creatorIds : [0] };
    }
    return where;
  }

  async getCustomerCounts(actor) {
    const where = await this.buildCustomerWhere(actor);
    const [total, active, inactive] = await Promise.all([
      User.count({ where }),
      User.count({ where: { ...where, status: 'ACTIVE' } }),
      User.count({ where: { ...where, status: 'INACTIVE' } }),
    ]);
    return { total, active, inactive };
  }

  async listCustomers(actor, query = {}) {
    const { search, status, page = 1, limit = 20, createdBy } = query;
    const where = await this.buildCustomerWhere(actor);

    if (status) where.status = status;
    if (createdBy) where.createdBy = Number(createdBy);

    if (search) {
      where[Op.or] = [
        { name: { [Op.iLike]: `%${search}%` } },
        { mobile: { [Op.iLike]: `%${search}%` } },
        { email: { [Op.iLike]: `%${search}%` } },
        { username: { [Op.iLike]: `%${search}%` } },
        { city: { [Op.iLike]: `%${search}%` } },
      ];
    }

    const offset = (Math.max(Number(page), 1) - 1) * Number(limit);
    const { rows, count } = await User.findAndCountAll({
      where,
      include: [CREATOR_INCLUDE],
      order: [['createdAt', 'DESC']],
      limit: Number(limit),
      offset,
    });

    const customerIds = rows.map((row) => row.id);
    const assignments = customerIds.length
      ? await PartnerCustomerAssignment.findAll({
        where: { customerUserId: { [Op.in]: customerIds }, isActive: true },
        include: [{
          model: User,
          as: 'assignee',
          attributes: ['id', 'name', 'employeeCode', 'role', 'username'],
        }],
      })
      : [];

    const assignmentMap = Object.fromEntries(assignments.map((a) => [a.customerUserId, a]));

    const items = rows.map((row) => {
      const plain = this.formatCustomer(row);
      const assignment = assignmentMap[row.id];
      return {
        ...plain,
        creator: row.creator ? userService.formatUser(row.creator) : null,
        assignedTo: assignment?.assignee ? userService.formatUser(assignment.assignee) : null,
        photo: `https://ui-avatars.com/api/?name=${encodeURIComponent(row.name || 'C')}&background=1a2744&color=fff`,
      };
    });

    return {
      items,
      counts: await this.getCustomerCounts(actor),
      pagination: {
        total: count,
        page: Number(page),
        limit: Number(limit),
        totalPages: Math.ceil(count / Number(limit)) || 1,
      },
    };
  }

  async getCustomerById(actor, id) {
    const user = await User.findByPk(id, { include: [CREATOR_INCLUDE] });
    if (!user || user.role !== ROLES.CUSTOMER) throw new Error('CUSTOMER_NOT_FOUND');
    if (!(await hierarchyService.canAccessCustomer(actor, user))) throw new Error('ACCESS_DENIED');
    return this.formatCustomer(user);
  }

  async buildParentHierarchy(customer) {
    const chain = [];
    let creatorId = customer.createdBy;
    const seen = new Set();

    while (creatorId && !seen.has(creatorId)) {
      seen.add(creatorId);
      const user = await User.findByPk(creatorId, {
        attributes: ['id', 'name', 'employeeCode', 'role', 'managerId', 'username'],
      });
      if (!user) break;
      chain.push(userService.formatUser(user));
      creatorId = user.managerId;
    }

    return chain;
  }

  async getCustomerProfile(actor, id) {
    const customer = await User.findByPk(id, { include: [CREATOR_INCLUDE] });
    if (!customer || customer.role !== ROLES.CUSTOMER) throw new Error('CUSTOMER_NOT_FOUND');
    if (!(await hierarchyService.canAccessCustomer(actor, customer))) throw new Error('ACCESS_DENIED');

    const mobileMatch = customer.mobile
      ? [{ customerUserId: id }, { mobile: customer.mobile }]
      : [{ customerUserId: id }];

    const [assignment, leads, meetings, bookings] = await Promise.all([
      PartnerCustomerAssignment.findOne({
        where: { customerUserId: id, isActive: true },
        include: [{
          model: User,
          as: 'assignee',
          attributes: ['id', 'name', 'employeeCode', 'role', 'username', 'mobile'],
        }],
      }),
      PartnerLead.findAll({
        where: { [Op.or]: mobileMatch },
        include: [{
          model: Property,
          as: 'property',
          attributes: ['id', 'propertyTitle', 'propertyCode', 'city', 'uuid'],
        }],
        order: [['createdAt', 'DESC']],
      }),
      PartnerMeeting.findAll({
        where: { customerUserId: id },
        include: [{ model: Property, as: 'property', attributes: ['id', 'propertyTitle'] }],
        order: [['meetingDate', 'DESC'], ['meetingTime', 'DESC']],
      }),
      Booking.findAll({
        where: {
          [Op.or]: [
            { customerUserId: id },
            ...(customer.mobile ? [sequelize.where(
              sequelize.fn(
                'RIGHT',
                sequelize.fn('REGEXP_REPLACE', sequelize.col('mobile'), '[^0-9]', '', 'g'),
                10
              ),
              userService.normalizeMobile(customer.mobile)
            )] : []),
          ],
        },
        include: [{ model: Payment, as: 'payments' }],
        order: [['createdAt', 'DESC']],
      }).catch(() => []),
    ]);

    const leadIds = leads.map((lead) => lead.id);
    const followups = leadIds.length
      ? await PartnerFollowup.findAll({
        where: { leadId: { [Op.in]: leadIds } },
        order: [['followUpDate', 'DESC'], ['followUpTime', 'DESC']],
      })
      : [];

    const interestedProperties = [...new Map(
      leads
        .filter((lead) => lead.property)
        .map((lead) => [lead.property.id, lead.property.get({ plain: true })])
    ).values()];

    const interestedVentures = [...new Set(leads.map((lead) => lead.ventureName).filter(Boolean))];

    let payments = [];
    if (bookings.length) {
      payments = await Payment.findAll({
        where: { bookingId: { [Op.in]: bookings.map((booking) => booking.id) } },
        order: [['createdAt', 'DESC']],
      });
    }

    const parentHierarchy = await this.buildParentHierarchy(customer);
    const latestLead = leads[0] || null;
    const { buildEligibility } = require('./paymentEligibilityService');

    const bookingSummaries = bookings.map((booking) => {
      const plain = booking.get ? booking.get({ plain: true }) : booking;
      const eligibility = buildEligibility(plain, null, plain.payments || []);
      return {
        id: plain.id,
        bookingNumber: plain.bookingNumber,
        status: plain.status,
        propertyPrice: plain.propertyPrice,
        totalPaid: eligibility.totalPaid,
        remainingBalance: eligibility.remainingBalance,
        reservationExpiresAt: plain.reservationExpiresAt || plain.expiresAt,
        paymentStatus: eligibility.paymentStatus,
        progressPercent: eligibility.progressPercent,
      };
    });

    return {
      customer: this.formatCustomer(customer, {
        photo: `https://ui-avatars.com/api/?name=${encodeURIComponent(customer.name || 'C')}&background=1a2744&color=fff`,
        leadStatus: latestLead?.status || null,
      }),
      assignedSalesUser: assignment?.assignee
        ? userService.formatUser(assignment.assignee)
        : (customer.creator ? userService.formatUser(customer.creator) : null),
      parentHierarchy,
      interestedProperties,
      interestedVentures,
      leads: leads.map((lead) => salesCrmService.formatLeadRow(lead)),
      meetings: meetings.map((meeting) => salesCrmService.formatMeetingRow(meeting)),
      followups: followups.map((item) => ({
        id: item.id,
        date: item.followUpDate,
        time: item.followUpTime,
        status: item.status,
        notes: item.notes,
        leadId: item.leadId,
      })),
      bookings: bookingSummaries,
      payments: payments.map((payment) => (payment.get ? payment.get({ plain: true }) : payment)),
      financialSummary: bookingSummaries.reduce((acc, row) => ({
        propertyPrice: acc.propertyPrice + Number(row.propertyPrice || 0),
        totalPaid: acc.totalPaid + Number(row.totalPaid || 0),
        remainingBalance: acc.remainingBalance + Number(row.remainingBalance || 0),
      }), { propertyPrice: 0, totalPaid: 0, remainingBalance: 0 }),
      documents: customer.documents || [],
      notes: customer.customerNotes || '',
    };
  }

  async createCustomer(actor, payload) {
    if (!hierarchyService.canCreateRole(actor.role, ROLES.CUSTOMER)) {
      throw new Error('CREATE_NOT_ALLOWED');
    }

    const result = await userService.createUser({
      ...payload,
      role: ROLES.CUSTOMER,
      createdByRole: actor.role,
      customerNotes: payload.notes || payload.customerNotes || null,
    }, actor);

    // Customer Module runtime sync (canonical identity) — preserves User response contract
    await legacyCustomerFacade.afterLegacyCustomerCreated(result, {
      actorUserId: actor.id,
      customerType: payload.customerType || 'BUYER',
      notes: payload.notes || payload.customerNotes || null,
    });

    try {
      await salesCrmService.assignCustomer(
        result.id,
        { assigneeUserId: actor.id, notes: payload.notes || null },
        actor.id
      );
    } catch {
      // Assignment is best-effort; customer record is already created.
    }

    try {
      await appNotificationService.notify({
        eventType: 'WELCOME',
        recipientUserId: result.id,
        recipientRole: ROLES.CUSTOMER,
        senderUserId: actor.id,
        title: 'Welcome to Merit Real Solutions',
        message: 'Welcome to Merit Real Solutions. Your customer account has been created successfully.',
        level: 'SUCCESS',
        priority: 'MEDIUM',
        entityType: 'USER',
        entityId: result.id,
      });

      await appNotificationService.notify({
        eventType: 'CUSTOMER_CREATED',
        recipientUserId: actor.id,
        recipientRole: actor.role,
        senderUserId: actor.id,
        title: 'Customer Created',
        message: `Customer "${result.name}" was successfully created and assigned to you.`,
        level: 'SUCCESS',
        priority: 'MEDIUM',
        entityType: 'CUSTOMER',
        entityId: result.id,
      });
    } catch {
      // Non-blocking notification delivery.
    }

    return result;
  }

  async updateCustomer(actor, id, payload) {
    const user = await User.findByPk(id);
    if (!user || user.role !== ROLES.CUSTOMER) throw new Error('CUSTOMER_NOT_FOUND');
    if (!(await hierarchyService.canAccessCustomer(actor, user))) throw new Error('ACCESS_DENIED');

    const updated = await userService.updateCustomerUser(id, payload, actor);
    await legacyCustomerFacade.afterLegacyCustomerUpdated(updated, payload, {
      actorUserId: actor.id,
    });
    return updated;
  }

  async setCustomerStatus(actor, id, status) {
    if (!USER_STATUSES.includes(status)) throw new Error('INVALID_STATUS');

    const user = await User.findByPk(id);
    if (!user || user.role !== ROLES.CUSTOMER) throw new Error('CUSTOMER_NOT_FOUND');
    if (!(await hierarchyService.canAccessCustomer(actor, user))) throw new Error('ACCESS_DENIED');

    if (actor.role !== ROLES.ADMIN && !['ACTIVE', 'INACTIVE'].includes(status)) {
      throw new Error('INVALID_STATUS');
    }

    await user.update({ status });
    await legacyCustomerFacade.afterLegacyCustomerStatusChanged(id, status, {
      actorUserId: actor.id,
    });
    return this.formatCustomer(user);
  }

  async resetCustomerPassword(actor, id, payload = {}) {
    const user = await User.findByPk(id);
    if (!user || user.role !== ROLES.CUSTOMER) throw new Error('CUSTOMER_NOT_FOUND');
    if (!(await hierarchyService.canAccessCustomer(actor, user))) throw new Error('ACCESS_DENIED');

    return userService.resetCustomerPassword(id, actor, payload);
  }
}

module.exports = new SalesCustomerService();
