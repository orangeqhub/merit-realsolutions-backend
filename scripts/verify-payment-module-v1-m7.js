'use strict';

/**
 * Payment Module Milestone 7 — Production hardening & sign-off.
 *
 * Runs M1–M6 regressions and structural production checks.
 * Prints exactly:
 *   PAYMENT_M7_VERIFY_OK
 *   PAYMENT_MODULE_COMPLETE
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
const plotPaymentService = require('../services/plotSalesEngine/paymentService');
const installmentPaymentService = require('../services/installmentPaymentService');
const financeModuleService = require('../services/financeModuleService');
const paymentEngine = require('../services/payment/paymentEngine');
const receiptInstallmentEngine = require('../services/payment/receiptInstallmentEngine');
const paymentRuntime = require('../services/payment/paymentRuntime');

const ROOT = path.join(__dirname, '..');
const DOCS_PATH = path.resolve(__dirname, '../../docs/modules/payment-module.md');
const ARCH_PATH = path.resolve(__dirname, '../../docs/modules/payment-module-architecture.md');
const API_PREFIX = '/api/v1/admin/payments-module';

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
  assert(failures, fs.existsSync(DOCS_PATH), 'docs_payment_module');
  assert(failures, fs.existsSync(ARCH_PATH), 'docs_payment_architecture');
  if (fs.existsSync(DOCS_PATH)) {
    const docs = fs.readFileSync(DOCS_PATH, 'utf8');
    assert(failures, /PAYMENT_MODULE_COMPLETE/.test(docs), 'docs_freeze_marker');
    assert(failures, /Payment Engine/.test(docs) && /Receipt & Installment Engine/.test(docs), 'docs_engines');
    assert(failures, /payments-module/.test(docs), 'docs_api_base');
    assert(failures, /Booking Apply/.test(docs), 'docs_booking_integration');
    assert(failures, /requestId|X-Request-Id/.test(docs), 'docs_observability');
  }
  if (fs.existsSync(ARCH_PATH)) {
    const arch = fs.readFileSync(ARCH_PATH, 'utf8');
    assert(failures, /PAYMENT_MODULE_COMPLETE/.test(arch), 'arch_freeze_marker');
  }

  // --- Engines remain canonical; facades delegate ---
  assert(failures, plotPaymentService.engine === paymentEngine, 'plot_facade_engine');
  assert(failures, plotPaymentService.receiptEngine === receiptInstallmentEngine, 'plot_facade_receipt');
  assert(failures, plotPaymentService.runtime === paymentRuntime, 'plot_facade_runtime');
  assert(failures, installmentPaymentService.engine === paymentEngine, 'inst_facade_engine');
  assert(failures, financeModuleService.paymentEngine === paymentEngine, 'finance_facade_engine');

  const plotFacade = read('services/plotSalesEngine/paymentService.js');
  const instFacade = read('services/installmentPaymentService.js');
  const financeFacade = read('services/financeModuleService.js');
  assert(failures, /paymentRuntime|paymentEngine/.test(plotFacade), 'plot_facade_requires_engine');
  assert(failures, !/paymentRepository\.create/.test(plotFacade), 'plot_facade_no_repo_create');
  assert(failures, /paymentEngine|paymentRuntime/.test(instFacade), 'inst_facade_requires_engine');
  assert(failures, /receiptInstallmentEngine|createSchedule/.test(financeFacade), 'finance_schedule_engine');
  assert(failures, /reversePayment|voidPayment/.test(financeFacade), 'finance_soft_delete_engine');

  // --- Controllers remain thin ---
  const controller = read('controllers/paymentModuleController.js');
  assert(failures, /paymentApiService/.test(controller), 'controller_api_service');
  assert(failures, /paymentApiValidation/.test(controller), 'controller_validation');
  assert(failures, /action:/.test(controller) || /'createPayment'/.test(controller), 'controller_structured_action');
  assert(failures, !/require\('\.\.\/models/.test(controller), 'controller_no_models');
  assert(failures, !/sequelize\./.test(controller), 'controller_no_sequelize');
  assert(failures, !/Payment\.create\b/.test(controller), 'controller_no_payment_create');
  assert(failures, !/gatewayPayload/.test(controller), 'controller_no_gateway_log');

  // --- No direct Plot updates in payment engines/facades ---
  const engineFiles = [
    'services/payment/paymentEngine.js',
    'services/payment/receiptInstallmentEngine.js',
    'services/payment/paymentRuntime.js',
    'services/plotSalesEngine/paymentService.js',
  ];
  for (const file of engineFiles) {
    const src = read(file);
    const base = path.basename(file);
    assert(failures, !/\bPlotInventoryPlot\.update\b/.test(src), `no_direct_plot_model:${base}`);
    assert(failures, !/\bplot\.update\s*\(/.test(src), `no_direct_plot_instance:${base}`);
  }
  assert(
    failures,
    /applyPaymentPosted/.test(read('services/payment/paymentEngine.js')),
    'payment_engine_booking_apply'
  );

  // --- Observability middleware present ---
  assert(failures, fs.existsSync(path.join(ROOT, 'middleware/requestId.js')), 'request_id_middleware');
  assert(failures, /requestIdMiddleware/.test(read('app.js')), 'request_id_wired');
  assert(failures, /X-Request-Id/.test(read('app.js')), 'cors_request_id');
  assert(failures, /requestId/.test(read('middleware/errorHandler.js')), 'error_handler_request_id');
  assert(failures, /code/.test(read('middleware/errorHandler.js')), 'error_handler_code');

  // --- Mass-assignment / immutability protection ---
  const apiService = read('services/payment/paymentApiService.js');
  assert(failures, /PAYMENT_UPDATE_ALLOWLIST/.test(apiService), 'update_allowlist');
  assert(failures, /sanitizeMetadataMerge/.test(apiService), 'metadata_sanitize');
  assert(failures, /PAYMENT_UPDATE_FORBIDDEN/.test(apiService), 'posted_update_blocked');
  assert(failures, /attributes:\s*\{\s*exclude:/.test(apiService), 'list_attr_exclude');
  assert(failures, /Math\.min\(100/.test(apiService), 'pagination_cap');

  const receiptPolicies = read('services/payment/receiptPolicies.js');
  assert(failures, /IMMUTABLE_RECEIPT_FIELDS|assertReceiptImmutableUpdate/.test(receiptPolicies), 'receipt_immutability');

  // --- Legacy routes intact ---
  assert(failures, fs.existsSync(path.join(ROOT, 'routes/v1/admin/payments.js')), 'legacy_payments_route');
  assert(failures, /use\('\/payments'/.test(read('routes/v1/admin/index.js')), 'legacy_payments_registered');
  assert(failures, /use\('\/payments-module'/.test(read('routes/v1/admin/index.js')), 'module_route_registered');

  // --- API consistency smoke (auth + correlation + pagination + errors) ---
  await sequelize.authenticate();
  const admin = await User.findOne({ where: { role: ROLES.ADMIN, status: 'ACTIVE' } });
  assert(failures, Boolean(admin), 'admin_user');
  const { server, baseUrl } = await startServer();
  try {
    const noAuth = await api(baseUrl, 'GET', `${API_PREFIX}/payments`);
    assert(failures, noAuth.status === 401, `api_auth:${noAuth.status}`);
    assert(failures, Boolean(noAuth.requestIdHeader), 'api_request_id_header');

    if (admin) {
      const token = authService.signToken(admin);
      const customId = 'm7-payment-corr-001';
      const listed = await api(baseUrl, 'GET', `${API_PREFIX}/payments?page=1&limit=5`, {
        token,
        requestId: customId,
      });
      assert(failures, listed.status === 200, `api_list:${listed.status}`);
      assert(failures, listed.requestIdHeader === customId, `api_corr_echo:${listed.requestIdHeader}`);
      assert(failures, listed.body.success === true, 'api_list_success');
      assert(failures, Array.isArray(listed.body.data), 'api_list_data');
      assert(failures, Boolean(listed.body.pagination), 'api_list_pagination');
      assert(failures, listed.body.pagination.limit === 5, 'api_pagination_limit');
      assert(
        failures,
        !listed.body.data.some((row) => Object.prototype.hasOwnProperty.call(row, 'gatewayPayload')),
        'api_list_no_gateway_payload'
      );

      const badUpdate = await api(baseUrl, 'PUT', `${API_PREFIX}/payments/999999999`, {
        token,
        body: { remarks: 'x', amount: 1 },
        requestId: 'm7-payment-err-001',
      });
      assert(failures, badUpdate.status === 400 || badUpdate.status === 404, `api_err_status:${badUpdate.status}`);
      assert(failures, badUpdate.body.success === false, 'api_err_success_false');
      assert(failures, Boolean(badUpdate.body.code), 'api_err_code');
      assert(
        failures,
        badUpdate.body.requestId === 'm7-payment-err-001' || Boolean(badUpdate.requestIdHeader),
        'api_err_request_id'
      );

      const legacy = await api(baseUrl, 'GET', '/api/v1/admin/payments');
      assert(failures, legacy.status === 401 || legacy.status === 200, `legacy_compat:${legacy.status}`);
    }
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
  await sequelize.close().catch(() => undefined);

  // --- Milestone regressions M1–M6 ---
  const milestones = [
    ['verify-payment-module-v1-m1.js', 'PAYMENT_M1_VERIFY_OK'],
    ['verify-payment-module-v1-m2.js', 'PAYMENT_M2_VERIFY_OK'],
    ['verify-payment-module-v1-m3.js', 'PAYMENT_M3_VERIFY_OK'],
    ['verify-payment-module-v1-m4.js', 'PAYMENT_M4_VERIFY_OK'],
    ['verify-payment-module-v1-m5.js', 'PAYMENT_M5_VERIFY_OK'],
    ['verify-payment-module-v1-m6.js', 'PAYMENT_M6_VERIFY_OK'],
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
    console.error('PAYMENT_M7_VERIFY_FAILED', failures);
    process.exitCode = 1;
    return;
  }

  console.log('PAYMENT_M7_VERIFY_OK');
  console.log('PAYMENT_MODULE_COMPLETE');
}

main().catch((error) => {
  console.error('PAYMENT_M7_VERIFY_ERROR', error);
  process.exitCode = 1;
});
