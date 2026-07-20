'use strict';

const MASTER_LIFECYCLE_STAGES = [
  'NEW_ENQUIRY',
  'SALES_ASSIGNED',
  'SALES_CONTACTED',
  'SITE_VISIT_REQUESTED',
  'SITE_VISIT_SCHEDULED',
  'SITE_VISIT_CONFIRMED',
  'SITE_VISIT_COMPLETED',
  'NEGOTIATION_STARTED',
  'NEGOTIATION_IN_PROGRESS',
  'PRICE_FINALIZED',
  'BOOKING_CREATED',
  'BOOKING_CONFIRMED',
  'RESERVATION_ACTIVE',
  'PAYMENT_PENDING',
  'PAYMENT_COMPLETED',
  'PAYMENT_VERIFIED',
  'RECEIPT_GENERATED',
  'LEGAL_DOCUMENTS_SHARED',
  'REGISTRATION_IN_PROGRESS',
  'REGISTRATION_COMPLETED',
  'PROPERTY_SOLD',
];

const END_LIFECYCLE_STAGES = [
  'NOT_INTERESTED',
  'LOST',
  'BOOKING_CANCELLED',
  'RESERVATION_EXPIRED',
  'PAYMENT_FAILED',
  'PROPERTY_REOPENED',
  'CUSTOMER_CANCELLED',
];

const ALL_LIFECYCLE_STAGES = [...MASTER_LIFECYCLE_STAGES, ...END_LIFECYCLE_STAGES];

const STAGE_INDEX = Object.fromEntries(ALL_LIFECYCLE_STAGES.map((stage, index) => [stage, index]));

const TIMELINE_DISPLAY_STEPS = [
  { key: 'enquiry', label: 'Enquiry Submitted', stages: ['NEW_ENQUIRY'] },
  { key: 'sales_assigned', label: 'Sales Assigned', stages: ['SALES_ASSIGNED'] },
  { key: 'sales_contacted', label: 'Sales Contacted', stages: ['SALES_CONTACTED'] },
  { key: 'site_visit_requested', label: 'Site Visit Requested', stages: ['SITE_VISIT_REQUESTED'] },
  { key: 'site_visit_scheduled', label: 'Site Visit Scheduled', stages: ['SITE_VISIT_SCHEDULED'] },
  { key: 'site_visit_confirmed', label: 'Site Visit Confirmed', stages: ['SITE_VISIT_CONFIRMED'] },
  { key: 'site_visit_completed', label: 'Site Visit Completed', stages: ['SITE_VISIT_COMPLETED'] },
  { key: 'negotiation', label: 'Negotiation', stages: ['NEGOTIATION_STARTED', 'NEGOTIATION_IN_PROGRESS', 'PRICE_FINALIZED'] },
  { key: 'booking', label: 'Booking', stages: ['BOOKING_CREATED', 'BOOKING_CONFIRMED'] },
  { key: 'reservation', label: 'Reservation', stages: ['RESERVATION_ACTIVE'] },
  { key: 'payment', label: 'Payment', stages: ['PAYMENT_PENDING', 'PAYMENT_COMPLETED', 'PAYMENT_VERIFIED'] },
  { key: 'receipt', label: 'Receipt', stages: ['RECEIPT_GENERATED'] },
  { key: 'documents', label: 'Documents', stages: ['LEGAL_DOCUMENTS_SHARED'] },
  { key: 'registration', label: 'Registration', stages: ['REGISTRATION_IN_PROGRESS', 'REGISTRATION_COMPLETED'] },
  { key: 'sold', label: 'Sold', stages: ['PROPERTY_SOLD'] },
];

const STAGE_LABELS = Object.fromEntries(
  ALL_LIFECYCLE_STAGES.map((stage) => [stage, stage.replace(/_/g, ' ')]),
);

const STAGE_NOTIFICATIONS = {
  NEW_ENQUIRY: { title: 'Enquiry Submitted', customer: 'Your property enquiry has been submitted.', sales: 'New enquiry received.', admin: 'New customer enquiry submitted.' },
  SALES_ASSIGNED: { title: 'Sales Representative Assigned', customer: 'A sales representative has been assigned to assist you.', sales: 'You have been assigned a new customer enquiry.', admin: 'Sales representative assigned to enquiry.' },
  SALES_CONTACTED: { title: 'Sales Contact', customer: 'Our sales team has contacted you regarding your enquiry.', sales: 'Customer contact recorded.', admin: 'Sales contacted customer.' },
  SITE_VISIT_REQUESTED: { title: 'Site Visit Requested', customer: 'Your site visit request has been submitted.', sales: 'Customer requested a site visit.', admin: 'Site visit requested.' },
  SITE_VISIT_SCHEDULED: { title: 'Site Visit Scheduled', customer: 'Your site visit has been scheduled.', sales: 'Site visit scheduled.', admin: 'Site visit scheduled.' },
  SITE_VISIT_CONFIRMED: { title: 'Site Visit Confirmed', customer: 'Your site visit is confirmed.', sales: 'Site visit confirmed.', admin: 'Site visit confirmed.' },
  SITE_VISIT_COMPLETED: { title: 'Site Visit Completed', customer: 'Your site visit has been completed.', sales: 'Site visit marked completed.', admin: 'Site visit completed.' },
  NEGOTIATION_STARTED: { title: 'Negotiation Started', customer: 'Price negotiation has started.', sales: 'Negotiation started with customer.', admin: 'Negotiation started.' },
  NEGOTIATION_IN_PROGRESS: { title: 'Negotiation Updated', customer: 'Negotiation details have been updated.', sales: 'Negotiation updated.', admin: 'Negotiation in progress.' },
  PRICE_FINALIZED: { title: 'Price Finalized', customer: 'The final price has been agreed.', sales: 'Price finalized with customer.', admin: 'Price finalized.' },
  BOOKING_CREATED: { title: 'Booking Created', customer: 'Your booking has been created.', sales: 'Customer booking created.', admin: 'New booking created.' },
  BOOKING_CONFIRMED: { title: 'Booking Confirmed', customer: 'Your booking is confirmed.', sales: 'Booking confirmed.', admin: 'Booking confirmed.' },
  RESERVATION_ACTIVE: { title: 'Reservation Active', customer: 'Your property reservation is active.', sales: 'Reservation active for customer.', admin: 'Reservation confirmed.' },
  PAYMENT_PENDING: { title: 'Payment Pending', customer: 'Payment is pending for your booking.', sales: 'Customer payment pending.', admin: 'Payment pending.' },
  PAYMENT_COMPLETED: { title: 'Payment Received', customer: 'Payment received successfully.', sales: 'Customer payment received.', admin: 'Payment completed.' },
  PAYMENT_VERIFIED: { title: 'Payment Verified', customer: 'Your payment has been verified.', sales: 'Payment verified.', admin: 'Payment verified.' },
  RECEIPT_GENERATED: { title: 'Receipt Generated', customer: 'Your payment receipt is available.', sales: 'Receipt generated.', admin: 'Receipt generated.' },
  LEGAL_DOCUMENTS_SHARED: { title: 'Documents Shared', customer: 'Legal documents are available for download.', sales: 'Documents shared with customer.', admin: 'Legal documents uploaded.' },
  REGISTRATION_IN_PROGRESS: { title: 'Registration In Progress', customer: 'Property registration is in progress.', sales: 'Registration in progress.', admin: 'Registration started.' },
  REGISTRATION_COMPLETED: { title: 'Registration Completed', customer: 'Property registration is complete.', sales: 'Registration completed.', admin: 'Registration completed.' },
  PROPERTY_SOLD: { title: 'Property Sold', customer: 'Congratulations! Your property purchase is complete.', sales: 'Sale completed.', admin: 'Property marked sold.' },
  NOT_INTERESTED: { title: 'Not Interested', customer: 'Your enquiry has been closed.', sales: 'Customer not interested.', admin: 'Customer marked not interested.' },
  LOST: { title: 'Lead Lost', customer: 'Your enquiry has been closed.', sales: 'Lead lost.', admin: 'Lead marked lost.' },
  BOOKING_CANCELLED: { title: 'Booking Cancelled', customer: 'Your booking has been cancelled.', sales: 'Booking cancelled.', admin: 'Booking cancelled.' },
  RESERVATION_EXPIRED: { title: 'Reservation Expired', customer: 'Your reservation has expired.', sales: 'Reservation expired.', admin: 'Reservation expired.' },
  PAYMENT_FAILED: { title: 'Payment Failed', customer: 'Your payment could not be processed.', sales: 'Customer payment failed.', admin: 'Payment failed.' },
  PROPERTY_REOPENED: { title: 'Property Available', customer: 'The property is available again.', sales: 'Property reopened.', admin: 'Property reopened.' },
  CUSTOMER_CANCELLED: { title: 'Cancelled', customer: 'Your request has been cancelled.', sales: 'Customer cancelled.', admin: 'Customer cancelled.' },
};

const SITE_VISIT_STATUS_TO_STAGE = {
  REQUESTED: 'SITE_VISIT_REQUESTED',
  SALES_CONTACTED: 'SALES_CONTACTED',
  CUSTOMER_CONFIRMED: 'SITE_VISIT_CONFIRMED',
  VEHICLE_REQUESTED: 'SITE_VISIT_SCHEDULED',
  VEHICLE_ASSIGNED: 'SITE_VISIT_SCHEDULED',
  VISIT_CONFIRMED: 'SITE_VISIT_CONFIRMED',
  IN_PROGRESS: 'SITE_VISIT_CONFIRMED',
  COMPLETED: 'SITE_VISIT_COMPLETED',
  OUTCOME_UPDATED: 'SITE_VISIT_COMPLETED',
  RESCHEDULED: 'SITE_VISIT_SCHEDULED',
  REJECTED: 'CUSTOMER_CANCELLED',
  CANCELLED: 'CUSTOMER_CANCELLED',
};

const OUTCOME_TO_LIFECYCLE_STAGE = {
  INTERESTED: 'SITE_VISIT_COMPLETED',
  NEED_FOLLOWUP: 'SITE_VISIT_COMPLETED',
  NEGOTIATION: 'NEGOTIATION_STARTED',
  BOOKED: 'BOOKING_CREATED',
  NOT_INTERESTED: 'NOT_INTERESTED',
  LOST: 'LOST',
};

module.exports = {
  MASTER_LIFECYCLE_STAGES,
  END_LIFECYCLE_STAGES,
  ALL_LIFECYCLE_STAGES,
  STAGE_INDEX,
  TIMELINE_DISPLAY_STEPS,
  STAGE_LABELS,
  STAGE_NOTIFICATIONS,
  SITE_VISIT_STATUS_TO_STAGE,
  OUTCOME_TO_LIFECYCLE_STAGE,
};
