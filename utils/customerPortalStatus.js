'use strict';

const ENQUIRY_STATUS_LABELS = {
  NEW: 'Pending',
  ASSIGNED: 'Assigned',
  APPROVED: 'Completed',
  CONVERTED: 'Completed',
  CLOSED: 'Closed',
  REJECTED: 'Rejected',
};

const ENQUIRY_STATUS_GROUPS = {
  Pending: ['NEW'],
  Assigned: ['ASSIGNED'],
  Completed: ['APPROVED', 'CONVERTED'],
  Closed: ['CLOSED'],
  Rejected: ['REJECTED'],
};

const VISIT_STATUS_LABELS = {
  UPCOMING: 'Pending',
  COMPLETED: 'Completed',
  CANCELLED: 'Cancelled',
};

function mapEnquiryDisplayStatus(status) {
  return ENQUIRY_STATUS_LABELS[status] || status;
}

function mapVisitDisplayStatus(status, assigneeUserId = null) {
  if (status === 'UPCOMING') return assigneeUserId ? 'Scheduled' : 'Pending';
  return VISIT_STATUS_LABELS[status] || status;
}

function enquiryDbStatusesForFilter(label) {
  if (!label) return null;
  const key = String(label).trim();
  if (ENQUIRY_STATUS_GROUPS[key]) return ENQUIRY_STATUS_GROUPS[key];
  const match = Object.entries(ENQUIRY_STATUS_LABELS).find(([, value]) => value.toLowerCase() === key.toLowerCase());
  return match ? [match[0]] : [key.toUpperCase()];
}

function visitDbStatusesForFilter(label) {
  if (!label) return null;
  const normalized = String(label).trim().toLowerCase();
  if (normalized === 'pending') return ['UPCOMING'];
  if (normalized === 'scheduled') return ['UPCOMING'];
  if (normalized === 'completed') return ['COMPLETED'];
  if (normalized === 'cancelled') return ['CANCELLED'];
  return [String(label).toUpperCase()];
}

function enquiryPermissions(status, hasScheduledVisit = false) {
  const editableStatuses = ['NEW', 'ASSIGNED'];
  const canEdit = editableStatuses.includes(status) && !hasScheduledVisit;
  const canDelete = status === 'NEW';
  return { canEdit, canDelete };
}

function visitPermissions(status) {
  const canEdit = status === 'UPCOMING';
  const canDelete = status === 'UPCOMING';
  return { canEdit, canDelete };
}

function bookingPermissions(status, paymentStatus) {
  const paidStatuses = ['SUCCESS', 'APPROVED'];
  const paid = paidStatuses.includes(paymentStatus)
    || ['BOOKED', 'RESERVED', 'PARTIALLY_PAID', 'FULLY_PAID', 'REGISTRATION_PENDING', 'COMPLETED', 'REGISTERED', 'SOLD'].includes(status);
  const canEdit = !paid;
  const canCancel = ['PAYMENT_PENDING', 'RESERVED', 'PARTIALLY_PAID'].includes(status);
  return { canEdit, canCancel, canPay: false };
}

function buildEnquiryTimeline(enquiry, siteVisit = null) {
  const events = [
    { key: 'created', label: 'Created', at: enquiry.createdAt, completed: true },
  ];
  if (enquiry.assigneeUserId || enquiry.status !== 'NEW') {
    events.push({ key: 'assigned', label: 'Assigned', at: enquiry.updatedAt, completed: true });
  }
  if (['ASSIGNED', 'APPROVED', 'CONVERTED', 'CLOSED'].includes(enquiry.status)) {
    events.push({ key: 'contacted', label: 'Sales Contacted', at: enquiry.updatedAt, completed: true });
  }
  if (siteVisit || enquiry.needSiteVisit) {
    events.push({
      key: 'site_visit',
      label: 'Site Visit',
      at: siteVisit?.meetingDate || enquiry.preferredSiteVisitDate,
      completed: siteVisit?.status === 'COMPLETED',
    });
  }
  if (['APPROVED', 'CONVERTED'].includes(enquiry.status)) {
    events.push({ key: 'booking', label: 'Booking', at: enquiry.updatedAt, completed: true });
    events.push({ key: 'completed', label: 'Completed', at: enquiry.updatedAt, completed: true });
  }
  if (enquiry.status === 'CLOSED') {
    events.push({ key: 'closed', label: 'Closed', at: enquiry.updatedAt, completed: true });
  }
  if (enquiry.status === 'REJECTED') {
    events.push({ key: 'rejected', label: 'Rejected', at: enquiry.updatedAt, completed: true });
  }
  return events;
}

function buildVisitTimeline(visit) {
  return [
    { key: 'created', label: 'Requested', at: visit.createdAt, completed: true },
    { key: 'scheduled', label: 'Scheduled', at: visit.meetingDate, completed: visit.status !== 'UPCOMING' || Boolean(visit.assigneeUserId) },
    { key: 'completed', label: 'Completed', at: visit.updatedAt, completed: visit.status === 'COMPLETED' },
    { key: 'cancelled', label: 'Cancelled', at: visit.updatedAt, completed: visit.status === 'CANCELLED' },
  ];
}

function buildBookingTimeline(booking) {
  const events = [
    { key: 'created', label: 'Created', at: booking.createdAt, completed: true },
  ];
  if (['RESERVED', 'PARTIALLY_PAID', 'FULLY_PAID', 'REGISTRATION_PENDING', 'COMPLETED', 'BOOKED', 'REGISTERED', 'SOLD'].includes(booking.status)) {
    events.push({
      key: 'reserved',
      label: 'Reserved',
      at: booking.reservationExpiresAt || booking.updatedAt,
      completed: true,
    });
  }
  if (Number(booking.totalPaid || 0) > 0) {
    events.push({
      key: 'partial_payment',
      label: 'Partial Payment',
      at: booking.paidAt || booking.updatedAt,
      completed: ['PARTIALLY_PAID', 'FULLY_PAID', 'REGISTRATION_PENDING', 'COMPLETED'].includes(booking.status),
    });
  }
  if (['FULLY_PAID', 'REGISTRATION_PENDING', 'COMPLETED'].includes(booking.status)) {
    events.push({
      key: 'fully_paid',
      label: 'Fully Paid',
      at: booking.updatedAt,
      completed: true,
    });
  }
  if (['REGISTRATION_PENDING', 'COMPLETED'].includes(booking.status)) {
    events.push({
      key: 'registration',
      label: 'Registration Pending',
      at: booking.updatedAt,
      completed: booking.status === 'COMPLETED',
    });
  }
  if (booking.status === 'EXPIRED') {
    events.push({ key: 'expired', label: 'Reservation Expired', at: booking.updatedAt, completed: true });
  }
  if (booking.status === 'CANCELLED') {
    events.push({ key: 'cancelled', label: 'Cancelled', at: booking.updatedAt, completed: true });
  }
  events.push({
    key: 'completed',
    label: 'Completed',
    at: booking.updatedAt,
    completed: ['COMPLETED', 'SOLD'].includes(booking.status),
  });
  return events;
}

function mapPaymentDisplayStatus(status) {
  if (status === 'SUCCESS' || status === 'APPROVED') return 'Approved';
  if (status === 'PENDING_APPROVAL') return 'Pending Approval';
  if (status === 'REJECTED') return 'Rejected';
  if (status === 'FAILED') return 'Failed';
  if (status === 'INITIATED') return 'Pending';
  return status;
}

function paymentDbStatusesForFilter(label) {
  if (!label) return null;
  const normalized = String(label).trim().toLowerCase();
  if (normalized === 'completed' || normalized === 'success' || normalized === 'approved' || normalized === 'payment completed') {
    return ['SUCCESS', 'APPROVED'];
  }
  if (normalized === 'failed') return ['FAILED'];
  if (normalized === 'rejected') return ['REJECTED'];
  if (normalized === 'pending approval') return ['PENDING_APPROVAL'];
  if (normalized === 'pending' || normalized === 'initiated') return ['INITIATED', 'PENDING_APPROVAL'];
  return [String(label).toUpperCase()];
}

function buildPaymentTimeline(payment) {
  const approved = payment.status === 'SUCCESS' || payment.status === 'APPROVED';
  const rejected = payment.status === 'REJECTED';
  return [
    { key: 'initiated', label: 'Submitted', at: payment.createdAt, completed: true },
    { key: 'review', label: 'Under Review', at: payment.updatedAt, completed: ['PENDING_APPROVAL', 'APPROVED', 'SUCCESS', 'REJECTED'].includes(payment.status) },
    { key: 'approved', label: 'Approved', at: payment.approvedAt || payment.paidAt, completed: approved },
    { key: 'rejected', label: 'Rejected', at: payment.rejectedAt, completed: rejected },
    { key: 'failed', label: 'Failed', at: payment.updatedAt, completed: payment.status === 'FAILED' },
  ];
}

function mapWishlistPropertyStatus(status) {
  if (status === 'AVAILABLE') return 'Available';
  if (['BOOKED', 'RESERVED'].includes(status)) return 'Booked';
  if (['SOLD', 'REGISTERED'].includes(status)) return 'Sold';
  if (status === 'INACTIVE') return 'Unavailable';
  return status;
}

function wishlistPropertyStatusesForFilter(label) {
  if (!label) return null;
  const normalized = String(label).trim().toLowerCase();
  if (normalized === 'available') return ['AVAILABLE'];
  if (normalized === 'booked') return ['BOOKED', 'RESERVED'];
  if (normalized === 'sold') return ['SOLD', 'REGISTERED'];
  if (normalized === 'unavailable') return ['INACTIVE'];
  return [String(label).toUpperCase()];
}

function buildWishlistTimeline(item) {
  return [
    { key: 'saved', label: 'Saved', at: item.createdAt, completed: true },
    { key: 'available', label: 'Available', at: item.updatedAt, completed: item.property?.status === 'AVAILABLE' },
    { key: 'booked', label: 'Booked', at: item.updatedAt, completed: ['BOOKED', 'RESERVED', 'SOLD', 'REGISTERED'].includes(item.property?.status) },
  ];
}

module.exports = {
  mapEnquiryDisplayStatus,
  mapVisitDisplayStatus,
  enquiryDbStatusesForFilter,
  visitDbStatusesForFilter,
  enquiryPermissions,
  visitPermissions,
  bookingPermissions,
  mapPaymentDisplayStatus,
  paymentDbStatusesForFilter,
  mapWishlistPropertyStatus,
  wishlistPropertyStatusesForFilter,
  buildEnquiryTimeline,
  buildVisitTimeline,
  buildBookingTimeline,
  buildPaymentTimeline,
  buildWishlistTimeline,
};
