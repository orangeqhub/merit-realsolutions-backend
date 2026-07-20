'use strict';

const { ROLES, SALES_ROLES } = require('../constants/hierarchy');

function isAdmin(role) {
  return role === ROLES.ADMIN;
}

function isCustomer(role) {
  return role === ROLES.CUSTOMER;
}

function isSales(role) {
  return SALES_ROLES.includes(role);
}

function resolvePortalType(recipientRole) {
  if (isAdmin(recipientRole)) return 'ADMIN';
  if (isCustomer(recipientRole)) return 'CUSTOMER';
  if (isSales(recipientRole)) return 'SALES';
  return 'CUSTOMER';
}

function inboxUrl(recipientRole) {
  if (isAdmin(recipientRole)) return '/dashboard/sales-crm/notifications';
  if (isCustomer(recipientRole)) return '/customer/notifications';
  if (isSales(recipientRole)) return '/sales/notifications';
  return '/customer/notifications';
}

function qsSiteVisitId(siteVisitId) {
  if (siteVisitId == null || siteVisitId === '') return '';
  return `?siteVisitId=${encodeURIComponent(siteVisitId)}`;
}

function qsHighlight(id) {
  return id != null && id !== '' ? `?highlight=${encodeURIComponent(id)}` : '';
}

function qsParams(params = {}) {
  const clean = Object.fromEntries(
    Object.entries(params).filter(([, value]) => value != null && value !== '')
  );
  const query = new URLSearchParams(clean).toString();
  return query ? `?${query}` : '';
}

function resolvePropertyBookingId(entityId, metadata = {}) {
  return metadata.bookingId ?? entityId;
}

const LIFECYCLE_PROPERTY_ONLY_STAGES = new Set(['PROPERTY_REOPENED']);
const SALE_BOOKING_EVENTS = new Set([
  'PROPERTY_SOLD',
  'SALE_COMPLETED',
  'SALE_CLOSED',
  'REGISTRATION_COMPLETED',
  'BOOKING_FULLY_PAID',
]);
const LIFECYCLE_BOOKING_STAGES = new Set([
  'BOOKING_CREATED',
  'BOOKING_CONFIRMED',
  'RESERVATION_ACTIVE',
  'RESERVATION_CONFIRMED',
  'RESERVATION_EXPIRED',
  'RESERVATION_EXPIRING',
  'RESERVATION_REMINDER',
  'PAYMENT_PENDING',
  'PAYMENT_COMPLETED',
  'PAYMENT_VERIFIED',
  'PAYMENT_RECEIVED',
  'PAYMENT_APPROVED',
  'RECEIPT_GENERATED',
  'REGISTRATION_IN_PROGRESS',
  'REGISTRATION_COMPLETED',
  'BOOKING_CANCELLED',
]);
const LIFECYCLE_SITE_VISIT_STAGES = new Set([
  'SITE_VISIT_REQUESTED',
  'SITE_VISIT_SCHEDULED',
  'SITE_VISIT_CONFIRMED',
  'SITE_VISIT_COMPLETED',
  'VEHICLE_REQUESTED',
  'VEHICLE_APPROVED',
  'VEHICLE_ASSIGNED',
]);

function resolveEffectiveNotificationEntity({
  entityType,
  entityId,
  eventType = null,
  metadata = {},
}) {
  const stage = metadata.currentStage || eventType;
  const type = String(entityType || metadata.entityType || '').toUpperCase();

  if (metadata.bookingId != null && (SALE_BOOKING_EVENTS.has(stage) || SALE_BOOKING_EVENTS.has(eventType))) {
    return {
      entityType: 'BOOKING',
      entityId: metadata.bookingId,
      eventType: stage || eventType,
    };
  }

  if (type === 'PROPERTY' && SALE_BOOKING_EVENTS.has(eventType) && metadata.bookingId != null) {
    return {
      entityType: 'BOOKING',
      entityId: metadata.bookingId,
      eventType,
    };
  }

  if (type === 'LEAD_LIFECYCLE' || (type === 'LEAD' && metadata.leadLifecycleId)) {
    if (LIFECYCLE_PROPERTY_ONLY_STAGES.has(stage) && metadata.propertyId != null) {
      return { entityType: 'PROPERTY', entityId: metadata.propertyId, eventType: stage };
    }
    if (LIFECYCLE_BOOKING_STAGES.has(stage) && metadata.bookingId != null) {
      return { entityType: 'BOOKING', entityId: metadata.bookingId, eventType: stage };
    }
    if (LIFECYCLE_SITE_VISIT_STAGES.has(stage) && metadata.siteVisitRequestId != null) {
      return {
        entityType: 'SITE_VISIT',
        entityId: metadata.siteVisitRequestId,
        eventType: stage,
      };
    }
  }

  if (type === 'JOURNEY' && metadata.bookingId != null) {
    return {
      entityType: 'BOOKING',
      entityId: metadata.bookingId,
      eventType: eventType || 'SALE_COMPLETED',
    };
  }

  if (type === 'JOURNEY' && metadata.propertyId != null) {
    return {
      entityType: 'PROPERTY',
      entityId: metadata.propertyId,
      eventType: eventType || 'SALE_COMPLETED',
    };
  }

  return {
    entityType: entityType || metadata.entityType || null,
    entityId: entityId ?? metadata.entityId ?? metadata.leadId ?? metadata.meetingId ?? null,
    eventType,
  };
}

function salesBookingDetailUrl(metadata = {}, entityId = null, query = '') {
  const key = metadata.bookingNumber || metadata.bookingUuid || metadata.bookingId || entityId;
  if (key == null || key === '') return '/sales/bookings';
  return `/sales/bookings/${key}${query}`;
}

function adminPropertyBookingUrl(entityId, metadata = {}, query = '') {
  const bookingId = resolvePropertyBookingId(entityId, metadata);
  if (bookingId == null || bookingId === '') return null;
  return `/dashboard/property-bookings/${bookingId}${query}`;
}

const PROPERTY_BOOKING_DETAIL_EVENTS = new Set([
  'BOOKING_STARTED',
  'BOOKING_CREATED',
  'BOOKING_CONFIRMED',
  'BOOKING_UPDATED',
  'BOOKING_CANCELLED',
  'RESERVATION_REMINDER',
  'RESERVATION_EXPIRED',
  'RESERVATION_CONFIRMED',
  'RESERVATION_EXPIRING',
  'PAYMENT_PENDING',
  'PAYMENT_RECEIVED',
  'PAYMENT_APPROVED',
  'PAYMENT_VERIFIED',
  'PAYMENT_REJECTED',
  'RECEIPT_GENERATED',
  'NOC_GENERATED',
  'REGISTRATION_PENDING',
  'REGISTRATION_COMPLETED',
  'PROPERTY_SOLD',
  'SALE_COMPLETED',
]);

function buildActionUrl({
  entityType,
  entityId,
  recipientRole,
  eventType = null,
  metadata = {},
}) {
  const effective = resolveEffectiveNotificationEntity({
    entityType,
    entityId,
    eventType,
    metadata,
  });
  entityType = effective.entityType;
  entityId = effective.entityId;
  eventType = effective.eventType;

  if (!entityType || entityId == null) return null;

  const type = String(entityType).toUpperCase();
  const id = entityId;
  const bookingId = resolvePropertyBookingId(id, metadata);
  const bookingKey = metadata.bookingNumber || metadata.bookingUuid || bookingId || id;
  const propertyUuid = metadata.propertyUuid;
  const ventureRef = metadata.ventureRef;
  const meetingId = metadata.meetingId || id;
  const leadId = metadata.leadId || id;
  const vehicleRequestId = metadata.vehicleRequestId;
  const siteVisitId = metadata.siteVisitRequestId || metadata.siteVisitId || meetingId;

  if (isAdmin(recipientRole)) {
    switch (type) {
      case 'PROPERTY':
        if (['PROPERTY_ASSIGNED', 'PROPERTY_REASSIGNED'].includes(eventType)) {
          return `/dashboard/sales-crm/property-assignment${qsHighlight(id)}`;
        }
        return `/dashboard/properties/${id}`;
      case 'CUSTOMER':
        if (eventType === 'CUSTOMER_CREATED') return `/dashboard/users/${id}`;
        return `/dashboard/sales-crm/customer-assignment${qsHighlight(id)}`;
      case 'USER':
        if (eventType === 'PASSWORD_RESET') return `/dashboard/users/${id}`;
        return `/dashboard/users/${id}`;
      case 'LEAD':
      case 'LEAD_LIFECYCLE':
        return `/dashboard/sales-crm/leads${qsHighlight(leadId)}`;
      case 'MEETING':
        return `/dashboard/sales-crm/meetings${qsHighlight(meetingId)}`;
      case 'SITE_VISIT':
        if (eventType === 'VEHICLE_REQUESTED') {
          return `/dashboard/sales-crm/site-visits${qsParams({
            tab: 'vehicles',
            vehicleRequest: vehicleRequestId,
            open: meetingId,
          })}`;
        }
        return `/dashboard/sales-crm/site-visits${qsParams({ tab: 'visits', siteVisitId })}`;
      case 'PROPERTY_ENQUIRY':
        return `/dashboard/property-enquiries${qsHighlight(id)}`;
      case 'PROPERTY_BOOKING':
        return `/dashboard/property-bookings${qsHighlight(id)}`;
      case 'BOOKING':
        return adminPropertyBookingUrl(id, metadata);
      case 'PAYMENT': {
        const paymentId = metadata.paymentId || id;
        if (metadata.bookingId != null) {
          const paymentQuery = paymentId ? qsParams({ highlight: paymentId }) : '';
          return adminPropertyBookingUrl(metadata.bookingId, metadata, paymentQuery);
        }
        return `/dashboard/property-payments/${paymentId}`;
      }
      case 'COMMISSION':
        return `/dashboard/sales-crm/commissions${qsHighlight(id)}`;
      case 'VENTURE':
        return `/dashboard/sales-crm/venture-assignment${qsHighlight(ventureRef || id)}`;
      default:
        return null;
    }
  }

  if (isCustomer(recipientRole)) {
    switch (type) {
      case 'PROPERTY':
        return propertyUuid ? `/customer/properties/${propertyUuid}` : `/customer/properties${qsHighlight(id)}`;
      case 'CUSTOMER':
      case 'USER':
        if (eventType === 'PASSWORD_RESET') return '/customer/set-password';
        return '/customer/profile';
      case 'BOOKING':
        if (['BOOKING_STARTED', 'PAYMENT_PENDING'].includes(eventType)) {
          return `/customer/payment/${bookingKey}`;
        }
        return `/customer/bookings/${bookingKey}`;
      case 'PAYMENT':
        if (metadata.bookingId != null || metadata.bookingNumber) {
          return `/customer/bookings/${bookingKey}`;
        }
        if (eventType === 'RECEIPT_GENERATED') {
          return `/customer/payments?highlight=${id}&receipt=1`;
        }
        return `/customer/payments?highlight=${id}`;
      case 'MEETING':
        return `/customer/site-visits${qsParams({ highlight: meetingId })}`;
      case 'SITE_VISIT':
        return `/customer/site-visits${qsSiteVisitId(siteVisitId)}`;
      default:
        return null;
    }
  }

  if (isSales(recipientRole)) {
    switch (type) {
      case 'PROPERTY':
        return propertyUuid ? `/sales/properties/${propertyUuid}` : `/sales/properties${qsHighlight(id)}`;
      case 'CUSTOMER':
        return `/sales/customers/${id}`;
      case 'LEAD':
      case 'LEAD_LIFECYCLE':
        return `/sales/leads${qsHighlight(leadId)}`;
      case 'PROPERTY_ENQUIRY':
        return `/sales/meetings${qsSiteVisitId(siteVisitId)}`;
      case 'MEETING':
        return `/sales/meetings${qsHighlight(meetingId)}`;
      case 'SITE_VISIT':
        return `/sales/meetings${qsSiteVisitId(siteVisitId)}`;
      case 'BOOKING':
        return salesBookingDetailUrl(metadata, id);
      case 'PAYMENT': {
        const paymentId = metadata.paymentId || id;
        if (metadata.bookingId != null || metadata.bookingNumber) {
          const paymentQuery = paymentId ? qsParams({ highlight: paymentId }) : '';
          return salesBookingDetailUrl(metadata, metadata.bookingId || id, paymentQuery);
        }
        return `/sales/payments${qsHighlight(paymentId)}`;
      }
      case 'COMMISSION':
        return `/sales/revenue${qsHighlight(id)}`;
      case 'VENTURE':
        return `/sales/ventures${qsHighlight(ventureRef || id)}`;
      case 'AREA':
        return `/sales/properties${qsHighlight(id)}`;
      case 'USER':
        if (eventType === 'PASSWORD_RESET') return '/sales/set-password';
        return '/sales/profile';
      default:
        return null;
    }
  }

  return null;
}

function normalizeLegacyActionUrl(url, recipientRole) {
  if (!url || typeof url !== 'string') return null;

  let path = url.trim();
  if (!path.startsWith('/')) return path;

  if (path.startsWith('/admin/')) {
    path = path.replace(/^\/admin\//, '/dashboard/');
  }

  const portalType = resolvePortalType(recipientRole);
  const siteVisitMatch = path.match(/[?&](?:siteVisitId|open|highlight)=([^&]+)/);
  const siteVisitId = siteVisitMatch?.[1] ? decodeURIComponent(siteVisitMatch[1]) : null;
  const highlightMatch = path.match(/[?&]highlight=([^&]+)/);
  const highlight = highlightMatch?.[1] ? decodeURIComponent(highlightMatch[1]) : null;

  if (portalType === 'SALES') {
    if (path.includes('/customer/site-visits') || path.includes('/dashboard/sales-crm/site-visits')) {
      return siteVisitId ? `/sales/meetings${qsSiteVisitId(siteVisitId)}` : path.replace(/^\/(customer|dashboard)[^?]*/, '/sales/meetings');
    }
    if (path.includes('/customer/bookings/') || path.includes('/dashboard/property-bookings/')) {
      const bookingKey = path.split('/').pop()?.split('?')[0];
      return bookingKey ? `/sales/bookings${qsHighlight(bookingKey)}` : '/sales/bookings';
    }
    if (path.includes('/customer/payments') || path.includes('/dashboard/property-payments')) {
      return highlight ? `/sales/payments${qsHighlight(highlight)}` : '/sales/payments';
    }
    if (path.includes('/customer/profile') || path.match(/\/dashboard\/users\/\d+/)) {
      const userId = path.match(/\/(\d+)(?:\?|$)/)?.[1];
      return userId ? `/sales/customers/${userId}` : '/sales/customers';
    }
    if (path.includes('/dashboard/sales-crm/meetings') || path.includes('/customer/site-visits')) {
      if (siteVisitId) return `/sales/meetings${qsSiteVisitId(siteVisitId)}`;
      if (highlight) return `/sales/meetings${qsHighlight(highlight)}`;
    }
    if (path.includes('/dashboard/sales-crm/leads')) {
      return highlight ? `/sales/leads${qsHighlight(highlight)}` : '/sales/leads';
    }
    if (path.includes('/dashboard/properties/')) {
      const propertyId = path.match(/\/properties\/([^/?]+)/)?.[1];
      return propertyId ? `/sales/properties/${propertyId}` : '/sales/properties';
    }
    if (path.startsWith('/customer/') || path.startsWith('/dashboard/')) {
      return inboxUrl(recipientRole);
    }
  }

  if (portalType === 'CUSTOMER') {
    if (path.includes('/sales/meetings') || path.includes('/dashboard/sales-crm/site-visits')) {
      if (siteVisitId) return `/customer/site-visits${qsSiteVisitId(siteVisitId)}`;
      if (highlight) return `/customer/site-visits${qsParams({ highlight })}`;
    }
    if (path.includes('/sales/bookings') || path.includes('/dashboard/property-bookings')) {
      const bookingKey = highlight || path.match(/\/property-bookings\/([^/?]+)/)?.[1];
      return bookingKey ? `/customer/bookings/${bookingKey}` : '/customer/bookings';
    }
    if (path.includes('/sales/payments') || path.includes('/dashboard/property-payments')) {
      return highlight ? `/customer/payments${qsHighlight(highlight)}` : '/customer/payments';
    }
    if (path.includes('/sales/customers/')) {
      return '/customer/profile';
    }
    if (path.startsWith('/sales/') || path.startsWith('/dashboard/')) {
      return inboxUrl(recipientRole);
    }
  }

  if (portalType === 'ADMIN') {
    if (path.startsWith('/sales/meetings')) {
      if (siteVisitId) {
        return `/dashboard/sales-crm/site-visits${qsParams({ tab: 'visits', siteVisitId })}`;
      }
      if (highlight) return `/dashboard/sales-crm/meetings${qsHighlight(highlight)}`;
    }
    if (path.startsWith('/sales/customers/')) {
      const userId = path.match(/\/customers\/(\d+)/)?.[1];
      return userId ? `/dashboard/users/${userId}` : '/dashboard/sales-crm/customer-assignment';
    }
    if (path.startsWith('/sales/bookings')) {
      return highlight ? `/dashboard/property-bookings/${highlight}` : '/dashboard/property-bookings';
    }
    if (path.startsWith('/sales/payments')) {
      return highlight ? `/dashboard/property-payments/${highlight}` : '/dashboard/property-payments';
    }
    if (path.startsWith('/customer/')) {
      return inboxUrl(recipientRole);
    }
  }

  if (siteVisitId) {
    if (isSales(recipientRole) && path.includes('/customer/site-visits')) {
      path = `/sales/meetings${qsSiteVisitId(siteVisitId)}`;
    } else if (isCustomer(recipientRole) && (path.includes('/sales/meetings') || path.includes('/dashboard/sales-crm/site-visits'))) {
      path = `/customer/site-visits${qsSiteVisitId(siteVisitId)}`;
    }
  }

  if (path.startsWith('/payment/') && isCustomer(recipientRole)) {
    path = `/customer/payment/${path.slice('/payment/'.length)}`;
  }

  if (path.match(/^\/dashboard\/bookings(\/|$)/)) {
    const legacyMatch = path.match(/^\/dashboard\/bookings\/([^/]+)/);
    const segment = legacyMatch?.[1];
    if (segment && segment !== 'list' && segment !== 'new') {
      return `/dashboard/property-bookings/${segment}${url.includes('?') ? url.slice(url.indexOf('?')) : ''}`;
    }
    return '/dashboard/property-bookings';
  }

  const genericListPaths = new Set([
    '/dashboard/bookings',
    '/dashboard/bookings/list',
    '/sales/bookings',
    '/customer/bookings',
    '/sales/properties',
    '/sales/ventures',
    '/sales/leads',
    '/sales/revenue',
  ]);

  if (genericListPaths.has(path)) return null;

  return path;
}

function resolveActionUrl({
  entityType,
  entityId,
  recipientRole,
  eventType = null,
  actionUrl = null,
  metadata = {},
  portalType = null,
}) {
  const params = {
    ...resolveEffectiveNotificationEntity({
      entityType: entityType || metadata?.entityType || null,
      entityId: entityId ?? metadata?.entityId ?? metadata?.leadId ?? metadata?.meetingId ?? null,
      eventType,
      metadata: metadata || {},
    }),
    recipientRole,
    metadata: metadata || {},
  };

  const built = buildActionUrl(params);
  if (built) return built;

  const normalized = normalizeLegacyActionUrl(actionUrl, recipientRole);
  if (normalized) return normalized;

  if (['PASSWORD_RESET', 'USER_CREATED'].includes(eventType)) {
    if (isCustomer(recipientRole)) return '/customer/set-password';
    if (isSales(recipientRole)) return '/sales/set-password';
  }

  if (eventType === 'WELCOME') {
    if (isCustomer(recipientRole)) return '/customer/dashboard';
    if (isSales(recipientRole)) return '/sales/dashboard';
  }

  return inboxUrl(recipientRole);
}

function enrichBookingMetadata(booking, metadata = {}) {
  if (!booking) return metadata;
  const plain = booking.get ? booking.get({ plain: true }) : booking;
  return {
    ...metadata,
    bookingId: plain.id,
    bookingUuid: plain.uuid,
    bookingNumber: plain.bookingNumber,
    customerUserId: plain.customerUserId ?? metadata.customerUserId,
  };
}

module.exports = {
  buildActionUrl,
  normalizeLegacyActionUrl,
  resolveActionUrl,
  resolvePortalType,
  resolveEffectiveNotificationEntity,
  inboxUrl,
  adminPropertyBookingUrl,
  enrichBookingMetadata,
};
