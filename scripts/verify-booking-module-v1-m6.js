'use strict';

/**
 * Booking Module Milestone 6 — REST API Layer verification.
 * Prints BOOKING_M6_VERIFY_OK on success.
 */
require('dotenv').config();

const fs = require('fs');
const http = require('http');
const path = require('path');
const app = require('../app');
const serverState = require('../state');
const {
  sequelize,
  User,
  PlotInventoryPlot,
  PlotReservation,
  PlotTimelineEvent,
  PlotStatusHistory,
  Booking,
  BookingParty,
  BookingTimeline,
  BookingStatusHistory,
  BookingDocument,
  BookingNote,
  BookingPaymentProjection,
} = require('../models');
const { migrateBookingModuleV1 } = require('../bootstrap/schemaPatches');
const authService = require('../services/authService');
const { ROLES } = require('../constants/hierarchy');

const LAYOUT_REF = 'LYT-M6-BKG-API';
const PLOT_REF = 'PLT-M6-BKG-API';
const API_PREFIX = '/api/v1/admin/bookings-module';
const LEGACY_BOOKINGS = '/api/v1/admin/bookings';

function assert(failures, condition, label) {
  if (!condition) failures.push(label);
}

async function cleanup() {
  const bookings = await Booking.findAll({
    where: { plotRef: PLOT_REF },
  });
  const plot = await PlotInventoryPlot.findOne({ where: { plotRef: PLOT_REF } });
  const allBookings = [...bookings];
  if (plot) {
    const byEntity = await Booking.findAll({
      where: { entityType: 'PLOT', entityId: plot.id },
    });
    for (const b of byEntity) {
      if (!allBookings.some((x) => x.id === b.id)) allBookings.push(b);
    }
  }

  for (const booking of allBookings) {
    await BookingTimeline.destroy({ where: { bookingId: booking.id } }).catch(() => undefined);
    await BookingStatusHistory.destroy({ where: { bookingId: booking.id } }).catch(() => undefined);
    await BookingPaymentProjection.destroy({ where: { bookingId: booking.id } }).catch(() => undefined);
    await BookingParty.destroy({ where: { bookingId: booking.id } }).catch(() => undefined);
    await BookingDocument.destroy({ where: { bookingId: booking.id } }).catch(() => undefined);
    await BookingNote.destroy({ where: { bookingId: booking.id } }).catch(() => undefined);
    await booking.destroy().catch(() => undefined);
  }

  const reservations = await PlotReservation.findAll({ where: { plotRef: PLOT_REF } });
  for (const reservation of reservations) {
    await PlotTimelineEvent.destroy({ where: { reservationId: reservation.id } }).catch(() => undefined);
    await reservation.destroy().catch(() => undefined);
  }

  await PlotTimelineEvent.destroy({ where: { plotRef: PLOT_REF } }).catch(() => undefined);
  await PlotStatusHistory.destroy({ where: { plotRef: PLOT_REF } }).catch(() => undefined);

  if (plot) {
    await plot.update({
      status: 'Available',
      lifecycleStatus: 'AVAILABLE',
      activeReservationId: null,
      activeBookingId: null,
      isDeleted: false,
      totalPrice: 300000,
      currentPrice: 300000,
    });
  }
}

async function ensurePlot() {
  let plot = await PlotInventoryPlot.findOne({ where: { plotRef: PLOT_REF } });
  if (!plot) {
    plot = await PlotInventoryPlot.create({
      plotRef: PLOT_REF,
      plotNumber: 'M6-A1',
      layoutRef: LAYOUT_REF,
      ventureRef: 'VNT-M6-BKG',
      areaSqYards: 150,
      ratePerSqYard: 2000,
      totalPrice: 300000,
      area: 150,
      currentPrice: 300000,
      basePrice: 300000,
      status: 'Available',
      lifecycleStatus: 'AVAILABLE',
      bookingState: 'NONE',
      propertyType: 'RESIDENTIAL_PLOT',
      areaUnit: 'SQ_YARDS',
      shapeType: 'POLYGON',
      polygonPoints: [],
      metadata: { source: 'm6-verify' },
      attributes: {},
      isDeleted: false,
    });
  } else {
    await plot.update({
      status: 'Available',
      lifecycleStatus: 'AVAILABLE',
      activeReservationId: null,
      activeBookingId: null,
      isDeleted: false,
      totalPrice: 300000,
      currentPrice: 300000,
    });
  }
  return plot;
}

async function getAdminToken() {
  const admin = await User.findOne({ where: { role: ROLES.ADMIN, status: 'ACTIVE' } });
  if (!admin) return null;
  return { token: authService.signToken(admin), user: admin };
}

async function getNonAdminToken() {
  const user = await User.findOne({
    where: {
      status: 'ACTIVE',
      role: { [require('sequelize').Op.ne]: ROLES.ADMIN },
    },
  });
  if (!user) return null;
  return { token: authService.signToken(user), user };
}

function startServer() {
  serverState.ready = true;
  serverState.failed = false;
  return new Promise((resolve) => {
    const server = http.createServer(app);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${port}` });
    });
  });
}

async function api(baseUrl, method, pathName, { token, body } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const response = await fetch(`${baseUrl}${pathName}`, {
    method,
    headers,
    body: body == null ? undefined : JSON.stringify(body),
  });
  const json = await response.json().catch(() => ({}));
  return { status: response.status, body: json };
}

function scanControllerNoBusinessLogic(failures) {
  const file = path.join(__dirname, '../controllers/bookingModuleController.js');
  const src = fs.readFileSync(file, 'utf8');
  assert(failures, !/PlotInventoryPlot/.test(src), 'controller_no_plot_model');
  assert(failures, !/\.updatePlotStatus\b/.test(src), 'controller_no_plot_status');
  assert(failures, !/Booking\.create\b/.test(src), 'controller_no_booking_create');
  assert(failures, !/PlotReservation\.create\b/.test(src), 'controller_no_reservation_create');
  assert(failures, !/remainingBalance\s*=/.test(src), 'controller_no_payment_calc');
  assert(failures, /reservationEngine/.test(src), 'controller_uses_reservation_engine');
  assert(failures, /bookingEngine/.test(src), 'controller_uses_booking_engine');
  assert(failures, /bookingApiValidation/.test(src), 'controller_uses_validation');
}

async function main() {
  const failures = [];
  await sequelize.authenticate();
  await migrateBookingModuleV1();
  await cleanup();
  await ensurePlot();

  scanControllerNoBusinessLogic(failures);

  // Legacy route file still present and registered
  assert(
    failures,
    fs.existsSync(path.join(__dirname, '../routes/v1/admin/bookings.js')),
    'legacy_bookings_route_file'
  );
  assert(
    failures,
    fs.existsSync(path.join(__dirname, '../routes/v1/admin/bookingModule.js')),
    'booking_module_route_file'
  );

  const adminAuth = await getAdminToken();
  assert(failures, Boolean(adminAuth?.token), 'admin_token');
  if (!adminAuth?.token) {
    console.error('BOOKING_M6_VERIFY_FAILED', failures);
    process.exitCode = 1;
    await sequelize.close();
    return;
  }

  const { server, baseUrl } = await startServer();
  const token = adminAuth.token;

  try {
    // --- Auth ---
    const noAuth = await api(baseUrl, 'GET', `${API_PREFIX}/`);
    assert(failures, noAuth.status === 401, `auth_required:${noAuth.status}`);

    const nonAdmin = await getNonAdminToken();
    if (nonAdmin?.token) {
      const forbidden = await api(baseUrl, 'GET', `${API_PREFIX}/`, { token: nonAdmin.token });
      assert(failures, forbidden.status === 403, `authz_forbidden:${forbidden.status}`);
    } else {
      failures.push('authz_skipped_no_non_admin');
    }

    // --- Validation failure ---
    const badCreate = await api(baseUrl, 'POST', `${API_PREFIX}/reservations`, {
      token,
      body: { customerName: 'X' },
    });
    assert(failures, badCreate.status === 400, `validation_status:${badCreate.status}`);
    assert(failures, badCreate.body.success === false, 'validation_success_false');
    assert(failures, badCreate.body.code === 'VALIDATION_ERROR', `validation_code:${badCreate.body.code}`);

    // --- Reservation APIs ---
    const created = await api(baseUrl, 'POST', `${API_PREFIX}/reservations`, {
      token,
      body: {
        plotRef: PLOT_REF,
        customerName: 'M6 API Customer',
        mobile: '9999933001',
        email: 'm6api@example.com',
        tokenAmount: 5000,
        autoApprove: false,
        source: 'ADMIN',
      },
    });
    assert(failures, created.status === 201, `reservation_create:${created.status}`);
    assert(failures, created.body.success === true, 'reservation_create_success');
    const reservationId = created.body.data?.id;
    assert(failures, Boolean(reservationId), 'reservation_id');

    const approved = await api(baseUrl, 'POST', `${API_PREFIX}/reservations/${reservationId}/approve`, {
      token,
      body: { reason: 'M6 approve' },
    });
    assert(failures, approved.status === 200, `reservation_approve:${approved.status}`);
    assert(failures, approved.body.data?.reservationStatus === 'ACTIVE', 'reservation_active');

    const extended = await api(baseUrl, 'POST', `${API_PREFIX}/reservations/${reservationId}/extend`, {
      token,
      body: { days: 5 },
    });
    assert(failures, extended.status === 200, `reservation_extend:${extended.status}`);

    // --- Convert ---
    const converted = await api(baseUrl, 'POST', `${API_PREFIX}/convert`, {
      token,
      body: {
        reservationId,
        agreementValue: 300000,
        advancePaid: 25000,
      },
    });
    assert(failures, converted.status === 201, `convert:${converted.status}`);
    assert(failures, converted.body.success === true, 'convert_success');
    const bookingId = converted.body.data?.booking?.id;
    assert(failures, Boolean(bookingId), 'booking_id');
    assert(failures, Boolean(converted.body.data?.projection), 'convert_projection');

    // --- Get / list / pagination ---
    const listed = await api(baseUrl, 'GET', `${API_PREFIX}/?page=1&limit=10&sort=createdAt&order=DESC`, {
      token,
    });
    assert(failures, listed.status === 200, `list:${listed.status}`);
    assert(failures, Array.isArray(listed.body.data), 'list_data_array');
    assert(failures, listed.body.pagination?.page === 1, 'pagination_page');
    assert(failures, listed.body.pagination?.limit === 10, 'pagination_limit');

    const got = await api(baseUrl, 'GET', `${API_PREFIX}/${bookingId}`, { token });
    assert(failures, got.status === 200, `get:${got.status}`);
    assert(failures, got.body.data?.id === bookingId, 'get_id');

    const updated = await api(baseUrl, 'PUT', `${API_PREFIX}/${bookingId}`, {
      token,
      body: { comments: 'M6 updated comments' },
    });
    assert(failures, updated.status === 200, `update:${updated.status}`);
    assert(failures, updated.body.data?.comments === 'M6 updated comments', 'update_comments');

    // --- Status / related ---
    const statusChange = await api(baseUrl, 'POST', `${API_PREFIX}/${bookingId}/status`, {
      token,
      body: { toStatus: 'FULLY_PAID', reason: 'M6 mark paid', forceOverride: true },
    });
    assert(failures, statusChange.status === 200, `status:${statusChange.status}`);

    const timeline = await api(baseUrl, 'GET', `${API_PREFIX}/${bookingId}/timeline`, { token });
    assert(failures, timeline.status === 200, `timeline:${timeline.status}`);
    assert(failures, Array.isArray(timeline.body.data) && timeline.body.data.length >= 1, 'timeline_rows');

    const history = await api(baseUrl, 'GET', `${API_PREFIX}/${bookingId}/status-history`, { token });
    assert(failures, history.status === 200, `history:${history.status}`);
    assert(failures, Array.isArray(history.body.data) && history.body.data.length >= 1, 'history_rows');

    const parties = await api(baseUrl, 'GET', `${API_PREFIX}/${bookingId}/parties`, { token });
    assert(failures, parties.status === 200, `parties:${parties.status}`);
    assert(failures, Array.isArray(parties.body.data) && parties.body.data.length >= 1, 'parties_rows');

    const addParty = await api(baseUrl, 'POST', `${API_PREFIX}/${bookingId}/parties`, {
      token,
      body: {
        role: 'JOINT_BUYER',
        displayName: 'M6 Joint Buyer',
        mobile: '9999933002',
      },
    });
    assert(failures, addParty.status === 201, `add_party:${addParty.status}`);

    const docs = await api(baseUrl, 'GET', `${API_PREFIX}/${bookingId}/documents`, { token });
    assert(failures, docs.status === 200, `documents:${docs.status}`);

    const addDoc = await api(baseUrl, 'POST', `${API_PREFIX}/${bookingId}/documents`, {
      token,
      body: {
        documentType: 'AGREEMENT',
        title: 'M6 Agreement',
        fileUrl: 'https://example.com/m6-agreement.pdf',
        mimeType: 'application/pdf',
      },
    });
    assert(failures, addDoc.status === 201, `add_document:${addDoc.status}`);

    const notes = await api(baseUrl, 'GET', `${API_PREFIX}/${bookingId}/notes`, { token });
    assert(failures, notes.status === 200, `notes:${notes.status}`);

    const addNote = await api(baseUrl, 'POST', `${API_PREFIX}/${bookingId}/notes`, {
      token,
      body: { body: 'M6 internal note', noteType: 'INTERNAL' },
    });
    assert(failures, addNote.status === 201, `add_note:${addNote.status}`);

    const projection = await api(baseUrl, 'GET', `${API_PREFIX}/${bookingId}/payment-projection`, {
      token,
    });
    assert(failures, projection.status === 200, `projection:${projection.status}`);
    assert(failures, Number(projection.body.data?.agreedSaleValue) === 300000, 'projection_value');

    // --- Transfer ---
    const transferred = await api(baseUrl, 'POST', `${API_PREFIX}/${bookingId}/transfer`, {
      token,
      body: {
        customerName: 'M6 Transferee',
        mobile: '9999933003',
        reason: 'M6 ownership transfer',
      },
    });
    assert(failures, transferred.status === 200, `transfer:${transferred.status}`);
    assert(
      failures,
      transferred.body.data?.bookingStatus === 'TRANSFERRED'
        || transferred.body.data?.status === 'TRANSFERRED',
      'transfer_status'
    );

    // --- Cancel + Reopen on a fresh booking ---
    await cleanup();
    await ensurePlot();
    const r2 = await api(baseUrl, 'POST', `${API_PREFIX}/reservations`, {
      token,
      body: {
        plotRef: PLOT_REF,
        customerName: 'M6 Reopen Customer',
        mobile: '9999933004',
        autoApprove: true,
        source: 'ADMIN',
      },
    });
    assert(failures, r2.status === 201, `r2_create:${r2.status}`);
    // autoApprove creates ACTIVE — convertible
    const c2 = await api(baseUrl, 'POST', `${API_PREFIX}/convert`, {
      token,
      body: { reservationId: r2.body.data.id, agreementValue: 300000, advancePaid: 0 },
    });
    assert(failures, c2.status === 201, `c2_convert:${c2.status}`);
    const b2 = c2.body.data.booking.id;

    const cancelled = await api(baseUrl, 'POST', `${API_PREFIX}/${b2}/cancel`, {
      token,
      body: { reason: 'M6 cancel for reopen' },
    });
    assert(failures, cancelled.status === 200, `cancel:${cancelled.status}`);

    const reopened = await api(baseUrl, 'POST', `${API_PREFIX}/${b2}/reopen`, {
      token,
      body: { reason: 'M6 administrative reopen' },
    });
    assert(failures, reopened.status === 200, `reopen:${reopened.status}`);
    assert(
      failures,
      reopened.body.data?.bookingStatus === 'REOPENED',
      `reopen_status:${reopened.body.data?.bookingStatus}`
    );

    // --- Reservation cancel / release / expire paths (fresh) ---
    await cleanup();
    await ensurePlot();
    const rCancel = await api(baseUrl, 'POST', `${API_PREFIX}/reservations`, {
      token,
      body: {
        plotRef: PLOT_REF,
        customerName: 'M6 Cancel Res',
        mobile: '9999933005',
        autoApprove: true,
        source: 'ADMIN',
      },
    });
    const cancelRes = await api(
      baseUrl,
      'POST',
      `${API_PREFIX}/reservations/${rCancel.body.data.id}/cancel`,
      { token, body: { reason: 'M6 res cancel' } }
    );
    assert(failures, cancelRes.status === 200, `res_cancel:${cancelRes.status}`);

    await cleanup();
    await ensurePlot();
    const rRelease = await api(baseUrl, 'POST', `${API_PREFIX}/reservations`, {
      token,
      body: {
        plotRef: PLOT_REF,
        customerName: 'M6 Release Res',
        mobile: '9999933006',
        autoApprove: true,
        source: 'ADMIN',
      },
    });
    const releaseRes = await api(
      baseUrl,
      'POST',
      `${API_PREFIX}/reservations/${rRelease.body.data.id}/release`,
      { token, body: { reason: 'M6 release' } }
    );
    assert(failures, releaseRes.status === 200, `res_release:${releaseRes.status}`);

    await cleanup();
    await ensurePlot();
    const rExpire = await api(baseUrl, 'POST', `${API_PREFIX}/reservations`, {
      token,
      body: {
        plotRef: PLOT_REF,
        customerName: 'M6 Expire Res',
        mobile: '9999933007',
        autoApprove: true,
        source: 'ADMIN',
      },
    });
    const expireRes = await api(
      baseUrl,
      'POST',
      `${API_PREFIX}/reservations/${rExpire.body.data.id}/expire`,
      { token, body: { reason: 'M6 expire', forceOverride: true } }
    );
    assert(failures, expireRes.status === 200, `res_expire:${expireRes.status}`);

    // --- Legacy compatibility: legacy bookings route still responds (auth required) ---
    const legacy = await api(baseUrl, 'GET', LEGACY_BOOKINGS);
    assert(failures, legacy.status === 401, `legacy_bookings_still_mounted:${legacy.status}`);

    await cleanup();
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }

  if (failures.length) {
    console.error('BOOKING_M6_VERIFY_FAILED', failures);
    process.exitCode = 1;
  } else {
    console.log('BOOKING_M6_VERIFY_OK');
  }

  await sequelize.close();
}

main().catch(async (error) => {
  console.error('BOOKING_M6_VERIFY_ERROR', error);
  process.exitCode = 1;
  try { await sequelize.close(); } catch { /* ignore */ }
});
