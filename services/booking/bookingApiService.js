'use strict';

/**
 * Booking Module API query + satellite resource helpers (M6).
 * Lifecycle mutations stay in Reservation/Booking engines.
 * This layer only reads bookings and manages related resource rows.
 */

const { Op } = require('sequelize');
const {
  Booking,
  BookingParty,
  BookingTimeline,
  BookingStatusHistory,
  BookingDocument,
  BookingNote,
  BookingPaymentProjection,
  PlotReservation,
} = require('../../models');
const { BookingError, bookingNotFound } = require('./bookingErrors');

function toPlain(row) {
  if (!row) return null;
  return typeof row.get === 'function' ? row.get({ plain: true }) : row;
}

async function loadBookingOrThrow(bookingId) {
  const raw = String(bookingId || '').trim();
  if (!raw) throw bookingNotFound(bookingId);

  let booking = null;
  if (/^\d+$/.test(raw)) {
    booking = await Booking.findByPk(Number(raw));
  } else {
    booking = await Booking.findOne({
      where: {
        [Op.or]: [
          { bookingNumber: raw },
          { bookingReference: raw },
          { uuid: raw },
        ],
      },
    });
  }

  if (!booking || booking.isDeleted) throw bookingNotFound(bookingId);
  return booking;
}

function serializeBooking(booking) {
  return toPlain(booking);
}

async function getBooking(bookingId) {
  const booking = await loadBookingOrThrow(bookingId);
  const [parties, projection, reservation] = await Promise.all([
    BookingParty.findAll({
      where: { bookingId: booking.id },
      order: [['isPrimary', 'DESC'], ['id', 'ASC']],
    }),
    BookingPaymentProjection.findOne({ where: { bookingId: booking.id } }),
    booking.reservationId
      ? PlotReservation.findByPk(booking.reservationId)
      : PlotReservation.findOne({ where: { bookingId: booking.id } }),
  ]);

  return {
    ...serializeBooking(booking),
    parties: parties.map(toPlain),
    paymentProjection: toPlain(projection),
    reservation: toPlain(reservation),
  };
}

async function listBookings(filters = {}) {
  const where = {
    isDeleted: { [Op.or]: [false, null] },
  };

  if (filters.bookingStatus) where.bookingStatus = filters.bookingStatus;
  if (filters.status) where.status = filters.status;
  if (filters.customerId) where.customerUserId = filters.customerId;
  if (filters.plotId) {
    where[Op.or] = [
      { plotId: filters.plotId },
      { entityType: 'PLOT', entityId: filters.plotId },
    ];
  }
  if (filters.search) {
    const like = `%${filters.search}%`;
    where[Op.and] = [
      ...(where[Op.and] || []),
      {
        [Op.or]: [
          { bookingNumber: { [Op.iLike]: like } },
          { bookingReference: { [Op.iLike]: like } },
          { customerName: { [Op.iLike]: like } },
          { mobile: { [Op.iLike]: like } },
          { plotRef: { [Op.iLike]: like } },
        ],
      },
    ];
  }

  // Optional filter via reservationStatus requires join/subquery
  let reservationInclude = null;
  if (filters.reservationStatus) {
    reservationInclude = {
      model: PlotReservation,
      as: 'reservation',
      required: true,
      where: {
        [Op.or]: [
          { reservationStatus: filters.reservationStatus },
          { status: filters.reservationStatus },
        ],
      },
    };
  }

  const offset = (filters.page - 1) * filters.limit;
  const findOptions = {
    where,
    order: [[filters.sort, filters.order]],
    limit: filters.limit,
    offset,
    distinct: true,
  };
  if (reservationInclude) {
    findOptions.include = [reservationInclude];
  }

  const { rows, count } = await Booking.findAndCountAll(findOptions);

  return {
    items: rows.map(serializeBooking),
    pagination: {
      page: filters.page,
      limit: filters.limit,
      total: count,
      totalPages: Math.max(1, Math.ceil(count / filters.limit)),
      sort: filters.sort,
      order: filters.order,
    },
  };
}

const BOOKING_FIELD_ALLOWLIST = Object.freeze([
  'customerName',
  'mobile',
  'email',
  'comments',
  'assigneeUserId',
  'metadata',
]);

function sanitizeMetadataMerge(prior, incoming) {
  const base = prior && typeof prior === 'object' && !Array.isArray(prior) ? { ...prior } : {};
  if (!incoming || typeof incoming !== 'object' || Array.isArray(incoming)) return base;
  for (const [key, value] of Object.entries(incoming)) {
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
    base[key] = value;
  }
  return base;
}

async function updateBookingFields(bookingId, fields, actorUserId = null) {
  const booking = await loadBookingOrThrow(bookingId);
  const updates = { updatedBy: actorUserId };
  for (const key of BOOKING_FIELD_ALLOWLIST) {
    if (!Object.prototype.hasOwnProperty.call(fields || {}, key)) continue;
    if (key === 'metadata') {
      const prior = booking.metadata && typeof booking.metadata === 'object' ? booking.metadata : {};
      updates.metadata = sanitizeMetadataMerge(prior, fields.metadata);
    } else {
      updates[key] = fields[key];
    }
  }
  await booking.update(updates);
  await booking.reload();
  return serializeBooking(booking);
}

async function listTimeline(bookingId) {
  const booking = await loadBookingOrThrow(bookingId);
  const rows = await BookingTimeline.findAll({
    where: { bookingId: booking.id },
    order: [['createdAt', 'DESC'], ['id', 'DESC']],
  });
  return rows.map(toPlain);
}

async function listStatusHistory(bookingId) {
  const booking = await loadBookingOrThrow(bookingId);
  const rows = await BookingStatusHistory.findAll({
    where: { bookingId: booking.id },
    order: [['createdAt', 'DESC'], ['id', 'DESC']],
  });
  return rows.map(toPlain);
}

async function listParties(bookingId) {
  const booking = await loadBookingOrThrow(bookingId);
  const rows = await BookingParty.findAll({
    where: { bookingId: booking.id },
    order: [['isPrimary', 'DESC'], ['id', 'ASC']],
  });
  return rows.map(toPlain);
}

async function addParty(bookingId, payload, actorUserId = null) {
  const booking = await loadBookingOrThrow(bookingId);
  const party = await BookingParty.create({
    bookingId: booking.id,
    role: payload.role,
    displayName: payload.displayName,
    mobile: payload.mobile,
    email: payload.email,
    userId: payload.userId,
    sharePercent: payload.sharePercent,
    isPrimary: Boolean(payload.isPrimary),
    notes: payload.notes,
    metadata: payload.metadata || {},
    createdBy: actorUserId,
    updatedBy: actorUserId,
    startedAt: new Date(),
  });
  return toPlain(party);
}

async function listDocuments(bookingId) {
  const booking = await loadBookingOrThrow(bookingId);
  const rows = await BookingDocument.findAll({
    where: { bookingId: booking.id },
    order: [['createdAt', 'DESC']],
  });
  return rows.map(toPlain);
}

async function addDocument(bookingId, payload, actorUserId = null) {
  const booking = await loadBookingOrThrow(bookingId);
  const doc = await BookingDocument.create({
    bookingId: booking.id,
    documentType: payload.documentType,
    title: payload.title,
    fileUrl: payload.fileUrl,
    mimeType: payload.mimeType,
    fileSizeBytes: payload.fileSizeBytes,
    version: payload.version || 1,
    isPrimary: Boolean(payload.isPrimary),
    visibleToCustomer: Boolean(payload.visibleToCustomer),
    uploadedBy: actorUserId,
    createdBy: actorUserId,
    updatedBy: actorUserId,
    metadata: payload.metadata || {},
  });
  return toPlain(doc);
}

async function listNotes(bookingId) {
  const booking = await loadBookingOrThrow(bookingId);
  const rows = await BookingNote.findAll({
    where: { bookingId: booking.id },
    order: [['isPinned', 'DESC'], ['createdAt', 'DESC']],
  });
  return rows.map(toPlain);
}

async function addNote(bookingId, payload, actorUserId = null) {
  const booking = await loadBookingOrThrow(bookingId);
  const note = await BookingNote.create({
    bookingId: booking.id,
    noteType: payload.noteType,
    title: payload.title,
    body: payload.body,
    isPinned: Boolean(payload.isPinned),
    visibleToCustomer: Boolean(payload.visibleToCustomer),
    createdBy: actorUserId,
    updatedBy: actorUserId,
    metadata: payload.metadata || {},
  });
  return toPlain(note);
}

async function getPaymentProjection(bookingId) {
  const booking = await loadBookingOrThrow(bookingId);
  const projection = await BookingPaymentProjection.findOne({
    where: { bookingId: booking.id },
  });
  if (!projection) {
    const error = new BookingError('Payment projection not found for booking', {
      code: 'PAYMENT_PROJECTION_NOT_FOUND',
      status: 404,
      details: { bookingId: booking.id },
    });
    throw error;
  }
  return toPlain(projection);
}

module.exports = {
  loadBookingOrThrow,
  getBooking,
  listBookings,
  updateBookingFields,
  listTimeline,
  listStatusHistory,
  listParties,
  addParty,
  listDocuments,
  addDocument,
  listNotes,
  addNote,
  getPaymentProjection,
};
