'use strict';

const { ACTION_CATEGORIES } = require('./businessAlerts');

/** Event types that may appear as dashboard meeting/site-visit banners. */
const DASHBOARD_BANNER_EVENT_TYPES = new Set([
  'MEETING_SCHEDULED',
  'MEETING_REMINDER',
  'MEETING_TIME',
  'SITE_VISIT_SCHEDULED',
  'SITE_VISIT_REQUESTED',
]);

const MEETING_BANNER_ENTITY_TYPES = new Set(['MEETING', 'SITE_VISIT']);

const MEETING_BANNER_CATEGORIES = new Set([
  ACTION_CATEGORIES.MEETING_TIME,
  ACTION_CATEGORIES.UPCOMING_MEETING,
  ACTION_CATEGORIES.SITE_VISIT_TODAY,
]);

function isDashboardBannerEventType(eventType) {
  return DASHBOARD_BANNER_EVENT_TYPES.has(eventType);
}

function isMeetingBannerNotification(row) {
  const plain = row.get ? row.get({ plain: true }) : row;
  if (!plain.showBanner || plain.isRead) return false;
  if (!isDashboardBannerEventType(plain.type)) return false;
  if (plain.entityType && MEETING_BANNER_ENTITY_TYPES.has(plain.entityType)) return true;
  return plain.type.startsWith('MEETING_') || plain.type.startsWith('SITE_VISIT_');
}

module.exports = {
  DASHBOARD_BANNER_EVENT_TYPES,
  MEETING_BANNER_ENTITY_TYPES,
  MEETING_BANNER_CATEGORIES,
  isDashboardBannerEventType,
  isMeetingBannerNotification,
};
