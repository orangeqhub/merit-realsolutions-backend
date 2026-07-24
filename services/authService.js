'use strict';
const jwt = require('jsonwebtoken');
const { Op } = require('sequelize');
const { User } = require('../models');
const { ROLE_LABELS, ROLES, SALES_ROLES } = require('../constants/hierarchy');
const { assertPasswordPolicy } = require('../utils/passwordPolicy');

class AuthService {
  passwordVersion(user) {
    if (!user?.passwordChangedAt) return 0;
    const value = user.passwordChangedAt instanceof Date
      ? user.passwordChangedAt.getTime()
      : new Date(user.passwordChangedAt).getTime();
    return Number.isNaN(value) ? 0 : value;
  }

  formatAuthUser(user) {
    return {
      id: user.id,
      name: user.name,
      email: user.email,
      mobile: user.mobile,
      username: user.username,
      employeeCode: user.employeeCode,
      role: user.role,
      roleLabel: ROLE_LABELS[user.role] || user.role,
      status: user.status,
      managerId: user.managerId,
      createdBy: user.createdBy,
      mustChangePassword: user.mustChangePassword,
      isFirstLogin: user.isFirstLogin,
      passwordChangedAt: user.passwordChangedAt,
      lastLoginAt: user.lastLoginAt,
    };
  }

  signToken(user) {
    return jwt.sign(
      {
        id: user.id,
        role: user.role,
        username: user.username,
        managerId: user.managerId,
        passwordVersion: this.passwordVersion(user),
      },
      process.env.JWT_SECRET,
      { expiresIn: '24h' }
    );
  }

  async findUserByIdentifier(identifier) {
    const normalized = String(identifier).trim();
    return User.findOne({
      where: {
        [Op.or]: [
          { username: normalized },
          { mobile: normalized },
          { email: normalized },
        ],
      },
    });
  }

  async login(identifier, password, allowedRoles = ['ADMIN']) {
    const user = await this.findUserByIdentifier(identifier);

    if (!user) {
      throw new Error('INVALID_CREDENTIALS');
    }

    if (!allowedRoles.includes(user.role)) {
      if (allowedRoles.includes(ROLES.CUSTOMER) && SALES_ROLES.includes(user.role)) {
        throw new Error('USE_SALES_PORTAL');
      }
      if (SALES_ROLES.some((role) => allowedRoles.includes(role)) && user.role === ROLES.CUSTOMER) {
        throw new Error('USE_CUSTOMER_PORTAL');
      }
      if (allowedRoles.includes(ROLES.CHANNEL_AGENT) && (SALES_ROLES.includes(user.role) || user.role === ROLES.CUSTOMER)) {
        throw new Error(user.role === ROLES.CUSTOMER ? 'USE_CUSTOMER_PORTAL' : 'USE_SALES_PORTAL');
      }
      if ((allowedRoles.includes(ROLES.CUSTOMER) || SALES_ROLES.some((role) => allowedRoles.includes(role)))
        && user.role === ROLES.CHANNEL_AGENT) {
        throw new Error('USE_AGENT_PORTAL');
      }
      throw new Error('INVALID_CREDENTIALS');
    }

    if (['INACTIVE', 'SUSPENDED'].includes(user.status)) {
      throw new Error('ACCOUNT_INACTIVE');
    }
    if (user.status === 'PENDING') {
      throw new Error('ACCOUNT_PENDING_APPROVAL');
    }
    if (user.status === 'LOCKED') {
      throw new Error('ACCOUNT_LOCKED');
    }

    const isMatch = await user.checkPassword(password);
    if (!isMatch) {
      throw new Error('INVALID_CREDENTIALS');
    }

    await user.update({ lastLoginAt: new Date() });

    const token = this.signToken(user);

    return {
      token,
      mustChangePassword: user.mustChangePassword,
      user: this.formatAuthUser(user),
    };
  }

  async getProfile(id) {
    const user = await User.findByPk(id, {
      attributes: [
        'id', 'name', 'email', 'mobile', 'username', 'employeeCode',
        'role', 'status', 'managerId', 'createdBy', 'areaId',
        'mustChangePassword', 'isFirstLogin', 'passwordChangedAt', 'lastLoginAt',
        'address', 'city', 'state',
        'createdAt', 'updatedAt',
      ],
      include: [
        {
          model: User,
          as: 'creator',
          attributes: ['id', 'name', 'employeeCode', 'role', 'username'],
        },
        {
          model: User,
          as: 'manager',
          attributes: ['id', 'name', 'employeeCode', 'role', 'username'],
        },
      ],
    });

    if (!user) {
      throw new Error('USER_NOT_FOUND');
    }

    const plain = user.get({ plain: true });
    plain.roleLabel = ROLE_LABELS[plain.role] || plain.role;
    return plain;
  }

  async setPermanentPassword(userId, currentPassword, newPassword, confirmPassword) {
    if (newPassword !== confirmPassword) {
      throw new Error('PASSWORD_MISMATCH');
    }

    const user = await User.findByPk(userId);
    if (!user) throw new Error('USER_NOT_FOUND');

    if (!user.mustChangePassword) {
      throw new Error('PASSWORD_ALREADY_SET');
    }

    const valid = await user.checkPassword(currentPassword);
    if (!valid) throw new Error('INVALID_CURRENT_PASSWORD');

    const sameAsCurrent = await user.checkPassword(newPassword);
    if (sameAsCurrent) throw new Error('PASSWORD_SAME_AS_CURRENT');

    assertPasswordPolicy(newPassword);

    await user.update({
      password: newPassword,
      mustChangePassword: false,
      isFirstLogin: false,
      passwordChangedAt: new Date(),
    });

    const token = this.signToken(user);

    return {
      token,
      mustChangePassword: false,
      user: this.formatAuthUser(user),
    };
  }

  async changePassword(userId, currentPassword, newPassword, confirmPassword) {
    if (newPassword !== confirmPassword) {
      throw new Error('PASSWORD_MISMATCH');
    }

    const user = await User.findByPk(userId);
    if (!user) throw new Error('USER_NOT_FOUND');

    const valid = await user.checkPassword(currentPassword);
    if (!valid) throw new Error('INVALID_CURRENT_PASSWORD');

    const sameAsCurrent = await user.checkPassword(newPassword);
    if (sameAsCurrent) throw new Error('PASSWORD_SAME_AS_CURRENT');

    assertPasswordPolicy(newPassword);

    await user.update({
      password: newPassword,
      mustChangePassword: false,
      isFirstLogin: false,
      passwordChangedAt: new Date(),
    });

    try {
      const auditLogService = require('./auditLogService');
      await auditLogService.log({
        userId: user.id,
        actorId: user.id,
        action: 'PASSWORD_CHANGED',
        changes: { password: { from: '[redacted]', to: '[updated]' } },
      });
    } catch {
      // Non-blocking audit logging.
    }

    const token = this.signToken(user);

    return {
      token,
      mustChangePassword: false,
      user: this.formatAuthUser(user),
    };
  }

  async refreshToken() {
    throw new Error('REFRESH_NOT_IMPLEMENTED');
  }
}

module.exports = new AuthService();

