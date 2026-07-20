'use strict';

const { Op } = require('sequelize');
const {
  PartnerNotification,
  Notification,
  User,
  Property,
  PropertyEnquiry,
  PartnerLead,
  PartnerMeeting,
  Booking,
  Payment,
  SalesVentureAssignment,
} = require('../models');
const { ROLES } = require('../constants/hierarchy');
const {
  NOTIFICATION_LEVELS,
  NOTIFICATION_PRIORITIES,
  BANNER_EVENT_TYPES,
} = require('../constants/notifications');
const { resolveActionUrl, resolvePortalType } = require('../utils/notificationActionUrls');

class AppNotificationService {
  formatRelativeTime(date) {
    const value = new Date(date);
    const diffMs = Date.now() - value.getTime();
    const diffMin = Math.floor(diffMs / 60000);
    if (diffMin < 1) return 'Just now';
    if (diffMin < 60) return `${diffMin} minute${diffMin === 1 ? '' : 's'} ago`;
    const diffHr = Math.floor(diffMin / 60);
    if (diffHr < 24) return `${diffHr} hour${diffHr === 1 ? '' : 's'} ago`;
    const today = new Date();
    const yesterday = new Date(today);
    yesterday.setDate(today.getDate() - 1);
    if (value.toDateString() === today.toDateString()) {
      return `Today ${value.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}`;
    }
    if (value.toDateString() === yesterday.toDateString()) return 'Yesterday';
    return value.toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
  }

  resolveStoredFields(plain) {
    const metadata = plain.metadata || {};
    const entityType = plain.entityType || metadata.entityType || null;
    const entityId = plain.entityId ?? metadata.entityId ?? metadata.leadId ?? metadata.meetingId ?? null;
    const portalType = plain.portalType || resolvePortalType(plain.recipientType);
    const resolvedActionUrl = resolveActionUrl({
      entityType,
      entityId,
      recipientRole: plain.recipientType,
      eventType: plain.type,
      actionUrl: plain.actionUrl,
      metadata,
      portalType,
    });
    const actionUrl = resolvedActionUrl || plain.actionUrl;

    return { entityType, entityId, actionUrl, portalType };
  }

  formatNotification(row, creator = null, extras = {}) {
    const plain = row.get ? row.get({ plain: true }) : row;
    const { entityType, entityId, actionUrl, portalType } = this.resolveStoredFields(plain);

    return {
      id: plain.id,
      uuid: plain.uuid,
      title: plain.title,
      message: plain.message,
      type: plain.type,
      notificationType: plain.type,
      eventType: plain.type,
      level: plain.level || 'INFO',
      priority: plain.priority || 'MEDIUM',
      recipientUserId: plain.recipientId,
      recipientType: plain.recipientType,
      senderUserId: plain.createdBy,
      entityType,
      entityId,
      actionUrl,
      portalType,
      occurrenceCount: plain.occurrenceCount || plain.metadata?.occurrenceCount || 1,
      actionType: plain.metadata?.actionType || plain.type,
      showBanner: plain.showBanner || false,
      isRead: plain.isRead,
      metadata: plain.metadata || {},
      createdBy: plain.createdBy,
      creator: creator ? {
        id: creator.id,
        name: creator.name,
        role: creator.role,
      } : null,
      createdAt: plain.createdAt,
      updatedAt: plain.updatedAt,
      time: this.formatRelativeTime(plain.createdAt),
      category: plain.type?.replace(/_/g, ' ') || 'System',
      source: 'APP',
      entityExists: extras.entityExists,
    };
  }

  formatLegacyAdminNotification(row) {
    const plain = row.get ? row.get({ plain: true }) : row;
    const metadata = plain.metadata || {};
    const entityType = metadata.entityType || null;
    const entityId = metadata.entityId ?? null;

    return {
      id: `admin-${plain.id}`,
      uuid: plain.uuid,
      title: plain.title,
      message: plain.message,
      type: plain.type,
      notificationType: plain.type,
      eventType: plain.type,
      level: plain.type === 'PROPERTY_BOOKING' ? 'SUCCESS' : 'INFO',
      priority: plain.type === 'PROPERTY_BOOKING' ? 'HIGH' : 'MEDIUM',
      isRead: plain.isRead,
      metadata,
      entityType,
      entityId,
      createdAt: plain.createdAt,
      updatedAt: plain.updatedAt,
      time: this.formatRelativeTime(plain.createdAt),
      category: plain.type?.replace(/_/g, ' ') || 'Admin',
      source: 'LEGACY_ADMIN',
      actionUrl: resolveActionUrl({
        entityType,
        entityId,
        recipientRole: ROLES.ADMIN,
        eventType: plain.type,
        actionUrl: plain.actionUrl || metadata.actionUrl,
        metadata,
      }),
      showBanner: plain.type === 'PROPERTY_BOOKING',
    };
  }

  async checkEntityExists(entityType, entityId, metadata = {}) {
    if (!entityType || entityId == null) return true;

    const type = String(entityType).toUpperCase();
    const id = entityId;

    try {
      switch (type) {
        case 'USER':
        case 'CUSTOMER':
          return !!(await User.findByPk(id, { attributes: ['id'] }));
        case 'PROPERTY':
          return !!(await Property.findByPk(id, { attributes: ['id'] }));
        case 'LEAD':
          return !!(await PartnerLead.findByPk(id, { attributes: ['id'] }));
        case 'MEETING':
        case 'SITE_VISIT': {
          const siteVisitWorkflowService = require('./siteVisitWorkflowService');
          const request = await siteVisitWorkflowService.resolveRequest(
            metadata.siteVisitRequestId || metadata.siteVisitId || metadata.meetingId || id,
          );
          if (request) return true;
          return !!(await PartnerMeeting.findByPk(metadata.meetingId || id, { attributes: ['id'] }));
        }
        case 'PROPERTY_ENQUIRY':
          return !!(await PropertyEnquiry.findByPk(id, { attributes: ['id'] }));
        case 'BOOKING': {
          const paymentEligibilityService = require('./paymentEligibilityService');
          const booking = await paymentEligibilityService.resolveBooking(
            metadata.bookingId || metadata.bookingUuid || metadata.bookingNumber || id
          );
          return !!booking;
        }
        case 'PROPERTY_BOOKING':
          return !!(await PropertyEnquiry.findByPk(id, { attributes: ['id'] }));
        case 'PAYMENT':
          return !!(await Payment.findByPk(id, { attributes: ['id'] }));
        case 'VENTURE':
          if (metadata.ventureRef) {
            return !!(await SalesVentureAssignment.findOne({
              where: { ventureRef: metadata.ventureRef, isActive: true },
              attributes: ['id'],
            }));
          }
          return !!(await SalesVentureAssignment.findByPk(id, { attributes: ['id'] }));
        default:
          return true;
      }
    } catch {
      return true;
    }
  }

  async notify({
    eventType,
    level = 'INFO',
    priority = 'MEDIUM',
    recipientUserId,
    recipientRole,
    senderUserId = null,
    title,
    message,
    entityType = null,
    entityId = null,
    actionUrl = null,
    showBanner = null,
    metadata = {},
  }, transaction = null) {
    if (!recipientUserId || !recipientRole) {
      throw new Error('RECIPIENT_REQUIRED');
    }
    if (!NOTIFICATION_LEVELS.includes(level)) level = 'INFO';
    if (!NOTIFICATION_PRIORITIES.includes(priority)) priority = 'MEDIUM';

    const banner = showBanner ?? BANNER_EVENT_TYPES.has(eventType);
    const mergedMetadata = { ...metadata };
    const finalEntityType = entityType || mergedMetadata.entityType || null;
    const finalEntityId = entityId ?? mergedMetadata.entityId ?? mergedMetadata.leadId ?? mergedMetadata.meetingId ?? null;
    const reminderStage = mergedMetadata.reminderStage || null;

    const duplicateWhere = {
      recipientId: recipientUserId,
      type: eventType,
      entityType: finalEntityType,
      entityId: finalEntityId,
      isRead: false,
    };
    if (reminderStage) {
      duplicateWhere[Op.and] = [
        require('../models').sequelize.literal(`metadata->>'reminderStage' = '${String(reminderStage).replace(/'/g, "''")}'`),
      ];
    }
    const duplicate = await PartnerNotification.findOne({ where: duplicateWhere, transaction });
    const finalPortalType = resolvePortalType(recipientRole);
    const finalActionUrl = resolveActionUrl({
      entityType: finalEntityType,
      entityId: finalEntityId,
      recipientRole,
      eventType,
      actionUrl,
      metadata: mergedMetadata,
      portalType: finalPortalType,
    });

    if (duplicate) {
      const occurrenceCount = (duplicate.occurrenceCount || duplicate.metadata?.occurrenceCount || 1) + 1;
      await duplicate.update({
        title,
        message,
        actionUrl: finalActionUrl,
        portalType: finalPortalType,
        occurrenceCount,
        metadata: {
          ...(duplicate.metadata || {}),
          ...mergedMetadata,
          entityType: finalEntityType,
          entityId: finalEntityId,
          actionType: mergedMetadata.actionType || eventType,
          occurrenceCount,
        },
      }, { transaction });
      return duplicate;
    }

    return PartnerNotification.create({
      type: eventType,
      recipientType: recipientRole,
      recipientId: recipientUserId,
      title,
      message,
      metadata: {
        ...mergedMetadata,
        entityType: finalEntityType,
        entityId: finalEntityId,
        actionType: mergedMetadata.actionType || eventType,
      },
      createdBy: senderUserId,
      level,
      priority,
      entityType: finalEntityType,
      entityId: finalEntityId,
      actionUrl: finalActionUrl,
      portalType: finalPortalType,
      occurrenceCount: 1,
      showBanner: banner,
      isRead: false,
    }, { transaction });
  }

  async notifyMany(recipients, payload, transaction = null) {
    const rows = [];
    for (const recipient of recipients) {
      const row = await this.notify({
        ...payload,
        recipientUserId: recipient.id,
        recipientRole: recipient.role,
      }, transaction);
      rows.push(row);
    }
    return rows;
  }

  async notifyAdmins(payload, transaction = null) {
    const admins = await User.findAll({
      where: { role: ROLES.ADMIN, status: 'ACTIVE' },
      attributes: ['id', 'role'],
    });
    return this.notifyMany(admins, payload, transaction);
  }

  async buildVisibilityWhere(actor) {
    if (!actor?.id) return { id: 0 };
    return { recipientId: actor.id };
  }

  async listNotifications(actor, query = {}) {
    const page = Math.max(parseInt(query.page, 10) || 1, 1);
    const limit = Math.min(parseInt(query.limit || query.pageSize, 10) || 20, 100);
    let where = await this.buildVisibilityWhere(actor);

    if (query.isRead !== undefined && query.isRead !== '') {
      where.isRead = query.isRead === 'true' || query.isRead === true;
    }
    if (query.type) where.type = query.type;
    if (query.priority) where.priority = query.priority;
    if (query.search) {
      const searchClause = {
        [Op.or]: [
          { title: { [Op.iLike]: `%${query.search}%` } },
          { message: { [Op.iLike]: `%${query.search}%` } },
        ],
      };
      where = { [Op.and]: [where, searchClause] };
    }

    const { count, rows } = await PartnerNotification.findAndCountAll({
      where,
      include: [{
        model: User,
        as: 'creator',
        attributes: ['id', 'name', 'role', 'username'],
        required: false,
      }],
      order: [['createdAt', 'DESC']],
      limit,
      offset: (page - 1) * limit,
    });

    let items = rows.map((row) => this.formatNotification(row, row.creator));

    const unreadCount = await this.getUnreadCount(actor);

    return {
      items,
      unreadCount,
      pagination: {
        total: count + (actor.role === ROLES.ADMIN ? 0 : 0),
        page,
        limit,
        totalPages: Math.ceil(count / limit) || 1,
      },
    };
  }

  async listUnread(actor, query = {}) {
    return this.listNotifications(actor, { ...query, isRead: false });
  }

  async listBanners(actor) {
    const { DASHBOARD_BANNER_EVENT_TYPES } = require('../constants/meetingBanners');
    const where = await this.buildVisibilityWhere(actor);
    where.showBanner = true;
    where.isRead = false;
    where.type = { [Op.in]: [...DASHBOARD_BANNER_EVENT_TYPES] };

    const rows = await PartnerNotification.findAll({
      where,
      order: [['priority', 'DESC'], ['createdAt', 'DESC']],
      limit: 10,
    });

    const items = rows.map((row) => this.formatNotification(row));
    const seenMeetings = new Set();
    return items.filter((item) => {
      if (item.entityType !== 'MEETING') return true;
      const key = String(item.entityId || item.metadata?.meetingId || '');
      if (!key || seenMeetings.has(key)) return false;
      seenMeetings.add(key);
      return true;
    }).slice(0, 5);
  }

  async getUnreadCount(actor) {
    const where = await this.buildVisibilityWhere(actor);
    where.isRead = false;

    let count = await PartnerNotification.count({ where });

    return count;
  }

  async assertCanAccess(actor, notification) {
    if (!notification) throw new Error('NOTIFICATION_NOT_FOUND');
    if (notification.recipientId === actor.id) return true;
    throw new Error('ACCESS_DENIED');
  }

  async getById(actor, id) {
    if (String(id).startsWith('admin-')) {
      if (actor.role !== ROLES.ADMIN) throw new Error('ACCESS_DENIED');
      const legacyId = Number(String(id).replace('admin-', ''));
      const item = await Notification.findByPk(legacyId);
      if (!item) throw new Error('NOTIFICATION_NOT_FOUND');
      const formatted = this.formatLegacyAdminNotification(item);
      const entityExists = await this.checkEntityExists(
        formatted.entityType,
        formatted.entityId,
        formatted.metadata
      );
      return { ...formatted, entityExists };
    }

    const item = await PartnerNotification.findByPk(id, {
      include: [{ model: User, as: 'creator', attributes: ['id', 'name', 'role'] }],
    });
    if (!item) throw new Error('NOTIFICATION_NOT_FOUND');
    await this.assertCanAccess(actor, item);

    const metadata = item.metadata || {};
    const entityExists = await this.checkEntityExists(
      item.entityType || metadata.entityType,
      item.entityId ?? metadata.entityId,
      metadata
    );

    return this.formatNotification(item, item.creator, { entityExists });
  }

  async dismissBanner(actor, id) {
    const item = await PartnerNotification.findByPk(id, {
      include: [{ model: User, as: 'creator', attributes: ['id', 'name', 'role'] }],
    });
    if (!item) throw new Error('NOTIFICATION_NOT_FOUND');
    await this.assertCanAccess(actor, item);
    await item.update({ isRead: true, showBanner: false });
    return this.formatNotification(item, item.creator);
  }

  async markRead(actor, id) {
    if (String(id).startsWith('admin-')) {
      if (actor.role !== ROLES.ADMIN) throw new Error('ACCESS_DENIED');
      const legacyId = Number(String(id).replace('admin-', ''));
      const item = await Notification.findByPk(legacyId);
      if (!item) throw new Error('NOTIFICATION_NOT_FOUND');
      await item.update({ isRead: true });
      return this.formatLegacyAdminNotification(item);
    }

    const item = await PartnerNotification.findByPk(id, {
      include: [{ model: User, as: 'creator', attributes: ['id', 'name', 'role'] }],
    });
    await this.assertCanAccess(actor, item);
    await item.update({ isRead: true });
    return this.formatNotification(item, item.creator);
  }

  async markAllRead(actor) {
    const where = await this.buildVisibilityWhere(actor);
    where.isRead = false;

    await PartnerNotification.update({ isRead: true }, { where });

    return { success: true };
  }

  async remove(actor, id) {
    const item = await PartnerNotification.findByPk(id);
    await this.assertCanAccess(actor, item);
    if (actor.id !== item.recipientId) {
      throw new Error('ACCESS_DENIED');
    }
    await item.destroy();
    return { id: Number(id) };
  }
}

module.exports = new AppNotificationService();
