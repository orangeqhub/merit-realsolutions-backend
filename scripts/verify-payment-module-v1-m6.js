'use strict';

/**
 * Payment Module Milestone 6 — REST API Layer verification.
 * Prints PAYMENT_M6_VERIFY_OK on success.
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
  BookingPaymentProjection,
  BookingInstallment,
  Payment,
  PaymentTimeline,
  PaymentStatusHistory,
  PaymentAdjustment,
  PaymentReceipt,
  PaymentAllocation,
  InstallmentSchedule,
  Installment,
} = require('../models');
const {
  migrateBookingModuleV1,
  migratePaymentModuleV1,
} = require('../bootstrap/schemaPatches');
const authService = require('../services/authService');
const reservationEngine = require('../services/booking/reservationEngine');
const bookingEngine = require('../services/booking/bookingEngine');
const { ROLES } = require('../constants/hierarchy');

const LAYOUT_REF = 'LYT-M6-PAY-API';
const PLOT_REF = 'PLT-M6-PAY-API';
const API_PREFIX = '/api/v1/admin/payments-module';
const LEGACY_PAYMENTS = '/api/v1/admin/payments';

function assert(failures, condition, label) {
  if (!condition) failures.push(label);
}

async function cleanupPaymentsForBooking(bookingId) {
  const payments = await Payment.findAll({ where: { bookingId }, paranoid: false });
  for (const payment of payments) {
    await PaymentTimeline.destroy({ where: { paymentId: payment.id } }).catch(() => undefined);
    await PaymentStatusHistory.destroy({ where: { paymentId: payment.id } }).catch(() => undefined);
    await PaymentAdjustment.destroy({ where: { paymentId: payment.id } }).catch(() => undefined);
    await PaymentAllocation.destroy({ where: { paymentId: payment.id } }).catch(() => undefined);
    await PaymentReceipt.destroy({ where: { paymentId: payment.id } }).catch(() => undefined);
    await payment.destroy({ force: true }).catch(() => undefined);
  }
  const schedules = await InstallmentSchedule.findAll({
    where: { bookingId },
    paranoid: false,
  });
  for (const schedule of schedules) {
    await Installment.destroy({ where: { scheduleId: schedule.id }, force: true }).catch(() => undefined);
    await schedule.destroy({ force: true }).catch(() => undefined);
  }
  await BookingInstallment.destroy({ where: { bookingId }, force: true }).catch(() => undefined);
}

async function cleanup() {
  const bookings = await Booking.findAll({ where: { plotRef: PLOT_REF } });
  for (const booking of bookings) {
    await cleanupPaymentsForBooking(booking.id);
    await BookingTimeline.destroy({ where: { bookingId: booking.id } }).catch(() => undefined);
    await BookingStatusHistory.destroy({ where: { bookingId: booking.id } }).catch(() => undefined);
    await BookingPaymentProjection.destroy({ where: { bookingId: booking.id } }).catch(() => undefined);
    await BookingParty.destroy({ where: { bookingId: booking.id } }).catch(() => undefined);
    await booking.destroy().catch(() => undefined);
  }

  const reservations = await PlotReservation.findAll({ where: { plotRef: PLOT_REF } });
  for (const reservation of reservations) {
    await PlotTimelineEvent.destroy({ where: { reservationId: reservation.id } }).catch(() => undefined);
    await reservation.destroy().catch(() => undefined);
  }

  await PlotTimelineEvent.destroy({ where: { plotRef: PLOT_REF } }).catch(() => undefined);
  await PlotStatusHistory.destroy({ where: { plotRef: PLOT_REF } }).catch(() => undefined);

  const plot = await PlotInventoryPlot.findOne({ where: { plotRef: PLOT_REF } });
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
      plotNumber: 'M6-P1',
      layoutRef: LAYOUT_REF,
      ventureRef: 'VNT-M6-PAY',
      areaSqYards: 120,
      ratePerSqYard: 2500,
      totalPrice: 300000,
      area: 120,
      currentPrice: 300000,
      basePrice: 300000,
      status: 'Available',
      lifecycleStatus: 'AVAILABLE',
      bookingState: 'NONE',
      propertyType: 'RESIDENTIAL_PLOT',
      areaUnit: 'SQ_YARDS',
      shapeType: 'POLYGON',
      polygonPoints: [],
      metadata: { source: 'pay-m6-verify' },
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

async function makeConfirmedBooking(mobileSuffix) {
  const reservation = await reservationEngine.createReservation({
    plotRef: PLOT_REF,
    customerName: `Pay M6 API ${mobileSuffix}`,
    mobile: `9999955${mobileSuffix}`,
    email: `paym6${mobileSuffix}@example.com`,
    tokenAmount: 10000,
    autoActivate: true,
    source: 'ADMIN',
    holdDays: 15,
    graceDays: 2,
  });
  const converted = await bookingEngine.convertReservationToBooking(reservation.id, {
    agreementValue: 300000,
    advancePaid: 0,
  });
  return converted.booking;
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
  const file = path.join(__dirname, '../controllers/paymentModuleController.js');
  const src = fs.readFileSync(file, 'utf8');
  assert(failures, !/Payment\.create\b/.test(src), 'controller_no_payment_create');
  assert(failures, !/PaymentReceipt\.create\b/.test(src), 'controller_no_receipt_create');
  assert(failures, !/InstallmentSchedule\.create\b/.test(src), 'controller_no_schedule_create');
  assert(failures, !/sequelize\./.test(src), 'controller_no_sequelize');
  assert(failures, !/require\('\.\.\/models/.test(src), 'controller_no_models');
  assert(failures, /paymentApiService/.test(src), 'controller_uses_api_service');
  assert(failures, /paymentApiValidation/.test(src), 'controller_uses_validation');
}

async function main() {
  const failures = [];
  await sequelize.authenticate();
  await migrateBookingModuleV1();
  await migratePaymentModuleV1();
  await cleanup();
  await ensurePlot();

  scanControllerNoBusinessLogic(failures);

  assert(
    failures,
    fs.existsSync(path.join(__dirname, '../routes/v1/admin/payments.js')),
    'legacy_payments_route_file'
  );
  assert(
    failures,
    fs.existsSync(path.join(__dirname, '../routes/v1/admin/paymentModule.js')),
    'payment_module_route_file'
  );

  const adminIndex = fs.readFileSync(
    path.join(__dirname, '../routes/v1/admin/index.js'),
    'utf8'
  );
  assert(failures, /payments-module/.test(adminIndex), 'admin_index_mount');
  assert(failures, /['"]\/payments['"]/.test(adminIndex), 'legacy_payments_still_mounted');

  const adminAuth = await getAdminToken();
  assert(failures, Boolean(adminAuth?.token), 'admin_token');
  if (!adminAuth?.token) {
    console.error('PAYMENT_M6_VERIFY_FAILED', failures);
    process.exitCode = 1;
    await sequelize.close();
    return;
  }

  const booking = await makeConfirmedBooking('01');
  const { server, baseUrl } = await startServer();
  const token = adminAuth.token;

  try {
    // --- Auth ---
    const noAuth = await api(baseUrl, 'GET', `${API_PREFIX}/payments`);
    assert(failures, noAuth.status === 401, `auth_required:${noAuth.status}`);

    const nonAdmin = await getNonAdminToken();
    if (nonAdmin?.token) {
      const forbidden = await api(baseUrl, 'GET', `${API_PREFIX}/payments`, {
        token: nonAdmin.token,
      });
      assert(failures, forbidden.status === 403, `authz_forbidden:${forbidden.status}`);
    } else {
      failures.push('authz_skipped_no_non_admin');
    }

    // --- Validation ---
    const badCreate = await api(baseUrl, 'POST', `${API_PREFIX}/payments`, {
      token,
      body: { amount: -1 },
    });
    assert(failures, badCreate.status === 400, `validation_status:${badCreate.status}`);
    assert(failures, badCreate.body.success === false, 'validation_success_false');
    assert(
      failures,
      badCreate.body.code === 'VALIDATION_ERROR',
      `validation_code:${badCreate.body.code}`
    );

    // --- Schedule create/get ---
    const scheduleCreate = await api(
      baseUrl,
      'POST',
      `${API_PREFIX}/bookings/${booking.id}/installment-schedule`,
      {
        token,
        body: {
          totalAmount: 300000,
          advanceAmount: 50000,
          installmentCount: 4,
          includeFinal: true,
        },
      }
    );
    assert(failures, scheduleCreate.status === 201, `schedule_create:${scheduleCreate.status}`);
    assert(failures, scheduleCreate.body.success === true, 'schedule_create_success');
    assert(
      failures,
      Array.isArray(scheduleCreate.body.data?.installments)
        && scheduleCreate.body.data.installments.length === 6,
      'schedule_lines'
    );

    const scheduleGet = await api(
      baseUrl,
      'GET',
      `${API_PREFIX}/bookings/${booking.id}/installment-schedule`,
      { token }
    );
    assert(failures, scheduleGet.status === 200, `schedule_get:${scheduleGet.status}`);

    // --- Create payment ---
    const created = await api(baseUrl, 'POST', `${API_PREFIX}/payments`, {
      token,
      body: {
        bookingId: booking.id,
        amount: 50000,
        paymentMethod: 'CASH',
        remarks: 'm6 create',
      },
    });
    assert(failures, created.status === 201, `create:${created.status}`);
    assert(failures, created.body.success === true, 'create_success');
    const paymentId = created.body.data?.id;
    assert(failures, Boolean(paymentId), 'create_id');
    assert(failures, created.body.data?.paymentStatus === 'CREATED', 'create_status');

    // --- Update ---
    const updated = await api(baseUrl, 'PUT', `${API_PREFIX}/payments/${paymentId}`, {
      token,
      body: { remarks: 'm6 updated remarks' },
    });
    assert(failures, updated.status === 200, `update:${updated.status}`);
    assert(failures, updated.body.data?.remarks === 'm6 updated remarks', 'update_remarks');

    // --- Lifecycle ---
    const submitted = await api(
      baseUrl,
      'POST',
      `${API_PREFIX}/payments/${paymentId}/submit-verification`,
      { token, body: {} }
    );
    assert(failures, submitted.status === 200, `submit:${submitted.status}`);
    assert(
      failures,
      submitted.body.data?.paymentStatus === 'PENDING_VERIFICATION',
      'submit_status'
    );

    const verified = await api(baseUrl, 'POST', `${API_PREFIX}/payments/${paymentId}/verify`, {
      token,
      body: { verificationNotes: 'Cash counted', verifiedAmount: 50000 },
    });
    assert(failures, verified.status === 200, `verify:${verified.status}`);
    assert(failures, verified.body.data?.paymentStatus === 'VERIFIED', 'verify_status');

    const approved = await api(baseUrl, 'POST', `${API_PREFIX}/payments/${paymentId}/approve`, {
      token,
      body: { reason: 'm6 approve' },
    });
    assert(failures, approved.status === 200, `approve:${approved.status}`);
    assert(failures, approved.body.data?.paymentStatus === 'APPROVED', 'approve_status');

    const posted = await api(baseUrl, 'POST', `${API_PREFIX}/payments/${paymentId}/post`, {
      token,
      body: { reason: 'm6 post', settle: true, allocate: false },
    });
    assert(failures, posted.status === 200, `post:${posted.status}`);
    assert(failures, posted.body.data?.payment?.paymentStatus === 'POSTED', 'post_status');
    assert(failures, Boolean(posted.body.data?.receipt), 'post_receipt');

    // Allocate
    const installmentId = scheduleCreate.body.data.installments.find(
      (row) => row.allocationType === 'ADVANCE' || row.installmentNumber === 1
    )?.id;
    const allocated = await api(baseUrl, 'POST', `${API_PREFIX}/payments/${paymentId}/allocate`, {
      token,
      body: {
        mode: 'MANUAL',
        lines: [{ installmentId, amount: 50000 }],
      },
    });
    assert(failures, allocated.status === 200, `allocate:${allocated.status}`);
    assert(failures, Number(allocated.body.data?.allocatedTotal) === 50000, 'allocate_total');

    const allocations = await api(
      baseUrl,
      'GET',
      `${API_PREFIX}/payments/${paymentId}/allocations`,
      { token }
    );
    assert(failures, allocations.status === 200, `allocations:${allocations.status}`);
    assert(
      failures,
      Array.isArray(allocations.body.data?.allocations)
        && allocations.body.data.allocations.length >= 1,
      'allocations_rows'
    );

    // Reallocate
    const reallocated = await api(
      baseUrl,
      'POST',
      `${API_PREFIX}/payments/${paymentId}/reallocate`,
      {
        token,
        body: {
          mode: 'FIFO',
          reason: 'm6 reallocate',
        },
      }
    );
    assert(failures, reallocated.status === 200, `reallocate:${reallocated.status}`);

    // Receipt get / list / void
    const receiptGet = await api(
      baseUrl,
      'GET',
      `${API_PREFIX}/payments/${paymentId}/receipt`,
      { token }
    );
    assert(failures, receiptGet.status === 200, `receipt_get:${receiptGet.status}`);
    const receiptId = receiptGet.body.data?.id;
    assert(failures, Boolean(receiptId), 'receipt_id');

    const receiptsList = await api(
      baseUrl,
      'GET',
      `${API_PREFIX}/receipts?page=1&limit=10&receiptStatus=ISSUED`,
      { token }
    );
    assert(failures, receiptsList.status === 200, `receipts_list:${receiptsList.status}`);
    assert(failures, Array.isArray(receiptsList.body.data), 'receipts_data_array');
    assert(failures, Boolean(receiptsList.body.pagination), 'receipts_pagination');

    // Timeline / status history / get / list / search / pagination
    const timeline = await api(
      baseUrl,
      'GET',
      `${API_PREFIX}/payments/${paymentId}/timeline`,
      { token }
    );
    assert(failures, timeline.status === 200, `timeline:${timeline.status}`);
    assert(
      failures,
      Array.isArray(timeline.body.data) && timeline.body.data.length >= 1,
      'timeline_rows'
    );

    const history = await api(
      baseUrl,
      'GET',
      `${API_PREFIX}/payments/${paymentId}/status-history`,
      { token }
    );
    assert(failures, history.status === 200, `history:${history.status}`);
    assert(
      failures,
      Array.isArray(history.body.data) && history.body.data.length >= 1,
      'history_rows'
    );

    const got = await api(baseUrl, 'GET', `${API_PREFIX}/payments/${paymentId}`, { token });
    assert(failures, got.status === 200, `get:${got.status}`);
    assert(failures, got.body.data?.id === paymentId, 'get_id');

    const listed = await api(
      baseUrl,
      'GET',
      `${API_PREFIX}/payments?page=1&limit=10&sort=createdAt&order=DESC&paymentStatus=POSTED&bookingId=${booking.id}&search=PAY`,
      { token }
    );
    assert(failures, listed.status === 200, `list:${listed.status}`);
    assert(failures, Array.isArray(listed.body.data), 'list_data_array');
    assert(failures, listed.body.pagination?.page === 1, 'pagination_page');
    assert(failures, listed.body.pagination?.limit === 10, 'pagination_limit');

    // Void receipt
    const voidReceipt = await api(baseUrl, 'POST', `${API_PREFIX}/receipts/${receiptId}/void`, {
      token,
      body: { reason: 'm6 void receipt' },
    });
    assert(failures, voidReceipt.status === 200, `receipt_void:${voidReceipt.status}`);
    assert(failures, voidReceipt.body.data?.receiptStatus === 'VOIDED', 'receipt_void_status');

    // Reverse posted payment
    const reversed = await api(baseUrl, 'POST', `${API_PREFIX}/payments/${paymentId}/reverse`, {
      token,
      body: { reason: 'm6 reverse' },
    });
    assert(failures, reversed.status === 200, `reverse:${reversed.status}`);
    assert(
      failures,
      reversed.body.data?.payment?.paymentStatus === 'REVERSED',
      'reverse_status'
    );

    // Reject path
    const toReject = await api(baseUrl, 'POST', `${API_PREFIX}/payments`, {
      token,
      body: {
        bookingId: booking.id,
        amount: 12000,
        paymentMethod: 'UPI',
        referenceNumber: 'UPI-M6-REJECT',
      },
    });
    const rejectId = toReject.body.data?.id;
    await api(baseUrl, 'POST', `${API_PREFIX}/payments/${rejectId}/submit-verification`, {
      token,
      body: {},
    });
    const rejected = await api(baseUrl, 'POST', `${API_PREFIX}/payments/${rejectId}/reject`, {
      token,
      body: { reason: 'm6 reject' },
    });
    assert(failures, rejected.status === 200, `reject:${rejected.status}`);
    assert(failures, rejected.body.data?.paymentStatus === 'REJECTED', 'reject_status');

    // Void path
    const toVoid = await api(baseUrl, 'POST', `${API_PREFIX}/payments`, {
      token,
      body: {
        bookingId: booking.id,
        amount: 8000,
        paymentMethod: 'CASH',
      },
    });
    const voidId = toVoid.body.data?.id;
    const voided = await api(baseUrl, 'POST', `${API_PREFIX}/payments/${voidId}/void`, {
      token,
      body: { reason: 'm6 void' },
    });
    assert(failures, voided.status === 200, `void:${voided.status}`);
    assert(failures, voided.body.data?.paymentStatus === 'VOID', 'void_status');

    // Legacy route still mounted
    const legacy = await api(baseUrl, 'GET', LEGACY_PAYMENTS, { token });
    assert(
      failures,
      legacy.status !== 404,
      `legacy_payments_mounted:${legacy.status}`
    );
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await cleanup();
  }

  if (failures.length) {
    console.error('PAYMENT_M6_VERIFY_FAILED');
    for (const failure of failures) console.error(` - ${failure}`);
    process.exitCode = 1;
    return;
  }

  console.log('PAYMENT_M6_VERIFY_OK');
}

main()
  .catch((error) => {
    console.error('PAYMENT_M6_VERIFY_FAILED');
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await sequelize.close().catch(() => undefined);
  });
