'use strict';

const { Op } = require('sequelize');
const {
  PartnerNotification,
  UserAlertState,
  UserActionHistory,
  User,
  Property,
  PartnerMeeting,
  PartnerMeetingParticipant,
  SiteVisitRequest,
} = require('../models');
const appNotificationService = require('./appNotificationService');
const meetingManagementService = require('./meetingManagementService');
const { ROLES, SALES_ROLES } = require('../constants/hierarchy');
const {
  ALERT_CATEGORIES,
  ALERT_PRIORITY,
  CATEGORY_PRESENTATION,
  SNOOZE_PRESETS,
  ACTION_REQUIRES_ATTENTION,
} = require('../constants/businessAlerts');
const {
  DASHBOARD_BANNER_EVENT_TYPES,
  MEETING_BANNER_CATEGORIES,
  isMeetingBannerNotification,
} = require('../constants/meetingBanners');
const { resolveActionUrl } = require('../utils/notificationActionUrls');

function formatCurrency(value) {
  const amount = Number(value) || 0;
  return `₹${amount.toLocaleString('en-IN')}`;
}

function formatDate(value) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

function todayDateOnly() {
  return new Date().toISOString().slice(0, 10);
}

class BusinessAlertCenterService {
  resolveCategory(eventType, metadata = {}) {
    if (eventType === 'MEETING_REMINDER' && metadata.reminderStage === 'AT_TIME') {
      return ALERT_CATEGORIES.MEETING_TIME;
    }
    if (eventType === 'MEETING_TIME') return ALERT_CATEGORIES.MEETING_TIME;
    if (['MEETING_SCHEDULED', 'MEETING_UPDATED'].includes(eventType)) {
      return ALERT_CATEGORIES.UPCOMING_MEETING;
    }
    if (['SITE_VISIT_SCHEDULED', 'SITE_VISIT_REQUESTED', 'SITE_VISIT_REMINDER'].includes(eventType)) {
      if (metadata.reminderStage === 'AT_TIME' || eventType === 'SITE_VISIT_TIME') {
        return ALERT_CATEGORIES.SITE_VISIT_TODAY;
      }
      return ALERT_CATEGORIES.SITE_VISIT_TODAY;
    }
    return ALERT_CATEGORIES.GENERAL;
  }

  resolveNotificationAlertKey(formatted) {
    const metadata = formatted.metadata || {};
    const stage = metadata.reminderStage
      || (formatted.type === 'MEETING_SCHEDULED' ? 'SCHEDULED' : '')
      || (formatted.type === 'MEETING_TIME' ? 'AT_TIME' : '')
      || formatted.type;
    if (formatted.entityType === 'SITE_VISIT') {
      const visitId = metadata.siteVisitId || metadata.siteVisitRequestId || formatted.entityId;
      return this.buildAlertKey('site_visit', visitId, stage);
    }
    const meetingId = metadata.meetingId || formatted.entityId;
    return this.buildAlertKey('meeting', meetingId, stage);
  }

  meetingBannerTitle(category, formatted, metadata = {}) {
    if (category === ALERT_CATEGORIES.MEETING_TIME) {
      return metadata.reminderStage === 'AT_TIME' || formatted.type === 'MEETING_TIME'
        ? 'Meeting Time Reached'
        : 'Site Visit Time Reached';
    }
    if (formatted.type === 'MEETING_SCHEDULED') return 'Meeting Scheduled';
    if (formatted.type === 'MEETING_REMINDER') return 'Upcoming Meeting Reminder';
    if (['SITE_VISIT_SCHEDULED', 'SITE_VISIT_REQUESTED'].includes(formatted.type)) {
      return 'Site Visit Scheduled';
    }
    if (category === ALERT_CATEGORIES.UPCOMING_MEETING) return 'Upcoming Meeting Reminder';
    if (category === ALERT_CATEGORIES.SITE_VISIT_TODAY) {
      return metadata.reminderStage === 'AT_TIME' ? 'Site Visit Time Reached' : 'Upcoming Site Visit Reminder';
    }
    return formatted.title;
  }

  buildAlertKey(source, id, suffix = '') {
    return `${source}:${id}${suffix ? `:${suffix}` : ''}`;
  }

  buildFields(category, data = {}) {
    const common = [];
    switch (category) {
      case ALERT_CATEGORIES.MEETING_TIME:
      case ALERT_CATEGORIES.UPCOMING_MEETING:
        return [
          { label: 'Customer', value: data.customerName },
          { label: 'Property', value: data.propertyTitle },
          { label: 'Date', value: data.meetingDate },
          { label: 'Time', value: data.meetingTime },
          { label: 'Agenda', value: data.agenda, wide: true },
          { label: 'Location', value: data.location },
          { label: 'Assigned Sales Executive', value: data.assigneeName },
        ].filter((row) => row.value);
      case ALERT_CATEGORIES.PAYMENT_PENDING_APPROVAL:
      case ALERT_CATEGORIES.PARTIAL_PAYMENT_RECEIVED:
      case ALERT_CATEGORIES.CUSTOMER_WAITING:
        return [
          { label: 'Customer', value: data.customerName },
          { label: 'Property', value: data.propertyTitle },
          { label: 'Booking', value: data.bookingNumber },
          { label: 'Paid Amount', value: data.paidAmount ? formatCurrency(data.paidAmount) : null },
          { label: 'Pending Amount', value: data.pendingAmount ? formatCurrency(data.pendingAmount) : null },
          { label: 'Payment Method', value: data.paymentMethod },
          { label: 'Receipt Number', value: data.receiptNumber },
          { label: 'Due Date', value: data.dueDate },
          { label: 'Assigned Sales Executive', value: data.assigneeName },
        ].filter((row) => row.value);
      case ALERT_CATEGORIES.RESERVATION_EXPIRING_TODAY:
      case ALERT_CATEGORIES.RESERVATION_EXPIRED:
      case ALERT_CATEGORIES.RESERVATION_EXPIRING:
        return [
          { label: 'Customer', value: data.customerName },
          { label: 'Property', value: data.propertyTitle },
          { label: 'Booking', value: data.bookingNumber },
          { label: 'Pending Amount', value: data.pendingAmount ? formatCurrency(data.pendingAmount) : null },
          { label: 'Due Date', value: data.dueDate },
          { label: 'Assigned Sales Executive', value: data.assigneeName },
        ].filter((row) => row.value);
      case ALERT_CATEGORIES.FOLLOWUP_DUE_TODAY:
        return [
          { label: 'Customer', value: data.customerName },
          { label: 'Property', value: data.propertyTitle },
          { label: 'Reason', value: data.reason, wide: true },
          { label: 'Priority', value: data.priority },
          { label: 'Due Date', value: data.dueDate },
        ].filter((row) => row.value);
      case ALERT_CATEGORIES.SITE_VISIT_TODAY:
        return [
          { label: 'Customer', value: data.customerName },
          { label: 'Property', value: data.propertyTitle },
          { label: 'Meeting Point', value: data.meetingPoint },
          { label: 'Vehicle', value: data.vehicle },
          { label: 'Driver', value: data.driver },
          { label: 'Time', value: data.visitTime },
        ].filter((row) => row.value);
      case ALERT_CATEGORIES.REGISTRATION_PENDING:
      case ALERT_CATEGORIES.REGISTRATION_SCHEDULED:
        return [
          { label: 'Customer', value: data.customerName },
          { label: 'Property', value: data.propertyTitle },
          { label: 'Registration Date', value: data.registrationDate },
          { label: 'Documents Pending', value: data.documentsPending, wide: true },
        ].filter((row) => row.value);
      case ALERT_CATEGORIES.NOC_READY:
        return [
          { label: 'Customer', value: data.customerName },
          { label: 'Property', value: data.propertyTitle },
          { label: 'Booking', value: data.bookingNumber },
          { label: 'Status', value: data.status || 'Ready' },
        ].filter((row) => row.value);
      case ALERT_CATEGORIES.RECEIPT_GENERATED:
        return [
          { label: 'Customer', value: data.customerName },
          { label: 'Property', value: data.propertyTitle },
          { label: 'Booking', value: data.bookingNumber },
          { label: 'Receipt Number', value: data.receiptNumber },
          { label: 'Amount', value: data.amount ? formatCurrency(data.amount) : null },
        ].filter((row) => row.value);
      default:
        if (data.customerName) common.push({ label: 'Customer', value: data.customerName });
        if (data.propertyTitle) common.push({ label: 'Property', value: data.propertyTitle });
        if (data.summary) common.push({ label: 'Details', value: data.summary, wide: true });
        return common.length ? common : [{ label: 'Message', value: data.message, wide: true }];
    }
  }

  buildActions(category, actionUrl, metadata = {}, role) {
    const isAdmin = role === ROLES.ADMIN;
    const isCustomer = role === ROLES.CUSTOMER;
    const bookingUrl = metadata.bookingId
      ? resolveActionUrl({
        entityType: 'BOOKING',
        entityId: metadata.bookingId,
        recipientRole: role,
        metadata,
      }) || actionUrl
      : actionUrl;
    const paymentUrl = metadata.paymentId
      ? resolveActionUrl({
        entityType: 'PAYMENT',
        entityId: metadata.paymentId,
        recipientRole: role,
        eventType: 'PAYMENT_PENDING',
        metadata,
      }) || metadata.paymentUrl || actionUrl
      : metadata.paymentUrl || actionUrl;

    switch (category) {
      case ALERT_CATEGORIES.MEETING_TIME:
      case ALERT_CATEGORIES.UPCOMING_MEETING:
        return [
          { key: 'open', label: category === ALERT_CATEGORIES.MEETING_TIME ? 'Open Meeting' : 'Open Meeting', url: actionUrl, primary: true },
          { key: 'snooze', label: 'Snooze', action: 'snooze' },
          { key: 'dismiss', label: 'Dismiss', action: 'dismiss' },
        ];
      case ALERT_CATEGORIES.PAYMENT_PENDING_APPROVAL:
        return [
          {
            key: 'open',
            label: isAdmin ? 'Approve Payment' : 'Open Booking',
            url: isAdmin && metadata.paymentId ? `/dashboard/property-payments/${metadata.paymentId}` : paymentUrl,
            primary: true,
          },
          { key: 'payment', label: 'View Payment', url: paymentUrl, secondary: true },
          { key: 'dismiss', label: 'Dismiss', action: 'dismiss' },
        ];
      case ALERT_CATEGORIES.PARTIAL_PAYMENT_RECEIVED:
      case ALERT_CATEGORIES.CUSTOMER_WAITING:
      case ALERT_CATEGORIES.PAYMENT_FAILED:
        return [
          { key: 'open', label: isCustomer ? 'Pay Now' : 'Open Booking', url: bookingUrl, primary: true },
          { key: 'payment', label: isCustomer ? 'View Payment' : 'View Payment', url: metadata.paymentUrl || actionUrl, secondary: true },
          { key: 'dismiss', label: 'Dismiss', action: 'dismiss' },
        ];
      case ALERT_CATEGORIES.FOLLOWUP_DUE_TODAY:
        return [
          { key: 'open', label: isAdmin || !isCustomer ? 'Call Customer' : 'Open Follow-up', url: actionUrl, primary: true },
          { key: 'complete', label: 'Complete', action: 'complete', secondary: true },
          { key: 'snooze', label: 'Snooze', action: 'snooze' },
          { key: 'dismiss', label: 'Dismiss', action: 'dismiss' },
        ];
      case ALERT_CATEGORIES.SITE_VISIT_TODAY:
        return [
          { key: 'open', label: metadata.meetingId ? 'Open Meeting' : 'Open Visit', url: actionUrl, primary: true },
          ...(metadata.mapUrl ? [{ key: 'navigate', label: 'Navigate', url: metadata.mapUrl }] : []),
          { key: 'snooze', label: 'Snooze', action: 'snooze' },
          { key: 'dismiss', label: 'Dismiss', action: 'dismiss' },
        ];
      case ALERT_CATEGORIES.NOC_READY:
        return [
          { key: 'open', label: 'View NOC', url: actionUrl, primary: true },
          { key: 'download', label: 'Download', url: metadata.downloadUrl || actionUrl },
          { key: 'dismiss', label: 'Dismiss', action: 'dismiss' },
        ];
      case ALERT_CATEGORIES.RECEIPT_GENERATED:
        return [
          { key: 'open', label: 'View Receipt', url: actionUrl, primary: true },
          { key: 'dismiss', label: 'Dismiss', action: 'dismiss' },
        ];
      case ALERT_CATEGORIES.REGISTRATION_PENDING:
      case ALERT_CATEGORIES.REGISTRATION_SCHEDULED:
        return [
          { key: 'open', label: 'Open Registration', url: actionUrl, primary: true },
          { key: 'dismiss', label: 'Dismiss', action: 'dismiss' },
        ];
      default:
        return [
          { key: 'open', label: isAdmin ? 'Open' : 'View', url: actionUrl, primary: true },
          { key: 'snooze', label: 'Snooze', action: 'snooze' },
          { key: 'dismiss', label: 'Dismiss', action: 'dismiss' },
        ];
    }
  }

  categoryTitle(category) {
    return String(category || ALERT_CATEGORIES.GENERAL).replace(/_/g, ' ');
  }

  splitActions(actions = []) {
    const primaryAction = actions.find((item) => item.primary && item.url) || actions.find((item) => item.url && !item.action) || null;
    const secondaryAction = actions.find((item) => item.secondary && item.url)
      || actions.find((item) => item.url && item !== primaryAction && !item.action)
      || null;
    return { primaryAction, secondaryAction, actions };
  }

  formatAlert({
    alertKey,
    category,
    title,
    message,
    fields,
    actions,
    actionUrl,
    portalType = null,
    notificationId = null,
    metadata = {},
    priority,
    createdAt = new Date(),
    level = 'INFO',
  }) {
    const { primaryAction, secondaryAction } = this.splitActions(actions || []);
    const requiresAction = ACTION_REQUIRES_ATTENTION.has(category) || level === 'URGENT';

    return {
      alertKey,
      actionKey: alertKey,
      notificationId,
      category,
      presentation: CATEGORY_PRESENTATION[category] || 'general',
      priority: priority ?? ALERT_PRIORITY[category] ?? 100,
      title: title || this.categoryTitle(category),
      headerLabel: requiresAction ? 'Action Required' : 'Information',
      requiresAction,
      message,
      level,
      fields: fields || [],
      actions: actions || [],
      primaryAction,
      secondaryAction,
      actionUrl,
      portalType,
      metadata,
      snoozeOptions: SNOOZE_PRESETS,
      createdAt,
    };
  }

  async logActionHistory(actor, payload) {
    try {
      await UserActionHistory.create({
        userId: actor.id,
        alertKey: payload.alertKey,
        category: payload.category || 'GENERAL',
        actionType: payload.actionType,
        title: payload.title || null,
        notificationId: payload.notificationId || null,
        metadata: payload.metadata || {},
        snoozedUntil: payload.snoozedUntil || null,
        completedBy: payload.completedBy || null,
        completedAt: payload.completedAt || null,
        dismissedAt: payload.dismissedAt || null,
      });
    } catch {
      // Non-blocking audit logging.
    }
  }

  async getStateMap(userId) {
    const rows = await UserAlertState.findAll({ where: { userId } });
    return new Map(rows.map((row) => [row.alertKey, row]));
  }

  isBlocked(state, now = new Date()) {
    if (!state) return false;
    if (state.dismissedAt) return true;
    if (state.snoozedUntil && new Date(state.snoozedUntil) > now) return true;
    return false;
  }

  notificationToAlert(row, actor) {
    const formatted = appNotificationService.formatNotification(row);
    const metadata = formatted.metadata || {};
    const category = this.resolveCategory(formatted.type, metadata);
    if (!MEETING_BANNER_CATEGORIES.has(category)) return null;

    const data = {
      customerName: metadata.customerName,
      propertyTitle: metadata.propertyTitle,
      meetingDate: metadata.meetingDate,
      meetingTime: metadata.meetingTime,
      agenda: metadata.agenda,
      location: metadata.location,
      assigneeName: metadata.assigneeName,
      visitTime: metadata.meetingTime || metadata.visitTime,
      meetingPoint: metadata.location || metadata.meetingPoint,
      message: formatted.message,
    };

    const actionUrl = formatted.actionUrl || resolveActionUrl({
      entityType: formatted.entityType,
      entityId: formatted.entityId,
      recipientRole: actor.role,
      eventType: formatted.type,
      metadata,
    });

    const title = this.meetingBannerTitle(category, formatted, metadata);

    return this.formatAlert({
      alertKey: this.resolveNotificationAlertKey(formatted),
      notificationId: formatted.id,
      category,
      title,
      message: formatted.message,
      fields: this.buildFields(category, data),
      actions: this.buildActions(category, actionUrl, metadata, actor.role),
      actionUrl,
      portalType: formatted.portalType,
      metadata: {
        ...metadata,
        meetingId: metadata.meetingId || (formatted.entityType === 'MEETING' ? formatted.entityId : null),
        siteVisitId: metadata.siteVisitId || metadata.siteVisitRequestId
          || (formatted.entityType === 'SITE_VISIT' ? formatted.entityId : null),
      },
      priority: ALERT_PRIORITY[category] ?? 100,
      createdAt: formatted.createdAt,
      level: formatted.level,
    });
  }

  async collectMeetingReminderNotifications(actor) {
    const where = await appNotificationService.buildVisibilityWhere(actor);
    where.isRead = false;
    where.showBanner = true;
    where.type = { [Op.in]: [...DASHBOARD_BANNER_EVENT_TYPES] };

    const rows = await PartnerNotification.findAll({
      where,
      order: [['priority', 'DESC'], ['createdAt', 'DESC']],
      limit: 40,
    });

    return rows
      .filter((row) => isMeetingBannerNotification(row))
      .map((row) => this.notificationToAlert(row, actor))
      .filter(Boolean);
  }

  async resolvePropertyTitle(booking) {
    if (!booking) return null;
    if (booking.entityType === 'PROPERTY' && booking.entityId) {
      const property = await Property.findByPk(booking.entityId, { attributes: ['propertyTitle'] });
      return property?.propertyTitle || booking.customerName;
    }
    return booking.customerName;
  }

  getVisitDateTime(visit) {
    const date = visit.preferredDate || visit.visitDate;
    const time = visit.preferredTime || visit.visitTime || '09:00';
    if (!date) return null;
    const normalizedTime = String(time).length <= 5 ? `${time}:00` : time;
    const value = new Date(`${date}T${normalizedTime}`);
    return Number.isNaN(value.getTime()) ? null : value;
  }

  async collectMeetingAndSiteVisitAlerts(actor) {
    const alerts = [];
    const today = todayDateOnly();
    const isAdmin = actor.role === ROLES.ADMIN;
    const isSales = SALES_ROLES.includes(actor.role);

    const meetingWhere = { status: 'UPCOMING' };
    if (isSales) {
      const participantRows = await PartnerMeetingParticipant.findAll({
        where: { userId: actor.id },
        attributes: ['meetingId'],
      });
      const meetingIds = participantRows.map((row) => row.meetingId);
      meetingWhere.id = meetingIds.length ? { [Op.in]: meetingIds } : -1;
    } else if (actor.role === ROLES.CUSTOMER) {
      meetingWhere.customerUserId = actor.id;
    }

    const meetings = await PartnerMeeting.findAll({
      where: meetingWhere,
      include: [
        { model: User, as: 'customer', attributes: ['id', 'name'] },
        { model: User, as: 'assignee', attributes: ['id', 'name'] },
        { model: Property, as: 'property', attributes: ['id', 'propertyTitle'] },
      ],
      limit: 20,
    });

    const now = new Date();
    for (const meeting of meetings) {
      const meetingAt = meetingManagementService.getMeetingDateTime(meeting);
      const diffMs = meetingAt.getTime() - now.getTime();
      const isAtTime = diffMs <= 5 * 60 * 1000 && diffMs >= -15 * 60 * 1000;
      const isToday = String(meeting.meetingDate) === today;
      if (!isAtTime && !isToday) continue;

      const category = isAtTime ? ALERT_CATEGORIES.MEETING_TIME : ALERT_CATEGORIES.UPCOMING_MEETING;
      const stage = isAtTime ? 'AT_TIME' : 'UPCOMING';
      const actionUrl = resolveActionUrl({
        entityType: 'MEETING',
        entityId: meeting.id,
        recipientRole: actor.role,
        eventType: isAtTime ? 'MEETING_TIME' : 'MEETING_SCHEDULED',
        metadata: { meetingId: meeting.id },
      });
      alerts.push(this.formatAlert({
        alertKey: this.buildAlertKey('meeting', meeting.id, stage),
        category,
        title: isAtTime ? 'Meeting Time Reached' : 'Upcoming Meeting Reminder',
        message: `"${meeting.title}" ${isAtTime ? 'is starting now' : `on ${meeting.meetingDate} at ${meeting.meetingTime}`}.`,
        fields: this.buildFields(category, {
          customerName: meeting.customer?.name,
          propertyTitle: meeting.property?.propertyTitle || meeting.ventureName,
          meetingDate: meeting.meetingDate,
          meetingTime: meeting.meetingTime,
          agenda: meeting.agenda || meeting.remarks,
          location: meeting.location,
          assigneeName: meeting.assignee?.name,
        }),
        actions: this.buildActions(category, actionUrl, { meetingId: meeting.id }, actor.role),
        actionUrl,
        metadata: { meetingId: meeting.id, meetingTitle: meeting.title, reminderStage: stage },
        level: isAtTime ? 'URGENT' : 'HIGH',
      }));
    }

    if (isAdmin || isSales || actor.role === ROLES.CUSTOMER) {
      const siteVisitWhere = {
        deletedAt: null,
        preferredDate: today,
        workflowStatus: { [Op.notIn]: ['COMPLETED', 'CANCELLED'] },
      };
      if (isSales) siteVisitWhere.assigneeUserId = actor.id;
      if (actor.role === ROLES.CUSTOMER) siteVisitWhere.customerUserId = actor.id;

      const siteVisits = await SiteVisitRequest.findAll({
        where: siteVisitWhere,
        include: [
          { model: User, as: 'customer', attributes: ['id', 'name'] },
          { model: Property, as: 'property', attributes: ['id', 'propertyTitle', 'googleMapsUrl'] },
        ],
        limit: 10,
      });

      for (const visit of siteVisits) {
        const visitAt = this.getVisitDateTime(visit);
        const diffMs = visitAt ? visitAt.getTime() - now.getTime() : null;
        const isAtTime = diffMs != null && diffMs <= 5 * 60 * 1000 && diffMs >= -15 * 60 * 1000;
        const stage = isAtTime ? 'AT_TIME' : 'UPCOMING';
        const actionUrl = resolveActionUrl({
          entityType: 'SITE_VISIT',
          entityId: visit.id,
          recipientRole: actor.role,
          eventType: isAtTime ? 'MEETING_TIME' : 'SITE_VISIT_SCHEDULED',
          metadata: { siteVisitId: visit.id, siteVisitRequestId: visit.id, meetingId: visit.partnerMeetingId },
        });
        alerts.push(this.formatAlert({
          alertKey: this.buildAlertKey('site_visit', visit.id, stage),
          category: ALERT_CATEGORIES.SITE_VISIT_TODAY,
          title: isAtTime ? 'Site Visit Time Reached' : 'Upcoming Site Visit Reminder',
          message: `Site visit ${isAtTime ? 'is starting now' : 'scheduled today'} for ${visit.customer?.name || visit.customerName || 'customer'}.`,
          fields: this.buildFields(ALERT_CATEGORIES.SITE_VISIT_TODAY, {
            customerName: visit.customer?.name || visit.customerName,
            propertyTitle: visit.property?.propertyTitle,
            meetingPoint: visit.customerNotes || visit.property?.locality,
            visitTime: visit.preferredTime || visit.preferredDate,
          }),
          actions: this.buildActions(ALERT_CATEGORIES.SITE_VISIT_TODAY, actionUrl, {
            siteVisitId: visit.id,
            meetingId: visit.partnerMeetingId,
            mapUrl: visit.property?.googleMapsUrl,
          }, actor.role),
          actionUrl,
          metadata: {
            siteVisitId: visit.id,
            meetingId: visit.partnerMeetingId,
            mapUrl: visit.property?.googleMapsUrl,
            reminderStage: stage,
          },
          level: isAtTime ? 'URGENT' : 'HIGH',
        }));
      }
    }

    return alerts;
  }

  dedupeAlerts(alerts) {
    const bestByEntity = new Map();
    for (const alert of alerts) {
      const entityKey = alert.metadata?.meetingId
        ? `meeting:${alert.metadata.meetingId}:${alert.metadata.reminderStage || alert.alertKey.split(':').slice(2).join(':')}`
        : alert.metadata?.siteVisitId
          ? `site_visit:${alert.metadata.siteVisitId}:${alert.metadata.reminderStage || alert.alertKey.split(':').slice(2).join(':')}`
          : alert.alertKey;
      const existing = bestByEntity.get(entityKey);
      if (!existing || alert.priority > existing.priority) {
        bestByEntity.set(entityKey, alert);
      }
    }
    return [...bestByEntity.values()];
  }

  filterAlerts(alerts, actor, stateMap) {
    const now = new Date();
    return alerts.filter((alert) => {
      if (!MEETING_BANNER_CATEGORIES.has(alert.category)) return false;
      const state = stateMap.get(alert.alertKey);
      return !this.isBlocked(state, now);
    });
  }

  async getActiveAlert(actor) {
    return this.getActionCenter(actor);
  }

  async getActionCenter(actor) {
    const stateMap = await this.getStateMap(actor.id);
    const candidates = [
      ...(await this.collectMeetingAndSiteVisitAlerts(actor)),
      ...(await this.collectMeetingReminderNotifications(actor)),
    ];
    const filtered = this.filterAlerts(this.dedupeAlerts(candidates), actor, stateMap);
    filtered.sort((a, b) => {
      if (b.priority !== a.priority) return b.priority - a.priority;
      return new Date(a.createdAt) - new Date(b.createdAt);
    });

    const action = filtered[0] || null;
    const queue = filtered.slice(1, 6).map((item) => ({
      alertKey: item.alertKey,
      category: item.category,
      title: item.title,
      priority: item.priority,
    }));

    return {
      action,
      alert: action,
      queue,
      queueLength: filtered.length,
      snoozeOptions: SNOOZE_PRESETS,
      role: actor.role,
    };
  }

  async getActionHistory(actor, query = {}) {
    const page = parseInt(query.page, 10) || 1;
    const pageSize = Math.min(parseInt(query.pageSize, 10) || 20, 100);
    const { count, rows } = await UserActionHistory.findAndCountAll({
      where: { userId: actor.id },
      order: [['createdAt', 'DESC']],
      limit: pageSize,
      offset: (page - 1) * pageSize,
    });

    return {
      items: rows.map((row) => {
        const plain = row.get({ plain: true });
        return {
          id: plain.id,
          alertKey: plain.alertKey,
          category: plain.category,
          action: plain.title || plain.category,
          actionType: plain.actionType,
          created: plain.createdAt,
          completed: plain.completedAt,
          dismissed: plain.dismissedAt,
          snoozedUntil: plain.snoozedUntil,
          completedBy: plain.completedBy,
          completionTime: plain.completedAt,
          metadata: plain.metadata,
        };
      }),
      meta: { total: count, page, pageSize, totalPages: Math.ceil(count / pageSize) || 1 },
    };
  }

  resolveSnoozeUntil({ minutes, until }) {
    if (until) return new Date(until);
    if (minutes === 'tomorrow') {
      const value = new Date();
      value.setDate(value.getDate() + 1);
      value.setHours(9, 0, 0, 0);
      return value;
    }
    return new Date(Date.now() + Number(minutes || 10) * 60 * 1000);
  }

  async snoozeAlert(actor, alertKey, options = {}) {
    const snoozedUntil = this.resolveSnoozeUntil(options);
    const [state] = await UserAlertState.upsert({
      userId: actor.id,
      alertKey,
      notificationId: options.notificationId || null,
      snoozedUntil,
      dismissedAt: null,
    });

    await this.logActionHistory(actor, {
      alertKey,
      category: options.category || 'GENERAL',
      actionType: 'SNOOZED',
      title: options.title || null,
      notificationId: options.notificationId || null,
      metadata: options.metadata || {},
      snoozedUntil,
    });

    if (alertKey.startsWith('meeting:') || alertKey.startsWith('site_visit:')) {
      const idPart = Number(alertKey.split(':')[1]);
      if (idPart && alertKey.startsWith('meeting:')) {
        try {
          await meetingManagementService.snoozePopup(
            idPart,
            actor,
            Math.max(1, Math.round((snoozedUntil - Date.now()) / 60000))
          );
        } catch {
          // Non-blocking legacy meeting snooze.
        }
      }
    }

    return { alertKey, snoozedUntil, state };
  }

  async dismissAlert(actor, alertKey, notificationId = null, extras = {}) {
    const dismissedAt = new Date();
    await UserAlertState.upsert({
      userId: actor.id,
      alertKey,
      notificationId,
      dismissedAt,
      snoozedUntil: null,
    });

    await this.logActionHistory(actor, {
      alertKey,
      category: extras.category || 'GENERAL',
      actionType: 'DISMISSED',
      title: extras.title || null,
      notificationId,
      metadata: extras.metadata || {},
      dismissedAt,
    });

    if (notificationId) {
      try {
        await appNotificationService.dismissBanner(actor, notificationId);
      } catch {
        // Allow dismiss state even if notification already gone.
      }
    }

    return this.getActionCenter(actor);
  }

  async completeAction(actor, payload = {}) {
    const completedAt = new Date();
    await UserAlertState.upsert({
      userId: actor.id,
      alertKey: payload.alertKey,
      notificationId: payload.notificationId || null,
      dismissedAt: completedAt,
      snoozedUntil: null,
    });

    await this.logActionHistory(actor, {
      alertKey: payload.alertKey,
      category: payload.category || 'GENERAL',
      actionType: 'COMPLETED',
      title: payload.title || null,
      notificationId: payload.notificationId || null,
      metadata: payload.metadata || {},
      completedBy: actor.id,
      completedAt,
    });

    if (payload.notificationId) {
      try {
        await appNotificationService.markRead(actor, payload.notificationId);
      } catch {
        // Non-blocking.
      }
    }

    return this.getActionCenter(actor);
  }

  async openAlert(actor, alertKey, notificationId = null, extras = {}) {
    const openedAt = new Date();
    await UserAlertState.upsert({
      userId: actor.id,
      alertKey,
      notificationId,
      dismissedAt: openedAt,
      snoozedUntil: null,
    });

    if (notificationId) {
      try {
        await appNotificationService.dismissBanner(actor, notificationId);
      } catch {
        // Non-blocking.
      }
    }

    await this.logActionHistory(actor, {
      alertKey,
      category: extras.category || 'GENERAL',
      actionType: 'OPENED',
      title: extras.title || null,
      notificationId,
      metadata: extras.metadata || {},
    });

    return this.getActionCenter(actor);
  }
}

module.exports = new BusinessAlertCenterService();
