'use strict';

/**
 * Booking Module Milestone 7 — Production hardening & sign-off.
 *
 * Runs M1–M6 regressions and structural production checks.
 * Prints exactly:
 *   BOOKING_M7_VERIFY_OK
 *   BOOKING_MODULE_COMPLETE
 */
require('dotenv').config();

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const http = require('http');
const app = require('../app');
const serverState = require('../state');
const { sequelize, User } = require('../models');
const authService = require('../services/authService');
const { ROLES } = require('../constants/hierarchy');
const reservationService = require('../services/plotSalesEngine/reservationService');
const bookingService = require('../services/plotSalesEngine/bookingService');
const reservationEngine = require('../services/booking/reservationEngine');
const bookingEngine = require('../services/booking/bookingEngine');

const ROOT = path.join(__dirname, '..');
const DOCS_PATH = path.resolve(__dirname, '../../docs/modules/booking-module.md');
const ARCH_PATH = path.resolve(__dirname, '../../docs/modules/booking-module-architecture.md');
const API_PREFIX = '/api/v1/admin/bookings-module';

function assert(failures, condition, label) {
  if (!condition) failures.push(label);
}

function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

function runMilestone(scriptName) {
  const script = path.join(__dirname, scriptName);
  const result = spawnSync(process.execPath, [script], {
    cwd: ROOT,
    encoding: 'utf8',
    env: process.env,
  });
  return {
    code: result.status,
    stdout: result.stdout || '',
    stderr: result.stderr || '',
  };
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

async function api(baseUrl, method, pathName, { token, body, requestId } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (requestId) headers['X-Request-Id'] = requestId;
  const response = await fetch(`${baseUrl}${pathName}`, {
    method,
    headers,
    body: body == null ? undefined : JSON.stringify(body),
  });
  const json = await response.json().catch(() => ({}));
  return {
    status: response.status,
    body: json,
    requestIdHeader: response.headers.get('x-request-id'),
  };
}

async function main() {
  const failures = [];

  // --- Documentation ---
  assert(failures, fs.existsSync(DOCS_PATH), 'docs_booking_module');
  assert(failures, fs.existsSync(ARCH_PATH), 'docs_booking_architecture');
  if (fs.existsSync(DOCS_PATH)) {
    const docs = fs.readFileSync(DOCS_PATH, 'utf8');
    assert(failures, /BOOKING_MODULE_COMPLETE/.test(docs), 'docs_freeze_marker');
    assert(failures, /Reservation Engine/.test(docs) && /Booking Engine/.test(docs), 'docs_engines');
    assert(failures, /bookings-module/.test(docs), 'docs_api_base');
    assert(failures, /Plot Lifecycle/.test(docs), 'docs_plot_integration');
  }

  // --- Engines remain canonical; facades delegate ---
  assert(failures, reservationService.engine === reservationEngine, 'reservation_facade_engine');
  assert(failures, bookingService.engine === bookingEngine, 'booking_facade_engine');

  const reservationFacade = read('services/plotSalesEngine/reservationService.js');
  const bookingFacade = read('services/plotSalesEngine/bookingService.js');
  assert(failures, /reservationEngine/.test(reservationFacade), 'reservation_facade_requires_engine');
  assert(failures, /bookingEngine/.test(bookingFacade), 'booking_facade_requires_engine');
  assert(failures, !/PlotReservation\.create\s*\(/.test(reservationFacade), 'facade_no_reservation_create');
  assert(failures, !/bookingRepository\.create\s*\(/.test(bookingFacade), 'facade_no_booking_create');

  // --- Controllers remain thin ---
  const controller = read('controllers/bookingModuleController.js');
  assert(failures, /reservationEngine/.test(controller), 'controller_reservation_engine');
  assert(failures, /bookingEngine/.test(controller), 'controller_booking_engine');
  assert(failures, /bookingApiValidation/.test(controller), 'controller_validation');
  assert(failures, !/PlotInventoryPlot/.test(controller), 'controller_no_plot_model');
  assert(failures, !/\.updatePlotStatus\b/.test(controller), 'controller_no_plot_status');
  assert(failures, !/Booking\.create\b/.test(controller), 'controller_no_booking_create');
  assert(failures, !/remainingBalance\s*=/.test(controller), 'controller_no_payment_calc');

  // --- No direct Plot updates in booking engines/facades ---
  const engineFiles = [
    'services/booking/reservationEngine.js',
    'services/booking/bookingEngine.js',
    'services/plotSalesEngine/reservationService.js',
    'services/plotSalesEngine/bookingService.js',
  ];
  for (const file of engineFiles) {
    const src = read(file);
    const base = path.basename(file);
    assert(failures, !/\bPlotInventoryPlot\.update\b/.test(src), `no_direct_plot_model:${base}`);
    assert(failures, !/\bplot\.update\s*\(/.test(src), `no_direct_plot_instance:${base}`);
  }
  assert(
    failures,
    /plotLifecycleService/.test(read('services/booking/reservationEngine.js')),
    'reservation_engine_uses_plot_facade'
  );
  assert(
    failures,
    /plotLifecycleService/.test(read('services/booking/bookingEngine.js')),
    'booking_engine_uses_plot_facade'
  );

  // --- Observability middleware present ---
  assert(failures, fs.existsSync(path.join(ROOT, 'middleware/requestId.js')), 'request_id_middleware');
  assert(failures, /requestIdMiddleware/.test(read('app.js')), 'request_id_wired');
  assert(failures, /X-Request-Id/.test(read('app.js')), 'cors_request_id');

  // --- Mass-assignment protection ---
  const apiService = read('services/booking/bookingApiService.js');
  assert(failures, /BOOKING_FIELD_ALLOWLIST/.test(apiService), 'update_allowlist');
  assert(failures, /sanitizeMetadataMerge/.test(apiService), 'metadata_sanitize');

  // --- Legacy routes intact ---
  assert(failures, fs.existsSync(path.join(ROOT, 'routes/v1/admin/bookings.js')), 'legacy_bookings_route');
  assert(failures, /use\('\/bookings'/.test(read('routes/v1/admin/index.js')), 'legacy_bookings_registered');
  assert(failures, /use\('\/bookings-module'/.test(read('routes/v1/admin/index.js')), 'module_route_registered');

  // --- API consistency smoke (auth + correlation) ---
  await sequelize.authenticate();
  const admin = await User.findOne({ where: { role: ROLES.ADMIN, status: 'ACTIVE' } });
  assert(failures, Boolean(admin), 'admin_user');
  const { server, baseUrl } = await startServer();
  try {
    const noAuth = await api(baseUrl, 'GET', `${API_PREFIX}/`);
    assert(failures, noAuth.status === 401, `api_auth:${noAuth.status}`);
    assert(failures, Boolean(noAuth.requestIdHeader), 'api_request_id_header');

    if (admin) {
      const token = authService.signToken(admin);
      const customId = 'm7-booking-corr-001';
      const listed = await api(baseUrl, 'GET', `${API_PREFIX}/?page=1&limit=5`, {
        token,
        requestId: customId,
      });
      assert(failures, listed.status === 200, `api_list:${listed.status}`);
      assert(failures, listed.requestIdHeader === customId, `api_corr_echo:${listed.requestIdHeader}`);
      assert(failures, listed.body.success === true, 'api_list_success');
      assert(failures, Array.isArray(listed.body.data), 'api_list_data');
      assert(failures, Boolean(listed.body.pagination), 'api_list_pagination');

      const legacy = await api(baseUrl, 'GET', '/api/v1/admin/bookings');
      assert(failures, legacy.status === 401, `legacy_compat:${legacy.status}`);
    }
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
  await sequelize.close().catch(() => undefined);

  // --- Milestone regressions M1–M6 ---
  const milestones = [
    ['verify-booking-module-v1-m1.js', 'BOOKING_M1_VERIFY_OK'],
    ['verify-booking-module-v1-m2.js', 'BOOKING_M2_VERIFY_OK'],
    ['verify-booking-module-v1-m3.js', 'BOOKING_M3_VERIFY_OK'],
    ['verify-booking-module-v1-m4.js', 'BOOKING_M4_VERIFY_OK'],
    ['verify-booking-module-v1-m5.js', 'BOOKING_M5_VERIFY_OK'],
    ['verify-booking-module-v1-m6.js', 'BOOKING_M6_VERIFY_OK'],
  ];

  for (const [script, marker] of milestones) {
    const result = runMilestone(script);
    const output = `${result.stdout}\n${result.stderr}`;
    assert(failures, result.code === 0, `regression_exit:${script}:${result.code}`);
    assert(failures, output.includes(marker), `regression_marker:${marker}`);
    if (result.code !== 0) {
      // eslint-disable-next-line no-console
      console.error(`REGRESSION_FAIL ${script}`, result.stderr.slice(-2000));
    }
  }

  if (failures.length) {
    console.error('BOOKING_M7_VERIFY_FAILED', failures);
    process.exitCode = 1;
    return;
  }

  console.log('BOOKING_M7_VERIFY_OK');
  console.log('BOOKING_MODULE_COMPLETE');
}

main().catch((error) => {
  console.error('BOOKING_M7_VERIFY_ERROR', error);
  process.exitCode = 1;
});
