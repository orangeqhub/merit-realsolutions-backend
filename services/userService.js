'use strict';
const crypto = require('crypto');
const { Op } = require('sequelize');
const { User, sequelize } = require('../models');
const {
  ROLES,
  EMPLOYEE_ROLES,
  EMPLOYEE_CODE_PREFIX,
  ROLE_LABELS,
  USER_STATUSES,
  MANAGER_ROLE_FOR,
} = require('../constants/hierarchy');
const hierarchyService = require('./hierarchyService');
const appNotificationService = require('./appNotificationService');
const { assertPasswordPolicy } = require('../utils/passwordPolicy');

const CREATOR_INCLUDE = {
  model: User,
  as: 'creator',
  attributes: ['id', 'name', 'employeeCode', 'role', 'username'],
};

const MANAGER_INCLUDE = {
  model: User,
  as: 'manager',
  attributes: ['id', 'name', 'employeeCode', 'role', 'username'],
};

class UserService {
  async notifyUserEvent(user, actor, payload) {
    try {
      await appNotificationService.notify({
        recipientUserId: user.id,
        recipientRole: user.role,
        senderUserId: actor?.id || null,
        entityType: 'USER',
        entityId: user.id,
        ...payload,
      });
    } catch {
      // Notification delivery should not block user operations.
    }
  }

  async sendUserCreatedNotification(user, actor) {
    if (user.role === ROLES.CUSTOMER) return;

    const roleLabel = ROLE_LABELS[user.role] || user.role;
    await this.notifyUserEvent(user, actor, {
      eventType: 'USER_CREATED',
      title: 'Account Created',
      message: `Your ${roleLabel} account has been created. Please sign in and set your permanent password.`,
      level: 'SUCCESS',
      priority: 'HIGH',
    });
  }

  normalizeMobile(mobile) {
    if (mobile === null || mobile === undefined || mobile === '') return null;
    const digits = String(mobile).replace(/\D/g, '');
    if (!digits) return null;
    if (digits.length === 12 && digits.startsWith('91')) return digits.slice(2);
    if (digits.length === 11 && digits.startsWith('0')) return digits.slice(1);
    if (digits.length >= 10) return digits.slice(-10);
    return digits;
  }

  async findUserByMobile(mobile, excludeUserId = null, transaction) {
    const normalized = this.normalizeMobile(mobile);
    if (!normalized) return null;

    const where = {
      [Op.and]: [
        sequelize.where(
          sequelize.fn(
            'RIGHT',
            sequelize.fn(
              'REGEXP_REPLACE',
              sequelize.col('mobile'),
              '[^0-9]',
              '',
              'g'
            ),
            10
          ),
          normalized
        ),
      ],
    };

    if (excludeUserId) {
      where.id = { [Op.ne]: excludeUserId };
    }

    return User.findOne({ where, transaction });
  }

  async assertMobileAvailable(mobile, excludeUserId = null, transaction) {
    const normalized = this.normalizeMobile(mobile);
    if (!normalized) return null;

    const existing = await this.findUserByMobile(normalized, excludeUserId, transaction);
    if (existing) {
      throw new Error('MOBILE_ALREADY_EXISTS');
    }

    return normalized;
  }

  async assertUsernameAvailable(username, excludeUserId = null, transaction) {
    if (!username) return null;
    const normalized = String(username).toLowerCase().trim();
    const where = { username: normalized };
    if (excludeUserId) where.id = { [Op.ne]: excludeUserId };
    const existing = await User.findOne({ where, transaction });
    if (existing) throw new Error('USERNAME_ALREADY_EXISTS');
    return normalized;
  }

  generateTempPassword(length = 10) {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789!@#';
    let result = '';
    const bytes = crypto.randomBytes(length);
    for (let i = 0; i < length; i += 1) {
      result += chars[bytes[i] % chars.length];
    }
    return result;
  }

  async generateEmployeeCode(role, transaction) {
    const prefix = EMPLOYEE_CODE_PREFIX[role];
    if (!prefix) return null;

    const last = await User.findOne({
      where: { role, employeeCode: { [Op.like]: `${prefix}-%` } },
      order: [['id', 'DESC']],
      transaction,
    });

    if (!last?.employeeCode) return `${prefix}-0001`;
    const num = parseInt(String(last.employeeCode).replace(`${prefix}-`, ''), 10);
    const next = Number.isNaN(num) ? 1 : num + 1;
    return `${prefix}-${String(next).padStart(4, '0')}`;
  }

  buildUsername(employeeCode, mobile) {
    if (employeeCode) {
      return employeeCode.toLowerCase().replace(/[^a-z0-9]/g, '');
    }
    const digits = String(mobile || '').replace(/\D/g, '');
    return `cust${digits.slice(-10) || Date.now()}`;
  }

  async ensureUniqueUsername(baseUsername, transaction) {
    let username = baseUsername;
    let suffix = 1;
    while (await User.findOne({ where: { username }, transaction })) {
      username = `${baseUsername}${suffix}`;
      suffix += 1;
    }
    return username;
  }

  formatUser(user, extras = {}) {
    if (!user) return null;
    const plain = user.get ? user.get({ plain: true }) : user;
    delete plain.password;
    return {
      ...plain,
      roleLabel: ROLE_LABELS[plain.role] || plain.role,
      ...extras,
    };
  }

  async listUsers(actor, query = {}) {
    const { role, status, search, page = 1, limit = 20 } = query;
    const where = {};

    if (role) where.role = role;
    if (status) where.status = status;

    if (search) {
      where[Op.or] = [
        { name: { [Op.iLike]: `%${search}%` } },
        { email: { [Op.iLike]: `%${search}%` } },
        { mobile: { [Op.iLike]: `%${search}%` } },
        { username: { [Op.iLike]: `%${search}%` } },
        { employeeCode: { [Op.iLike]: `%${search}%` } },
      ];
    }

    if (actor.role !== ROLES.ADMIN) {
      const visibleIds = await hierarchyService.getVisibleUserIds(actor);
      where.id = { [Op.in]: visibleIds.length ? visibleIds : [0] };
    }

    const offset = (Math.max(Number(page), 1) - 1) * Number(limit);
    const { rows, count } = await User.findAndCountAll({
      where,
      include: [CREATOR_INCLUDE, MANAGER_INCLUDE],
      order: [['createdAt', 'DESC']],
      limit: Number(limit),
      offset,
    });

    return {
      items: rows.map((u) => this.formatUser(u)),
      pagination: {
        total: count,
        page: Number(page),
        limit: Number(limit),
        totalPages: Math.ceil(count / Number(limit)) || 1,
      },
    };
  }

  async getUserById(id, actor = null) {
    const user = await User.findByPk(id, {
      include: [CREATOR_INCLUDE, MANAGER_INCLUDE],
    });
    if (!user) throw new Error('USER_NOT_FOUND');
    if (actor && !(await hierarchyService.canAccessUser(actor, id))) {
      throw new Error('ACCESS_DENIED');
    }
    return this.formatUser(user);
  }

  async createUser(payload, actor) {
    const { role, managerId } = payload;

    if (!hierarchyService.canCreateRole(actor.role, role)) {
      throw new Error('CREATE_NOT_ALLOWED');
    }

    let manager = null;
    if (managerId) {
      manager = await User.findByPk(managerId);
      hierarchyService.validateManagerForRole(role, manager);
    } else if (MANAGER_ROLE_FOR[role]) {
      throw new Error('MANAGER_REQUIRED');
    }

    const normalizedMobile = this.normalizeMobile(payload.mobile);

    const tx = await sequelize.transaction();
    try {
      await this.assertMobileAvailable(normalizedMobile, null, tx);

      let plainPassword = payload.password;
      let mustChangePassword = false;
      let employeeCode = null;
      let username = payload.username;

      if (EMPLOYEE_ROLES.includes(role) || role === ROLES.CHANNEL_AGENT) {
        employeeCode = await this.generateEmployeeCode(role, tx);
        plainPassword = plainPassword || this.generateTempPassword();
        mustChangePassword = true;
        username = username || this.buildUsername(employeeCode, payload.mobile);
      } else if (role === ROLES.CUSTOMER) {
        plainPassword = plainPassword || this.generateTempPassword();
        mustChangePassword = !payload.password;
        username = username || this.buildUsername(null, payload.mobile);
      } else {
        plainPassword = plainPassword || this.generateTempPassword();
        mustChangePassword = !payload.password;
        username = username || payload.email?.split('@')[0] || `admin${Date.now()}`;
      }

      if (payload.username) {
        username = await this.assertUsernameAvailable(String(payload.username).toLowerCase(), null, tx);
      } else {
        username = await this.ensureUniqueUsername(String(username).toLowerCase(), tx);
      }

      const customerFields = role === ROLES.CUSTOMER ? {
        alternateMobile: this.normalizeMobile(payload.alternateMobile),
        gender: payload.gender || null,
        dateOfBirth: payload.dateOfBirth || null,
        occupation: payload.occupation || null,
        pincode: payload.pincode || null,
        aadhaarNumber: payload.aadhaarNumber || null,
        panNumber: payload.panNumber || null,
        customerType: payload.customerType || null,
        customerNotes: payload.customerNotes || payload.notes || null,
        createdByRole: payload.createdByRole || actor.role,
      } : {};

      const agentFields = role === ROLES.CHANNEL_AGENT ? {
        agencyName: payload.agencyName || null,
        gstNumber: payload.gstNumber || null,
        panNumber: payload.panNumber || null,
        aadhaarNumber: payload.aadhaarNumber || null,
        reraNumber: payload.reraNumber || null,
        bankAccountNumber: payload.bankAccountNumber || null,
        bankIfsc: payload.bankIfsc || null,
        bankName: payload.bankName || null,
        bankAccountHolder: payload.bankAccountHolder || null,
        customerNotes: payload.customerNotes || payload.notes || null,
        createdByRole: payload.createdByRole || actor.role,
      } : {};

      const user = await User.create({
        employeeCode,
        name: payload.name,
        mobile: normalizedMobile,
        email: payload.email || null,
        username,
        password: plainPassword,
        role,
        managerId: managerId || null,
        createdBy: actor.id,
        areaId: payload.areaId || null,
        status: payload.status || 'ACTIVE',
        mustChangePassword,
        isFirstLogin: mustChangePassword,
        address: payload.address || null,
        city: payload.city || null,
        state: payload.state || null,
        ...customerFields,
        ...agentFields,
      }, { transaction: tx });

      await tx.commit();

      await this.sendUserCreatedNotification(user, actor);

      const formatted = this.formatUser(user, {
        credentials: EMPLOYEE_ROLES.includes(role) || role === ROLES.CUSTOMER || role === ROLES.CHANNEL_AGENT
          ? {
            employeeCode,
            username,
            temporaryPassword: plainPassword,
            whatsAppMessage: hierarchyService.buildWhatsAppCredentialMessage(user, plainPassword),
          }
          : undefined,
      });

      return formatted;
    } catch (error) {
      await tx.rollback();
      throw error;
    }
  }

  async updateUser(id, payload, actor) {
    const user = await User.findByPk(id);
    if (!user) throw new Error('USER_NOT_FOUND');
    if (user.role === ROLES.CUSTOMER) {
      return this.updateCustomerUser(id, payload, actor);
    }
    if (!(await hierarchyService.canAccessUser(actor, id)) && actor.role !== ROLES.ADMIN) {
      throw new Error('ACCESS_DENIED');
    }
    if (actor.role !== ROLES.ADMIN && user.role !== ROLES.CUSTOMER) {
      throw new Error('UPDATE_NOT_ALLOWED');
    }

    const allowed = ['name', 'mobile', 'email', 'address', 'city', 'state', 'areaId'];
    if (actor.role === ROLES.ADMIN) {
      allowed.push('role', 'managerId', 'status');
    }

    const updates = {};
    allowed.forEach((key) => {
      if (payload[key] !== undefined) updates[key] = payload[key];
    });

    if (updates.managerId) {
      const manager = await User.findByPk(updates.managerId);
      hierarchyService.validateManagerForRole(user.role, manager);
    }

    if (updates.mobile !== undefined) {
      updates.mobile = await this.assertMobileAvailable(updates.mobile, user.id);
    }

    await user.update(updates);
    return this.getUserById(id, actor);
  }

  async updateCustomerUser(id, payload, actor) {
    const user = await User.findByPk(id);
    if (!user) throw new Error('USER_NOT_FOUND');
    if (user.role !== ROLES.CUSTOMER) throw new Error('UPDATE_NOT_ALLOWED');
    if (!(await hierarchyService.canAccessCustomer(actor, user)) && actor.role !== ROLES.ADMIN) {
      throw new Error('ACCESS_DENIED');
    }

    const allowed = [
      'name', 'mobile', 'email', 'address', 'city', 'state', 'pincode',
      'alternateMobile', 'gender', 'dateOfBirth', 'occupation',
      'aadhaarNumber', 'panNumber', 'customerType', 'customerNotes',
    ];

    const updates = {};
    allowed.forEach((key) => {
      if (payload[key] !== undefined) updates[key] = payload[key];
    });
    if (payload.notes !== undefined) updates.customerNotes = payload.notes;

    if (updates.mobile !== undefined) {
      updates.mobile = await this.assertMobileAvailable(updates.mobile, user.id);
    }
    if (updates.alternateMobile !== undefined) {
      updates.alternateMobile = this.normalizeMobile(updates.alternateMobile);
    }

    if (actor.role === ROLES.ADMIN && payload.managerId !== undefined) {
      updates.managerId = payload.managerId;
    }

    await user.update(updates);

    if (user.role === ROLES.CUSTOMER) {
      await this.notifyUserEvent(user, actor, {
        eventType: 'CUSTOMER_UPDATED',
        title: 'Profile Updated',
        message: 'Your customer profile has been updated.',
        level: 'INFO',
        priority: 'LOW',
      });
    }

    return this.formatUser(user);
  }

  async setStatus(id, status, actor) {
    const user = await User.findByPk(id);
    if (!user) throw new Error('USER_NOT_FOUND');

    if (user.role === ROLES.CUSTOMER) {
      if (!(await hierarchyService.canAccessCustomer(actor, user)) && actor.role !== ROLES.ADMIN) {
        throw new Error('ACCESS_DENIED');
      }
      if (actor.role !== ROLES.ADMIN && !['ACTIVE', 'INACTIVE'].includes(status)) {
        throw new Error('ACCESS_DENIED');
      }
    } else if (actor.role !== ROLES.ADMIN) {
      throw new Error('ACCESS_DENIED');
    }

    if (!USER_STATUSES.includes(status)) throw new Error('INVALID_STATUS');
    const previousStatus = user.status;
    await user.update({ status });

    if (previousStatus !== status) {
      const eventType = status === 'ACTIVE' ? 'USER_ACTIVATED' : 'USER_DEACTIVATED';
      const title = status === 'ACTIVE' ? 'Account Activated' : 'Account Deactivated';
      const message = status === 'ACTIVE'
        ? 'Your account has been activated. You can sign in again.'
        : 'Your account has been deactivated. Contact support if you need assistance.';
      await this.notifyUserEvent(user, actor, {
        eventType,
        title,
        message,
        level: status === 'ACTIVE' ? 'SUCCESS' : 'WARNING',
        priority: 'HIGH',
      });
    }

    return this.formatUser(user);
  }

  async resetPassword(id, actor, { forceChange = true } = {}) {
    const user = await User.findByPk(id);
    if (!user) throw new Error('USER_NOT_FOUND');
    if (user.role === ROLES.CUSTOMER) {
      return this.resetCustomerPassword(id, actor, { forceChange });
    }
    if (actor.role !== ROLES.ADMIN) throw new Error('ACCESS_DENIED');

    const plainPassword = this.generateTempPassword();
    await user.update({
      password: plainPassword,
      mustChangePassword: forceChange,
      isFirstLogin: forceChange,
    });

    await this.notifyUserEvent(user, actor, {
      eventType: 'PASSWORD_RESET',
      title: 'Password Reset',
      message: 'Your password has been reset. Sign in with your new temporary password and set a permanent password.',
      level: 'WARNING',
      priority: 'URGENT',
    });

    return {
      user: this.formatUser(user),
      credentials: {
        username: user.username,
        employeeCode: user.employeeCode,
        temporaryPassword: plainPassword,
        whatsAppMessage: hierarchyService.buildWhatsAppCredentialMessage(user, plainPassword),
      },
    };
  }

  async resetCustomerPassword(id, actor, { password, forceChange = true } = {}) {
    const user = await User.findByPk(id);
    if (!user) throw new Error('USER_NOT_FOUND');
    if (user.role !== ROLES.CUSTOMER) throw new Error('ACCESS_DENIED');
    if (!(await hierarchyService.canAccessCustomer(actor, user)) && actor.role !== ROLES.ADMIN) {
      throw new Error('ACCESS_DENIED');
    }

    const plainPassword = password || this.generateTempPassword();
    await user.update({
      password: plainPassword,
      mustChangePassword: forceChange,
      isFirstLogin: forceChange,
    });

    await this.notifyUserEvent(user, actor, {
      eventType: 'PASSWORD_RESET',
      title: 'Password Reset',
      message: 'Your password has been reset. Sign in with your new temporary password and set a permanent password.',
      level: 'WARNING',
      priority: 'URGENT',
    });

    return {
      user: this.formatUser(user),
      credentials: {
        username: user.username,
        temporaryPassword: plainPassword,
        whatsAppMessage: hierarchyService.buildWhatsAppCredentialMessage(user, plainPassword),
      },
    };
  }

  async changePassword(userId, currentPassword, newPassword, confirmPassword = newPassword) {
    const authService = require('./authService');
    return authService.changePassword(userId, currentPassword, newPassword, confirmPassword);
  }

  async deleteUser(id, actor) {
    if (actor.role !== ROLES.ADMIN) throw new Error('ACCESS_DENIED');

    const user = await User.findByPk(id);
    if (!user) throw new Error('USER_NOT_FOUND');
    if (user.role === ROLES.ADMIN) throw new Error('CANNOT_DELETE_ADMIN');

    const userId = Number(id);

    if (EMPLOYEE_ROLES.includes(user.role)) {
      const teamCount = await User.count({ where: { managerId: userId } });
      if (teamCount > 0) throw new Error('USER_HAS_TEAM_MEMBERS');
    }

    const {
      PartnerCustomerAssignment,
      PartnerLead,
      PartnerMeeting,
      PartnerFollowup,
      PropertyEnquiry,
      SiteVisitRequest,
      Booking,
      Payment,
      LeadLifecycle,
      LeadLifecycleHistory,
      CustomerSalesJourney,
      SalesFollowUp,
      SalesNegotiation,
      SalesTimelineEvent,
      SaleLegalDocument,
      CustomerWishlist,
      SiteVisitVehicleRequest,
      SiteVisitAssignment,
      SiteVisitStatusHistory,
      SiteVisitNote,
      SalesAreaAssignment,
      SalesPropertyAssignment,
      SalesVentureAssignment,
      PartnerPropertyAssignment,
      PartnerVentureAssignment,
    } = require('../models');

    const tx = await sequelize.transaction();
    try {
      if (user.role === ROLES.CUSTOMER) {
        const lifecycles = await LeadLifecycle.findAll({
          where: { customerId: userId },
          attributes: ['id'],
          transaction: tx,
        });
        const lifecycleIds = lifecycles.map((row) => row.id);
        if (lifecycleIds.length) {
          await LeadLifecycleHistory.destroy({
            where: { leadLifecycleId: { [Op.in]: lifecycleIds } },
            transaction: tx,
          });
          await LeadLifecycle.destroy({
            where: { id: { [Op.in]: lifecycleIds } },
            transaction: tx,
          });
        }

        await PartnerCustomerAssignment.destroy({
          where: { [Op.or]: [{ customerUserId: userId }, { assigneeUserId: userId }] },
          transaction: tx,
        });

        const leadIds = (await PartnerLead.findAll({
          where: { [Op.or]: [{ customerUserId: userId }, { assigneeUserId: userId }] },
          attributes: ['id'],
          transaction: tx,
        })).map((row) => row.id);

        if (leadIds.length) {
          await PartnerFollowup.destroy({ where: { leadId: { [Op.in]: leadIds } }, transaction: tx });
          await PartnerLead.destroy({ where: { id: { [Op.in]: leadIds } }, transaction: tx });
        }

        const siteVisits = await SiteVisitRequest.findAll({
          where: { customerUserId: userId },
          attributes: ['id', 'partnerMeetingId'],
          transaction: tx,
        });
        if (siteVisits.length) {
          const siteVisitIds = siteVisits.map((row) => row.id);
          const meetingIds = siteVisits.map((row) => row.partnerMeetingId).filter(Boolean);
          await SiteVisitVehicleRequest.destroy({ where: { siteVisitRequestId: { [Op.in]: siteVisitIds } }, transaction: tx });
          await SiteVisitAssignment.destroy({ where: { siteVisitRequestId: { [Op.in]: siteVisitIds } }, transaction: tx });
          await SiteVisitStatusHistory.destroy({ where: { siteVisitRequestId: { [Op.in]: siteVisitIds } }, transaction: tx });
          await SiteVisitNote.destroy({ where: { siteVisitRequestId: { [Op.in]: siteVisitIds } }, transaction: tx });
          await SiteVisitRequest.destroy({ where: { id: { [Op.in]: siteVisitIds } }, transaction: tx });
          if (meetingIds.length) {
            await PartnerMeeting.destroy({ where: { id: { [Op.in]: meetingIds } }, transaction: tx });
          }
        }

        await Promise.all([
          PartnerMeeting.destroy({ where: { customerUserId: userId }, transaction: tx }),
          PropertyEnquiry.destroy({ where: { customerUserId: userId }, transaction: tx }),
          SalesFollowUp.destroy({ where: { customerUserId: userId }, transaction: tx }),
          SalesNegotiation.destroy({ where: { customerUserId: userId }, transaction: tx }),
          SalesTimelineEvent.destroy({ where: { customerUserId: userId }, transaction: tx }),
          SaleLegalDocument.destroy({ where: { customerUserId: userId }, transaction: tx }),
          CustomerSalesJourney.destroy({ where: { customerUserId: userId }, transaction: tx }),
          CustomerWishlist.destroy({ where: { customerUserId: userId }, transaction: tx }),
        ]);

        const bookingIds = (await Booking.findAll({
          where: { customerUserId: userId },
          attributes: ['id'],
          transaction: tx,
        })).map((row) => row.id);

        if (bookingIds.length) {
          await Payment.destroy({ where: { bookingId: { [Op.in]: bookingIds } }, transaction: tx });
          await Booking.destroy({ where: { id: { [Op.in]: bookingIds } }, transaction: tx });
        }
      } else if (EMPLOYEE_ROLES.includes(user.role)) {
        await Promise.all([
          PartnerCustomerAssignment.destroy({ where: { assigneeUserId: userId }, transaction: tx }),
          PartnerLead.update({ assigneeUserId: null }, { where: { assigneeUserId: userId }, transaction: tx }),
          PartnerMeeting.update({ assigneeUserId: null }, { where: { assigneeUserId: userId }, transaction: tx }),
          PropertyEnquiry.update({ assigneeUserId: null }, { where: { assigneeUserId: userId }, transaction: tx }),
          SiteVisitRequest.update({ assigneeUserId: null }, { where: { assigneeUserId: userId }, transaction: tx }),
          Booking.update({ assigneeUserId: null }, { where: { assigneeUserId: userId }, transaction: tx }),
          SalesFollowUp.update({ assigneeUserId: null }, { where: { assigneeUserId: userId }, transaction: tx }),
          SalesNegotiation.update({ assigneeUserId: null }, { where: { assigneeUserId: userId }, transaction: tx }),
          CustomerSalesJourney.update({ assigneeUserId: null }, { where: { assigneeUserId: userId }, transaction: tx }),
          SalesAreaAssignment.destroy({ where: { assigneeUserId: userId }, transaction: tx }),
          SalesPropertyAssignment.destroy({ where: { assigneeUserId: userId }, transaction: tx }),
          SalesVentureAssignment.destroy({ where: { assigneeUserId: userId }, transaction: tx }),
          PartnerPropertyAssignment.destroy({ where: { assigneeUserId: userId }, transaction: tx }),
          PartnerVentureAssignment.destroy({ where: { assigneeUserId: userId }, transaction: tx }),
        ]);
      }

      await user.destroy({ transaction: tx });
      await tx.commit();
      return { id: userId };
    } catch (error) {
      await tx.rollback();
      if (error.name === 'SequelizeForeignKeyConstraintError') {
        throw new Error('USER_HAS_DEPENDENCIES');
      }
      throw error;
    }
  }

  async listSalesUsersForAssignment(roleFilter = null) {
      const where = { role: { [Op.in]: [...EMPLOYEE_ROLES, ROLES.CHANNEL_AGENT] }, status: 'ACTIVE' };
    if (roleFilter) where.role = roleFilter;
    const rows = await User.findAll({
      where,
      attributes: ['id', 'name', 'employeeCode', 'role', 'username', 'mobile'],
      order: [['name', 'ASC']],
    });
    return rows.map((u) => this.formatUser(u));
  }

  prepareWhatsAppPayload(userId, actor) {
    return {
      integrationStatus: 'NOT_CONFIGURED',
      message: 'WhatsApp API integration will be connected here.',
      userId,
      requestedBy: actor.id,
    };
  }
}

module.exports = new UserService();
