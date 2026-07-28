'use strict';

/**
 * Customer Module Milestone 7 — Production hardening & sign-off.
 *
 * Runs M1–M6 regressions and structural production checks.
 * Prints exactly:
 *   CUSTOMER_M7_VERIFY_OK
 *   CUSTOMER_MODULE_COMPLETE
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
const legacyCustomerFacade = require('../services/customer/legacyCustomerFacade');
const customerRuntime = require('../services/customer/customerRuntime');
const customerLifecycleEngine = require('../services/customer/customerLifecycleEngine');
const customerCrmEngine = require('../services/customer/customerCrmEngine');
const customerRelationshipEngine = require('../services/customer/customerRelationshipEngine');
const customerApiService = require('../services/customer/customerApiService');

const ROOT = path.join(__dirname, '..');
const DOCS_PATH = path.resolve(__dirname, '../../docs/modules/customer-module.md');
const ARCH_PATH = path.resolve(__dirname, '../../docs/modules/customer-module-architecture.md');
const API_PREFIX = '/api/v1/admin/customers-module';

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
  assert(failures, fs.existsSync(DOCS_PATH), 'docs_customer_module');
  assert(failures, fs.existsSync(ARCH_PATH), 'docs_customer_architecture');
  if (fs.existsSync(DOCS_PATH)) {
    const docs = fs.readFileSync(DOCS_PATH, 'utf8');
    assert(failures, /CUSTOMER_MODULE_COMPLETE/.test(docs), 'docs_freeze_marker');
    assert(failures, /Lifecycle Engine/.test(docs) && /CRM Engine/.test(docs), 'docs_engines');
    assert(failures, /customers-module/.test(docs), 'docs_api_base');
    assert(failures, /Relationship/.test(docs), 'docs_relationships');
    assert(failures, /requestId|X-Request-Id/.test(docs), 'docs_observability');
    assert(failures, /Backward compatibility/i.test(docs), 'docs_compat');
    assert(failures, /Known limitations/i.test(docs), 'docs_limitations');
  }
  if (fs.existsSync(ARCH_PATH)) {
    const arch = fs.readFileSync(ARCH_PATH, 'utf8');
    assert(failures, /CUSTOMER_MODULE_COMPLETE/.test(arch), 'arch_freeze_marker');
  }

  // --- Engines remain canonical; facade / runtime wired ---
  assert(failures, Boolean(legacyCustomerFacade.customerRuntime), 'legacy_facade_runtime');
  assert(failures, typeof customerRuntime.ensureCustomerForLegacyUser === 'function', 'runtime_ensure_legacy');
  assert(failures, customerRuntime.customerLifecycleEngine === customerLifecycleEngine, 'runtime_lifecycle_engine');
  assert(failures, customerRuntime.customerCrmEngine === customerCrmEngine, 'runtime_crm_engine');
  assert(failures, customerRuntime.customerRelationshipEngine === customerRelationshipEngine, 'runtime_rel_engine');

  // --- Controllers remain thin ---
  const controller = read('controllers/customerModuleController.js');
  assert(failures, /customerApiService/.test(controller), 'controller_api_service');
  assert(failures, /customerApiValidation/.test(controller), 'controller_validation');
  assert(failures, /action:/.test(controller) || /'createCustomer'/.test(controller), 'controller_structured_action');
  assert(failures, /customerRef/.test(controller) && /lifecycleStatus/.test(controller), 'controller_log_fields');
  assert(failures, !/require\('\.\.\/models/.test(controller), 'controller_no_models');
  assert(failures, !/sequelize\./.test(controller), 'controller_no_sequelize');
  assert(failures, !/Customer\.create\b/.test(controller), 'controller_no_customer_create');
  assert(
    failures,
    !/"aadhaar"\s*:|"pan"\s*:|"idNumber"\s*:|Authorization|Bearer /.test(controller),
    'controller_no_pii_log_literals'
  );

  // --- Observability middleware present ---
  assert(failures, fs.existsSync(path.join(ROOT, 'middleware/requestId.js')), 'request_id_middleware');
  assert(failures, /requestIdMiddleware/.test(read('app.js')), 'request_id_wired');
  assert(failures, /requestId/.test(read('middleware/errorHandler.js')), 'error_handler_request_id');
  assert(failures, /code/.test(read('middleware/errorHandler.js')), 'error_handler_code');

  // --- Mass-assignment / immutability / PII / pagination ---
  const apiService = read('services/customer/customerApiService.js');
  assert(failures, /CUSTOMER_UPDATE_ALLOWLIST|pickAllowlistedUpdate/.test(apiService), 'update_allowlist');
  assert(failures, /sanitizeMetadataMerge/.test(apiService), 'metadata_sanitize');
  assert(failures, /maskSensitiveId|idNumberMasked/.test(apiService), 'kyc_masking');
  assert(failures, /attributes:\s*\{\s*exclude:/.test(apiService), 'list_attr_exclude');
  assert(failures, /Math\.min\(100/.test(apiService), 'pagination_cap');

  const validation = read('services/customer/customerApiValidation.js');
  assert(failures, /CUSTOMER_UPDATE_IMMUTABLE_FIELDS/.test(validation), 'immutable_fields');
  assert(failures, /CUSTOMER_UPDATE_ALLOWLIST/.test(validation), 'validation_allowlist');
  assert(failures, /customerRef.*immutable|immutable.*customerRef/i.test(validation)
    || /customerRef[\s\S]*immutable/.test(validation), 'immutable_customer_ref');

  const runtime = read('services/customer/customerRuntime.js');
  assert(failures, /requestId/.test(runtime), 'runtime_request_id');
  assert(failures, /PROFILE_UPDATE_FIELDS/.test(runtime), 'runtime_profile_allowlist');

  // --- Legacy routes intact ---
  assert(failures, /use\('\/customers-module'/.test(read('routes/v1/admin/index.js')), 'module_route_registered');
  assert(failures, /sales-crm|users/.test(read('routes/v1/admin/index.js')), 'legacy_routes_present');

  // --- API consistency smoke (auth + correlation + pagination + immutability + errors) ---
  await sequelize.authenticate();
  const admin = await User.findOne({ where: { role: ROLES.ADMIN, status: 'ACTIVE' } });
  assert(failures, Boolean(admin), 'admin_user');
  const { server, baseUrl } = await startServer();
  try {
    const noAuth = await api(baseUrl, 'GET', `${API_PREFIX}/customers`);
    assert(failures, noAuth.status === 401, `api_auth:${noAuth.status}`);
    assert(failures, Boolean(noAuth.requestIdHeader), 'api_request_id_header');

    if (admin) {
      const token = authService.signToken(admin);
      const customId = 'm7-customer-corr-001';
      const listed = await api(baseUrl, 'GET', `${API_PREFIX}/customers?page=1&limit=5`, {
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
        !listed.body.data.some((row) => Object.prototype.hasOwnProperty.call(row, 'attributes')),
        'api_list_no_attributes'
      );

      const oversized = await api(baseUrl, 'GET', `${API_PREFIX}/customers?page=1&limit=500`, {
        token,
        requestId: 'm7-customer-page-cap',
      });
      assert(failures, oversized.status === 200, `api_page_cap_status:${oversized.status}`);
      assert(failures, oversized.body.pagination.limit <= 100, `api_page_cap:${oversized.body.pagination?.limit}`);

      const created = await api(baseUrl, 'POST', `${API_PREFIX}/customers`, {
        token,
        requestId: 'm7-customer-create',
        body: {
          firstName: 'M7',
          lastName: 'Hardening',
          primaryPhone: '9444499001',
          customerRef: 'CUS-REF-M7-VERIFY-1',
        },
      });
      assert(failures, created.status === 201, `api_create:${created.status}`);
      const customerId = created.body.data?.id;

      if (customerId) {
        const immutable = await api(baseUrl, 'PUT', `${API_PREFIX}/customers/${customerId}`, {
          token,
          requestId: 'm7-customer-immutable',
          body: {
            lastName: 'ShouldFail',
            customerRef: 'HACKED-REF',
            customerNumber: 'CUS-999999',
            uuid: '00000000-0000-0000-0000-000000000000',
            version: 99,
            lifecycleStatus: 'ACTIVE',
          },
        });
        assert(failures, immutable.status === 400, `api_immutable_status:${immutable.status}`);
        assert(failures, immutable.body.success === false, 'api_immutable_success_false');
        assert(failures, immutable.body.requestId === 'm7-customer-immutable'
          || Boolean(immutable.requestIdHeader), 'api_immutable_request_id');

        const safeUpdate = await api(baseUrl, 'PUT', `${API_PREFIX}/customers/${customerId}`, {
          token,
          body: { lastName: 'Hardened' },
        });
        assert(failures, safeUpdate.status === 200, `api_safe_update:${safeUpdate.status}`);
        assert(failures, safeUpdate.body.data?.lastName === 'Hardened', 'api_safe_update_value');
        assert(failures, safeUpdate.body.data?.customerRef === 'CUS-REF-M7-VERIFY-1'
          || String(safeUpdate.body.data?.customerRef || '').includes('M7-VERIFY'), 'api_ref_unchanged');

        // KYC masking on get
        const { CustomerKyc } = require('../models');
        await CustomerKyc.create({
          customerId,
          idType: 'PAN',
          idNumber: 'ABCDE1234F',
          verificationStatus: 'SUBMITTED',
          version: 1,
          metadata: {},
          attributes: {},
        });
        const got = await api(baseUrl, 'GET', `${API_PREFIX}/customers/${customerId}`, { token });
        assert(failures, got.status === 200, `api_get:${got.status}`);
        const kyc = (got.body.data?.kycRecords || [])[0];
        assert(failures, Boolean(kyc), 'api_kyc_present');
        assert(failures, !Object.prototype.hasOwnProperty.call(kyc || {}, 'idNumber'), 'api_kyc_no_raw_id');
        assert(failures, Boolean(kyc?.idNumberMasked), 'api_kyc_masked');
        assert(failures, !String(kyc?.idNumberMasked || '').includes('ABCDE1234F'), 'api_kyc_not_full');

        // Cleanup soft
        await api(baseUrl, 'DELETE', `${API_PREFIX}/customers/${customerId}`, { token });
        await CustomerKyc.destroy({ where: { customerId }, force: true }).catch(() => undefined);
        const { Customer } = require('../models');
        const row = await Customer.findByPk(customerId, { paranoid: false });
        if (row) await row.destroy({ force: true }).catch(() => undefined);
      }

      const badUpdate = await api(baseUrl, 'PUT', `${API_PREFIX}/customers/999999999`, {
        token,
        body: { lastName: 'x' },
        requestId: 'm7-customer-err-001',
      });
      assert(failures, badUpdate.status === 400 || badUpdate.status === 404, `api_err_status:${badUpdate.status}`);
      assert(failures, badUpdate.body.success === false, 'api_err_success_false');
      assert(failures, Boolean(badUpdate.body.code), 'api_err_code');
      assert(
        failures,
        badUpdate.body.requestId === 'm7-customer-err-001' || Boolean(badUpdate.requestIdHeader),
        'api_err_request_id'
      );

      const legacy = await api(baseUrl, 'GET', '/api/v1/admin/users?limit=1', { token });
      assert(failures, legacy.status === 200 || legacy.status === 401 || legacy.status === 403, `legacy_compat:${legacy.status}`);
    }

    // Unit-level PII helpers
    assert(failures, customerApiService.maskSensitiveId('PAN', 'ABCDE1234F').endsWith('234F'), 'mask_helper');
    assert(failures, !customerApiService.maskSensitiveId('AADHAAR', '123456789012').includes('123456789012'), 'mask_aadhaar');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
  await sequelize.close().catch(() => undefined);

  // --- Milestone regressions M1–M6 ---
  const milestones = [
    ['verify-customer-module-v1-m1.js', 'CUSTOMER_M1_VERIFY_OK'],
    ['verify-customer-module-v1-m2.js', 'CUSTOMER_M2_VERIFY_OK'],
    ['verify-customer-module-v1-m3.js', 'CUSTOMER_M3_VERIFY_OK'],
    ['verify-customer-module-v1-m4.js', 'CUSTOMER_M4_VERIFY_OK'],
    ['verify-customer-module-v1-m5.js', 'CUSTOMER_M5_VERIFY_OK'],
    ['verify-customer-module-v1-m6.js', 'CUSTOMER_M6_VERIFY_OK'],
  ];

  for (const [script, marker] of milestones) {
    const result = runMilestone(script);
    const output = `${result.stdout}\n${result.stderr}`;
    assert(failures, result.code === 0, `regression_exit:${script}:${result.code}`);
    assert(failures, output.includes(marker), `regression_marker:${marker}`);
    if (result.code !== 0) {
      // eslint-disable-next-line no-console
      console.error(`REGRESSION_FAIL ${script}`, result.stderr.slice(-2000) || result.stdout.slice(-2000));
    }
  }

  if (failures.length) {
    console.error('CUSTOMER_M7_VERIFY_FAILED', failures);
    process.exitCode = 1;
    return;
  }

  console.log('CUSTOMER_M7_VERIFY_OK');
  console.log('CUSTOMER_MODULE_COMPLETE');
}

main().catch((error) => {
  console.error('CUSTOMER_M7_VERIFY_ERROR', error);
  process.exitCode = 1;
});
