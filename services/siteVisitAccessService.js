'use strict';

const { ROLES, SALES_ROLES } = require('../constants/hierarchy');
const { canManageSiteVisits } = require('../constants/salesCapabilities');
const hierarchyService = require('./hierarchyService');

class SiteVisitAccessService {
  plainRecord(record) {
    return record?.get ? record.get({ plain: true }) : record;
  }

  isAdmin(actor) {
    return actor?.role === ROLES.ADMIN;
  }

  isCustomer(actor) {
    return actor?.role === ROLES.CUSTOMER;
  }

  isSalesActor(actor) {
    return SALES_ROLES.includes(actor?.role);
  }

  hasManageCapability(actor) {
    return canManageSiteVisits(actor?.role);
  }

  resolveEffectiveAssigneeId(record) {
    const plain = this.plainRecord(record);
    const assigneeId = plain.assigneeUserId
      || plain.meeting?.assigneeUserId
      || plain.enquiry?.assigneeUserId
      || null;
    return assigneeId != null ? Number(assigneeId) : null;
  }

  async getAccessibleAssigneeIds(actor) {
    if (this.isAdmin(actor)) return null;
    if (this.isCustomer(actor) || !this.hasManageCapability(actor)) return [];
    const teamIds = await hierarchyService.getDescendantIds(actor.id, SALES_ROLES);
    return [Number(actor.id), ...teamIds.map(Number)];
  }

  async canAccessAssignee(actor, assigneeUserId) {
    if (!actor || !assigneeUserId) return false;
    if (this.isAdmin(actor)) return true;

    const assigneeId = Number(assigneeUserId);
    const actorId = Number(actor.id);

    if (assigneeId === actorId) return true;

    const accessibleIds = await this.getAccessibleAssigneeIds(actor);
    if (accessibleIds.includes(assigneeId)) return true;

    const assigneeTeamIds = await hierarchyService.getDescendantIds(assigneeId, SALES_ROLES);
    if (assigneeTeamIds.includes(actorId)) return true;

    return hierarchyService.canAccessUser(actor, assigneeId);
  }

  async canViewSiteVisit(actor, record) {
    const plain = this.plainRecord(record);
    if (!actor || !plain) return false;
    if (this.isAdmin(actor)) return true;
    if (this.isCustomer(actor)) {
      return Number(plain.customerUserId) === Number(actor.id);
    }
    if (!this.hasManageCapability(actor)) return false;

    const assigneeUserId = this.resolveEffectiveAssigneeId(record);
    if (!assigneeUserId) return false;
    return this.canAccessAssignee(actor, assigneeUserId);
  }

  async canManageSiteVisit(actor, record) {
    if (this.isAdmin(actor)) return true;
    return this.canViewSiteVisit(actor, record);
  }

  async assertCanView(actor, record) {
    if (!record) throw new Error('SITE_VISIT_NOT_FOUND');
    if (!(await this.canViewSiteVisit(actor, record))) {
      throw new Error('ACCESS_DENIED');
    }
  }

  async assertCanManage(actor, record) {
    if (!record) throw new Error('SITE_VISIT_NOT_FOUND');
    if (!(await this.canManageSiteVisit(actor, record))) {
      throw new Error('ACCESS_DENIED');
    }
  }
}

module.exports = new SiteVisitAccessService();
