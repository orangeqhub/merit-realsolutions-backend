'use strict';

const { User } = require('../models');
const userService = require('./userService');
const salesAssignmentService = require('./salesAssignmentService');
const salesCrmService = require('./salesCrmService');
const appNotificationService = require('./appNotificationService');
const propertyRepository = require('../repositories/propertyRepository');
const legacyCustomerFacade = require('./customer/legacyCustomerFacade');
const { ROLES } = require('../constants/hierarchy');

class WebsiteCustomerService {
  async getSystemActor() {
    const admin = await User.findOne({
      where: { role: ROLES.ADMIN, status: 'ACTIVE' },
      order: [['id', 'ASC']],
    });
    if (!admin) throw new Error('SYSTEM_ADMIN_NOT_FOUND');
    return admin;
  }

  async registerFromWebsite(payload) {
    const actor = await this.getSystemActor();
    const normalizedMobile = userService.normalizeMobile(payload.mobile);

    const existing = await User.findOne({
      where: {
        role: ROLES.CUSTOMER,
        mobile: normalizedMobile,
      },
    });
    if (existing) throw new Error('CUSTOMER_ALREADY_EXISTS');

    let assigneeUserId = null;
    if (payload.propertyUuid) {
      const property = await propertyRepository.findByUuid(payload.propertyUuid);
      if (property) {
        const assignment = await salesAssignmentService.resolvePropertyAssignee(property);
        assigneeUserId = assignment.assigneeUserId;
      }
    }

    const plainPassword = userService.generateTempPassword();
    const created = await userService.createUser({
      name: payload.name.trim(),
      mobile: normalizedMobile,
      email: payload.email || null,
      city: payload.city || null,
      role: ROLES.CUSTOMER,
      password: plainPassword,
      createdByRole: 'WEBSITE',
      customerNotes: payload.message || payload.notes || 'Registered via website booking flow.',
    }, actor);

    await legacyCustomerFacade.afterLegacyCustomerCreated(created, {
      actorUserId: actor.id,
      customerType: 'BUYER',
      notes: payload.message || payload.notes || null,
    });

    if (assigneeUserId) {
      try {
        await salesCrmService.assignCustomer(
          created.id,
          { assigneeUserId, notes: 'Auto-assigned from website registration.' },
          actor.id
        );
      } catch {
        // Best-effort assignment.
      }
    }

    try {
      await appNotificationService.notify({
        eventType: 'CUSTOMER_CREATED',
        recipientUserId: created.id,
        recipientRole: ROLES.CUSTOMER,
        senderUserId: actor.id,
        title: 'Welcome to Merit Real Solutions',
        message: 'Your customer account has been created. Please log in with the credentials provided.',
        level: 'SUCCESS',
        priority: 'MEDIUM',
        entityType: 'USER',
        entityId: created.id,
      });
      await appNotificationService.notifyAdmins({
        eventType: 'CUSTOMER_CREATED',
        senderUserId: actor.id,
        title: 'New Website Customer',
        message: `${created.name} registered via the website.`,
        level: 'INFO',
        priority: 'MEDIUM',
        entityType: 'USER',
        entityId: created.id,
      });
    } catch {
      // Non-blocking notifications.
    }

    return {
      id: created.id,
      name: created.name,
      username: created.username,
      temporaryPassword: created.credentials?.temporaryPassword || null,
      mobile: created.mobile,
      email: created.email,
    };
  }
}

module.exports = new WebsiteCustomerService();
