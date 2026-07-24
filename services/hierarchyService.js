'use strict';
const { Op } = require('sequelize');
const { User } = require('../models');
const {
  ROLES,
  CREATE_PERMISSIONS,
  MANAGER_ROLE_FOR,
  VISIBLE_ROLES,
  EMPLOYEE_ROLES,
} = require('../constants/hierarchy');

class HierarchyService {
  canCreateRole(actorRole, targetRole) {
    const allowed = CREATE_PERMISSIONS[actorRole] || [];
    return allowed.includes(targetRole);
  }

  validateManagerForRole(targetRole, manager) {
    if (!EMPLOYEE_ROLES.includes(targetRole) && targetRole !== ROLES.CUSTOMER) {
      return true;
    }
    const requiredManagerRole = MANAGER_ROLE_FOR[targetRole];
    if (!requiredManagerRole) {
      return true;
    }
    if (!manager) {
      throw new Error('MANAGER_REQUIRED');
    }
    if (manager.role !== requiredManagerRole) {
      throw new Error('INVALID_MANAGER_ROLE');
    }
    return true;
  }

  async getDirectReportIds(userId) {
    const rows = await User.findAll({
      where: { managerId: userId },
      attributes: ['id'],
    });
    return rows.map((r) => r.id);
  }

  async getDescendantIds(userId, rolesFilter = null) {
    const ids = new Set();
    const queue = [userId];

    while (queue.length) {
      const currentId = queue.shift();
      const where = { managerId: currentId };
      if (rolesFilter?.length) {
        where.role = { [Op.in]: rolesFilter };
      }
      const children = await User.findAll({ where, attributes: ['id', 'role'] });
      children.forEach((child) => {
        if (!ids.has(child.id)) {
          ids.add(child.id);
          queue.push(child.id);
        }
      });
    }

    return [...ids];
  }

  async getVisibleUserIds(actor) {
    if (!actor) return [];
    if (actor.role === ROLES.ADMIN) {
      return null;
    }

    const visibleRoles = VISIBLE_ROLES[actor.role] || [];
    const descendantIds = await this.getDescendantIds(actor.id, visibleRoles);

    if (actor.role === ROLES.AREA_BUSINESS_EXECUTIVE || actor.role === ROLES.CHANNEL_AGENT) {
      const ownCustomers = await User.findAll({
        where: { createdBy: actor.id, role: ROLES.CUSTOMER },
        attributes: ['id'],
      });
      ownCustomers.forEach((c) => descendantIds.push(c.id));
    }

    if ([ROLES.AREA_BUSINESS_PARTNER, ROLES.AREA_BUSINESS_COORDINATOR].includes(actor.role)) {
      const createdCustomers = await User.findAll({
        where: { createdBy: actor.id, role: ROLES.CUSTOMER },
        attributes: ['id'],
      });
      createdCustomers.forEach((c) => {
        if (!descendantIds.includes(c.id)) descendantIds.push(c.id);
      });
    }

    return [...new Set(descendantIds)];
  }

  async canAccessUser(actor, targetUserId) {
    if (!actor || !targetUserId) return false;
    if (actor.role === ROLES.ADMIN) return true;
    if (Number(actor.id) === Number(targetUserId)) return true;

    const visibleIds = await this.getVisibleUserIds(actor);
    if (visibleIds === null) return true;
    return visibleIds.includes(Number(targetUserId));
  }

  buildWhatsAppCredentialMessage(user, plainPassword) {
    const roleLabel = user.role?.replace(/_/g, ' ') || 'User';
    if (user.role === ROLES.CUSTOMER) {
      return (
        `Merit Real Solutions — Customer Portal Login\n\n`
        + `Name: ${user.name}\n`
        + `Username: ${user.username}\n`
        + `Temporary Password: ${plainPassword}\n\n`
        + `Login at the customer portal and change your password after first sign in.`
      );
    }
    return (
      `Merit Real Solutions — Your Login Credentials\n\n`
      + `Name: ${user.name}\n`
      + `Role: ${roleLabel}\n`
      + `Employee Code: ${user.employeeCode || '—'}\n`
      + `Username: ${user.username}\n`
      + `Temporary Password: ${plainPassword}\n\n`
      + `Please log in and change your password immediately.`
    );
  }

  async getAccessibleCustomerCreatorIds(actor) {
    if (!actor) return [];
    if (actor.role === ROLES.ADMIN) return null;

    if (actor.role === ROLES.AREA_BUSINESS_EXECUTIVE || actor.role === ROLES.CHANNEL_AGENT) {
      return [actor.id];
    }

    if (actor.role === ROLES.AREA_BUSINESS_COORDINATOR) {
      const executiveIds = await this.getDescendantIds(actor.id, [ROLES.AREA_BUSINESS_EXECUTIVE]);
      return [...new Set([actor.id, ...executiveIds])];
    }

    if (actor.role === ROLES.AREA_BUSINESS_PARTNER) {
      const teamIds = await this.getDescendantIds(actor.id, [
        ROLES.AREA_BUSINESS_COORDINATOR,
        ROLES.AREA_BUSINESS_EXECUTIVE,
      ]);
      return [...new Set([actor.id, ...teamIds])];
    }

    return [actor.id];
  }

  async canAccessCustomer(actor, customerUser) {
    if (!actor || !customerUser) return false;
    if (customerUser.role !== ROLES.CUSTOMER) return false;
    if (actor.role === ROLES.ADMIN) return true;

    const creatorIds = await this.getAccessibleCustomerCreatorIds(actor);
    if (creatorIds === null) return true;
    return creatorIds.includes(Number(customerUser.createdBy));
  }
}

module.exports = new HierarchyService();
