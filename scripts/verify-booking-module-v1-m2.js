'use strict';

/**
 * Booking Module Milestone 2 — models, associations, constants, helpers.
 * Prints BOOKING_M2_VERIFY_OK on success.
 */
require('dotenv').config();

const db = require('../models');
const bookingModuleConstants = require('../constants/bookingModule');
const helpers = require('../utils/bookingDomainHelpers');
const { BOOKING_STATUSES, BOOKING_ENTITY_TYPES } = require('../constants/booking');

const REQUIRED_MODELS = [
  'Booking',
  'BookingParty',
  'BookingTimeline',
  'BookingStatusHistory',
  'BookingDocument',
  'BookingNote',
  'BookingPaymentProjection',
  'PlotReservation',
  'PlotInventoryPlot',
];

const REQUIRED_BOOKING_ATTRS = [
  // Legacy BC
  'uuid', 'bookingNumber', 'bookingReference',
  'entityType', 'entityId',
  'customerName', 'mobile', 'status',
  'propertyPrice', 'totalPaid', 'remainingBalance',
  'assigneeUserId', 'customerUserId',
  'expiresAt', 'reservationExpiresAt', 'paidAt',
  // M1 additive
  'bookingStatus', 'reservationId',
  'plotId', 'plotRef', 'plotNumber', 'layoutRef', 'layoutName',
  'ventureRef', 'ventureName', 'source',
  'bookedAt', 'graceEndsAt', 'cancelledAt', 'completedAt',
  'transferredAt', 'transferredBy',
  'registrationId', 'registrationRef',
  'version', 'isDeleted', 'deletedAt',
  'createdBy', 'updatedBy', 'metadata', 'attributes',
];

const REQUIRED_RESERVATION_ATTRS = [
  'uuid', 'reservationNumber', 'plotId', 'plotRef', 'status', 'expiryDate',
  'bookingId', 'tokenAmount', 'source', 'metadata',
  'graceEndsAt', 'cancelledAt', 'expiredAt', 'updatedBy',
  'version', 'isDeleted', 'deletedAt', 'attributes',
];

const REQUIRED_ASSOCIATIONS = {
  Booking: [
    'assignee', 'customer', 'payments', 'installments', 'registration',
    'parties', 'timelineEvents', 'statusHistory', 'documents', 'notes',
    'paymentProjection', 'reservation', 'plot',
  ],
  BookingParty: ['booking'],
  BookingTimeline: ['booking'],
  BookingStatusHistory: ['booking'],
  BookingDocument: ['booking'],
  BookingNote: ['booking'],
  BookingPaymentProjection: ['booking'],
  PlotReservation: ['plot', 'booking', 'derivedBookings'],
  PlotInventoryPlot: ['bookings', 'reservations'],
};

function assert(failures, condition, label) {
  if (!condition) failures.push(label);
}

async function main() {
  const failures = [];

  for (const name of REQUIRED_MODELS) {
    if (!db[name]) failures.push(`missing_model:${name}`);
  }

  const Booking = db.Booking;
  if (Booking) {
    const attrs = Booking.rawAttributes || {};
    for (const key of REQUIRED_BOOKING_ATTRS) {
      if (!attrs[key]) failures.push(`missing_booking_attr:${key}`);
    }
    assert(failures, attrs.status?.defaultValue === 'PAYMENT_PENDING', 'legacy_status_default');
    assert(
      failures,
      Array.isArray(Booking.STATUSES) && Booking.STATUSES.includes('BOOKED'),
      'booking_statuses_export'
    );
    assert(
      failures,
      Array.isArray(Booking.ENTITY_TYPES) && Booking.ENTITY_TYPES.includes('PLOT'),
      'booking_entity_types'
    );
    assert(
      failures,
      Array.isArray(Booking.MODULE_STATUSES)
        && Booking.MODULE_STATUSES.includes('FULLY_PAID'),
      'booking_module_statuses'
    );
  }

  const Reservation = db.PlotReservation;
  if (Reservation) {
    const attrs = Reservation.rawAttributes || {};
    for (const key of REQUIRED_RESERVATION_ATTRS) {
      if (!attrs[key]) failures.push(`missing_reservation_attr:${key}`);
    }
  }

  for (const [modelName, aliases] of Object.entries(REQUIRED_ASSOCIATIONS)) {
    const model = db[modelName];
    if (!model) continue;
    const assocs = model.associations || {};
    for (const alias of aliases) {
      if (!assocs[alias]) failures.push(`missing_assoc:${modelName}.${alias}`);
    }
  }

  // Constants smoke
  assert(
    failures,
    bookingModuleConstants.BOOKING_MODULE_STATUSES.includes('BOOKED'),
    'const_booking_status'
  );
  assert(
    failures,
    bookingModuleConstants.RESERVATION_MODULE_STATUSES.includes('ACTIVE'),
    'const_reservation_status'
  );
  assert(
    failures,
    bookingModuleConstants.BOOKING_PARTY_ROLES.includes('PRIMARY_BUYER'),
    'const_party_role'
  );
  assert(
    failures,
    bookingModuleConstants.BOOKING_DOCUMENT_TYPES.includes('AGREEMENT'),
    'const_document_type'
  );
  assert(
    failures,
    bookingModuleConstants.BOOKING_TIMELINE_EVENT_TYPES.STATUS_CHANGED === 'STATUS_CHANGED',
    'const_timeline_event'
  );
  assert(
    failures,
    bookingModuleConstants.PAYMENT_PROJECTION_STATES.includes('PARTIAL'),
    'const_projection_state'
  );
  // Legacy constants untouched
  assert(failures, BOOKING_STATUSES.includes('PAYMENT_PENDING'), 'legacy_booking_const');
  assert(failures, BOOKING_ENTITY_TYPES.includes('PROPERTY'), 'legacy_entity_const');

  // Helper smoke (no DB writes)
  assert(failures, helpers.normalizeBookingStatus('payment_pending') === 'CONFIRMED', 'helper_legacy_map');
  assert(failures, helpers.normalizeBookingStatus('FULLY_PAID') === 'FULLY_PAID', 'helper_canonical');
  assert(failures, helpers.isTerminalBookingState('CANCELLED') === true, 'helper_terminal');
  assert(failures, helpers.isTerminalBookingState('CONFIRMED') === false, 'helper_non_terminal');
  assert(failures, helpers.normalizeReservationStatus('active') === 'ACTIVE', 'helper_reservation');
  assert(
    failures,
    helpers.isReservationExpired({
      status: 'ACTIVE',
      expiryDate: new Date(Date.now() - 60_000),
    }) === true,
    'helper_expired'
  );
  assert(
    failures,
    helpers.isReservationExpired({
      status: 'ACTIVE',
      expiryDate: new Date(Date.now() - 60_000),
      graceEndsAt: new Date(Date.now() + 60_000),
    }) === false,
    'helper_grace'
  );
  assert(
    failures,
    helpers.isPrimaryParty({ role: 'PRIMARY_BUYER', isPrimary: false }) === true,
    'helper_primary_party'
  );
  assert(
    failures,
    helpers.derivePaymentProjectionState({
      expectedTotal: 100,
      totalPaidProjected: 40,
    }) === 'PARTIAL',
    'helper_projection_partial'
  );

  const defaults = helpers.defaultBookingFields({ source: 'WEBSITE' });
  assert(failures, defaults.bookingStatus === 'CONFIRMED', 'helper_defaults_status');
  assert(failures, defaults.source === 'WEBSITE', 'helper_defaults_override');
  assert(failures, defaults.isDeleted === false, 'helper_defaults_deleted');

  // DB read BC — legacy models still query
  await db.sequelize.authenticate();

  const bookingSample = await db.Booking.findOne();
  if (bookingSample) {
    const plain = bookingSample.get({ plain: true });
    for (const key of ['bookingNumber', 'entityType', 'entityId', 'status', 'customerName']) {
      if (plain[key] == null) failures.push(`booking_read_null:${key}`);
    }
    // New fields present on instance
    assert(failures, Object.prototype.hasOwnProperty.call(plain, 'bookingStatus'), 'booking_field_bookingStatus');
    assert(failures, Object.prototype.hasOwnProperty.call(plain, 'version'), 'booking_field_version');
    assert(failures, Object.prototype.hasOwnProperty.call(plain, 'isDeleted'), 'booking_field_isDeleted');

    const view = helpers.readBookingFields(bookingSample);
    assert(failures, Boolean(view.bookingStatus), 'read_booking_status');
    assert(failures, view.status === plain.status, 'read_preserves_legacy_status');

    // Association resolve (include without requiring related rows)
    const withProj = await db.Booking.findByPk(bookingSample.id, {
      include: [
        { association: 'paymentProjection', required: false },
        { association: 'parties', required: false },
      ],
    });
    assert(failures, Boolean(withProj), 'booking_include_ok');
    console.log('booking_read_ok', {
      id: plain.id,
      bookingNumber: plain.bookingNumber,
      status: plain.status,
      bookingStatus: plain.bookingStatus,
      entityType: plain.entityType,
      hasProjection: Boolean(withProj.paymentProjection),
      partyCount: (withProj.parties || []).length,
    });
  } else {
    console.log('no_bookings_skip_db_read');
  }

  const reservationSample = await db.PlotReservation.findOne();
  if (reservationSample) {
    const plain = reservationSample.get({ plain: true });
    for (const key of ['reservationNumber', 'plotRef', 'status', 'expiryDate']) {
      if (plain[key] == null) failures.push(`reservation_read_null:${key}`);
    }
    assert(failures, Object.prototype.hasOwnProperty.call(plain, 'graceEndsAt'), 'reservation_field_grace');
    assert(failures, Object.prototype.hasOwnProperty.call(plain, 'version'), 'reservation_field_version');
    const view = helpers.readReservationFields(reservationSample);
    assert(failures, Boolean(view.status), 'read_reservation_status');
    console.log('reservation_read_ok', {
      id: plain.id,
      reservationNumber: plain.reservationNumber,
      status: plain.status,
      version: plain.version,
    });
  } else {
    console.log('no_reservations_skip_db_read');
  }

  // Ensure child models can instantiate attribute maps
  for (const name of [
    'BookingParty',
    'BookingTimeline',
    'BookingStatusHistory',
    'BookingDocument',
    'BookingNote',
    'BookingPaymentProjection',
  ]) {
    const model = db[name];
    if (!model?.rawAttributes?.bookingId) failures.push(`child_attr_bookingId:${name}`);
    if (!model?.rawAttributes?.uuid) failures.push(`child_attr_uuid:${name}`);
  }

  if (failures.length) {
    console.error('BOOKING_M2_VERIFY_FAILED', failures);
    process.exitCode = 1;
  } else {
    console.log('BOOKING_M2_VERIFY_OK');
  }

  await db.sequelize.close();
}

main().catch(async (error) => {
  console.error('BOOKING_M2_VERIFY_ERROR', error);
  process.exitCode = 1;
  try { await db.sequelize.close(); } catch { /* ignore */ }
});
