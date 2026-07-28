'use strict';

/**
 * Booking Module REST controller (admin).
 * Thin HTTP layer — validation + engine/API service only.
 */

const reservationEngine = require('../services/booking/reservationEngine');
const bookingEngine = require('../services/booking/bookingEngine');
const bookingApiService = require('../services/booking/bookingApiService');
const {
  validateReservationCreate,
  validateReservationId,
  validateReservationApprove,
  validateReservationExtend,
  validateReservationCancel,
  validateReservationRelease,
  validateReservationExpire,
  validateConversion,
  validateBookingId,
  validateBookingUpdate,
  validateBookingStatusChange,
  validateBookingCancel,
  validateBookingTransfer,
  validateBookingReopen,
  validatePartyCreate,
  validateDocumentCreate,
  validateNoteCreate,
  validateBookingListQuery,
} = require('../services/booking/bookingApiValidation');
const { ReservationError } = require('../services/booking/reservationErrors');
const { BookingError } = require('../services/booking/bookingErrors');

function actorId(req) {
  return req.user?.id || null;
}

function sendError(res, error, req = null) {
  const isDomain = error instanceof BookingError
    || error instanceof ReservationError
    || error.code === 'VALIDATION_ERROR'
    || error.name === 'BookingApiValidationError'
    || (error.status && error.code);

  if (isDomain) {
    const status = error.status || 400;
    const payload = {
      success: false,
      message: error.message,
      code: error.code || 'BOOKING_API_ERROR',
      errors: Array.isArray(error.errors) ? error.errors : [],
    };
    if (error.details) payload.details = error.details;
    const requestId = req?.requestId || req?.headers?.['x-request-id'] || null;
    if (requestId) payload.requestId = requestId;
    return res.status(status).json(payload);
  }
  throw error;
}

function logRequest(req, meta = {}) {
  const startedAt = req._bookingApiStartedAt || Date.now();
  const duration = Date.now() - startedAt;
  // eslint-disable-next-line no-console
  console.log(JSON.stringify({
    scope: 'bookingModuleApi',
    requestId: req.requestId || req.headers['x-request-id'] || null,
    method: req.method,
    path: req.path,
    actor: actorId(req),
    bookingId: meta.bookingId || null,
    reservationId: meta.reservationId || null,
    status: meta.status || null,
    durationMs: duration,
  }));
}

function withTiming(handler) {
  return async (req, res, next) => {
    req._bookingApiStartedAt = Date.now();
    try {
      await handler(req, res, next);
    } catch (error) {
      try {
        logRequest(req, { status: error.status || 500 });
        return sendError(res, error, req);
      } catch (err) {
        return next(err);
      }
    }
  };
}

function toPlain(row) {
  if (!row) return null;
  return typeof row.get === 'function' ? row.get({ plain: true }) : row;
}

class BookingModuleController {
  // --- Reservations ---

  createReservation = withTiming(async (req, res) => {
    const payload = validateReservationCreate(req.body || {});
    const reservation = await reservationEngine.createReservation(payload, {
      actorUserId: actorId(req),
    });
    logRequest(req, { reservationId: reservation.id, status: 201 });
    return res.status(201).json({
      success: true,
      message: 'Reservation created.',
      data: toPlain(reservation),
    });
  });

  approveReservation = withTiming(async (req, res) => {
    const { id } = validateReservationId(req.params);
    const payload = validateReservationApprove(req.body || {});
    const reservation = await reservationEngine.activateReservation(id, {
      actorUserId: actorId(req),
      reason: payload.reason,
      forceOverride: payload.forceOverride,
    });
    logRequest(req, { reservationId: reservation.id, status: 200 });
    return res.json({
      success: true,
      message: 'Reservation approved.',
      data: toPlain(reservation),
    });
  });

  extendReservation = withTiming(async (req, res) => {
    const { id } = validateReservationId(req.params);
    const payload = validateReservationExtend(req.body || {});
    const reservation = await reservationEngine.extendReservation(
      id,
      { days: payload.days, expiryDate: payload.expiryDate },
      {
        actorUserId: actorId(req),
        reason: payload.reason,
      }
    );
    logRequest(req, { reservationId: reservation.id, status: 200 });
    return res.json({
      success: true,
      message: 'Reservation extended.',
      data: toPlain(reservation),
    });
  });

  cancelReservation = withTiming(async (req, res) => {
    const { id } = validateReservationId(req.params);
    const payload = validateReservationCancel(req.body || {});
    const reservation = await reservationEngine.cancelReservation(id, {
      actorUserId: actorId(req),
      reason: payload.reason,
      forceOverride: payload.forceOverride,
    });
    logRequest(req, { reservationId: reservation.id, status: 200 });
    return res.json({
      success: true,
      message: 'Reservation cancelled.',
      data: toPlain(reservation),
    });
  });

  releaseReservation = withTiming(async (req, res) => {
    const { id } = validateReservationId(req.params);
    const payload = validateReservationRelease(req.body || {});
    const reservation = await reservationEngine.releaseReservation(id, {
      actorUserId: actorId(req),
      reason: payload.reason,
      forceOverride: payload.forceOverride,
    });
    logRequest(req, { reservationId: reservation.id, status: 200 });
    return res.json({
      success: true,
      message: 'Reservation released.',
      data: toPlain(reservation),
    });
  });

  expireReservation = withTiming(async (req, res) => {
    const { id } = validateReservationId(req.params);
    const payload = validateReservationExpire(req.body || {});
    const reservation = await reservationEngine.expireReservation(id, {
      actorUserId: actorId(req),
      reason: payload.reason,
      forceOverride: payload.forceOverride,
    });
    logRequest(req, { reservationId: reservation.id, status: 200 });
    return res.json({
      success: true,
      message: 'Reservation expired.',
      data: toPlain(reservation),
    });
  });

  // --- Bookings ---

  convertReservation = withTiming(async (req, res) => {
    const payload = validateConversion(req.body || {});
    const result = await bookingEngine.convertReservationToBooking(
      payload.reservationId,
      {
        agreementValue: payload.agreementValue,
        advancePaid: payload.advancePaid,
        comments: payload.comments,
        draft: payload.draft,
        source: payload.source,
        metadata: payload.metadata,
      },
      { actorUserId: actorId(req) }
    );
    logRequest(req, {
      bookingId: result.booking?.id,
      reservationId: payload.reservationId,
      status: 201,
    });
    return res.status(201).json({
      success: true,
      message: 'Reservation converted to booking.',
      data: {
        booking: toPlain(result.booking),
        projection: toPlain(result.projection),
        reservation: toPlain(result.reservation),
        plot: toPlain(result.plot),
      },
    });
  });

  listBookings = withTiming(async (req, res) => {
    const filters = validateBookingListQuery(req.query || {});
    const data = await bookingApiService.listBookings(filters);
    logRequest(req, { status: 200 });
    return res.json({
      success: true,
      message: 'Bookings listed.',
      data: data.items,
      pagination: data.pagination,
    });
  });

  getBooking = withTiming(async (req, res) => {
    const { bookingId } = validateBookingId(req.params);
    const data = await bookingApiService.getBooking(bookingId);
    logRequest(req, { bookingId, status: 200 });
    return res.json({
      success: true,
      message: 'Booking retrieved.',
      data,
    });
  });

  updateBooking = withTiming(async (req, res) => {
    const { bookingId } = validateBookingId(req.params);
    const payload = validateBookingUpdate(req.body || {});
    const data = await bookingApiService.updateBookingFields(
      bookingId,
      payload,
      actorId(req)
    );
    logRequest(req, { bookingId, status: 200 });
    return res.json({
      success: true,
      message: 'Booking updated.',
      data,
    });
  });

  changeStatus = withTiming(async (req, res) => {
    const { bookingId } = validateBookingId(req.params);
    const payload = validateBookingStatusChange(req.body || {});
    const booking = await bookingEngine.transition(bookingId, payload.toStatus, {
      actorUserId: actorId(req),
      reason: payload.reason,
      forceOverride: payload.forceOverride,
    });
    logRequest(req, { bookingId, status: 200 });
    return res.json({
      success: true,
      message: `Booking status changed to ${payload.toStatus}.`,
      data: toPlain(booking),
    });
  });

  cancelBooking = withTiming(async (req, res) => {
    const { bookingId } = validateBookingId(req.params);
    const payload = validateBookingCancel(req.body || {});
    const booking = await bookingEngine.cancelBooking(bookingId, {
      actorUserId: actorId(req),
      reason: payload.reason,
      forceOverride: payload.forceOverride,
    });
    logRequest(req, { bookingId, status: 200 });
    return res.json({
      success: true,
      message: 'Booking cancelled.',
      data: toPlain(booking),
    });
  });

  transferBooking = withTiming(async (req, res) => {
    const { bookingId } = validateBookingId(req.params);
    const payload = validateBookingTransfer(req.body || {});
    const booking = await bookingEngine.transferBooking(bookingId, payload, {
      actorUserId: actorId(req),
      forceOverride: payload.forceOverride,
    });
    logRequest(req, { bookingId, status: 200 });
    return res.json({
      success: true,
      message: 'Booking transferred.',
      data: toPlain(booking),
    });
  });

  reopenBooking = withTiming(async (req, res) => {
    const { bookingId } = validateBookingId(req.params);
    const payload = validateBookingReopen(req.body || {});
    const booking = await bookingEngine.reopenBooking(bookingId, {
      actorUserId: actorId(req),
      reason: payload.reason,
      forceOverride: payload.forceOverride,
    });
    logRequest(req, { bookingId, status: 200 });
    return res.json({
      success: true,
      message: 'Booking reopened.',
      data: toPlain(booking),
    });
  });

  // --- Related resources ---

  getTimeline = withTiming(async (req, res) => {
    const { bookingId } = validateBookingId(req.params);
    const data = await bookingApiService.listTimeline(bookingId);
    logRequest(req, { bookingId, status: 200 });
    return res.json({ success: true, message: 'Timeline retrieved.', data });
  });

  getStatusHistory = withTiming(async (req, res) => {
    const { bookingId } = validateBookingId(req.params);
    const data = await bookingApiService.listStatusHistory(bookingId);
    logRequest(req, { bookingId, status: 200 });
    return res.json({ success: true, message: 'Status history retrieved.', data });
  });

  getParties = withTiming(async (req, res) => {
    const { bookingId } = validateBookingId(req.params);
    const data = await bookingApiService.listParties(bookingId);
    logRequest(req, { bookingId, status: 200 });
    return res.json({ success: true, message: 'Parties retrieved.', data });
  });

  addParty = withTiming(async (req, res) => {
    const { bookingId } = validateBookingId(req.params);
    const payload = validatePartyCreate(req.body || {});
    const data = await bookingApiService.addParty(bookingId, payload, actorId(req));
    logRequest(req, { bookingId, status: 201 });
    return res.status(201).json({ success: true, message: 'Party added.', data });
  });

  getDocuments = withTiming(async (req, res) => {
    const { bookingId } = validateBookingId(req.params);
    const data = await bookingApiService.listDocuments(bookingId);
    logRequest(req, { bookingId, status: 200 });
    return res.json({ success: true, message: 'Documents retrieved.', data });
  });

  addDocument = withTiming(async (req, res) => {
    const { bookingId } = validateBookingId(req.params);
    const payload = validateDocumentCreate(req.body || {});
    const data = await bookingApiService.addDocument(bookingId, payload, actorId(req));
    logRequest(req, { bookingId, status: 201 });
    return res.status(201).json({ success: true, message: 'Document added.', data });
  });

  getNotes = withTiming(async (req, res) => {
    const { bookingId } = validateBookingId(req.params);
    const data = await bookingApiService.listNotes(bookingId);
    logRequest(req, { bookingId, status: 200 });
    return res.json({ success: true, message: 'Notes retrieved.', data });
  });

  addNote = withTiming(async (req, res) => {
    const { bookingId } = validateBookingId(req.params);
    const payload = validateNoteCreate(req.body || {});
    const data = await bookingApiService.addNote(bookingId, payload, actorId(req));
    logRequest(req, { bookingId, status: 201 });
    return res.status(201).json({ success: true, message: 'Note added.', data });
  });

  getPaymentProjection = withTiming(async (req, res) => {
    const { bookingId } = validateBookingId(req.params);
    const data = await bookingApiService.getPaymentProjection(bookingId);
    logRequest(req, { bookingId, status: 200 });
    return res.json({
      success: true,
      message: 'Payment projection retrieved.',
      data,
    });
  });
}

module.exports = new BookingModuleController();
