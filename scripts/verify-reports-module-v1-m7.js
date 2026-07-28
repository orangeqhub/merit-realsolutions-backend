'use strict';

/**
 * Reports Module Milestone 7 — Production hardening & sign-off.
 *
 * Runs M1–M6 regressions and structural production checks.
 * Prints exactly:
 *   REPORTS_M7_VERIFY_OK
 *   REPORTS_MODULE_COMPLETE
 */
require('dotenv').config();

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const http = require('http');
const { Op } = require('sequelize');
const app = require('../app');
const serverState = require('../state');
const {
  sequelize,
  User,
  ReportDefinition,
  ReportExecution,
  ReportExport,
} = require('../models');
const authService = require('../services/authService');
const { ROLES } = require('../constants/hierarchy');
const reportsRuntime = require('../services/reports/reportsRuntime');
const reportsApiService = require('../services/reports/reportsApiService');
const aggregationEngine = require('../services/reports/reportAggregationEngine');
const dashboardEngine = require('../services/reports/dashboardAnalyticsEngine');
const legacyFacade = require('../services/reports/legacyReportsFacade');
const { migrateReportsModuleV1 } = require('../bootstrap/schemaPatches');

const ROOT = path.join(__dirname, '..');
const DOCS_PATH = path.resolve(__dirname, '../../docs/modules/reports-module.md');
const ARCH_PATH = path.resolve(__dirname, '../../docs/modules/reports-module-architecture.md');
const API_PREFIX = '/api/v1/admin/reports-module';
const CODE_MARKER = 'M7_VERIFY';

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

async function cleanup() {
  const defs = await ReportDefinition.findAll({
    where: {
      [Op.or]: [
        { reportCode: { [Op.like]: `%${CODE_MARKER}%` } },
        { reportCode: { [Op.like]: 'DASHBOARD_%' } },
        { 'metadata.source': 'reports.reportsApiService' },
      ],
    },
    paranoid: false,
  }).catch(() => []);

  for (const def of defs) {
    const ex = await ReportExecution.findAll({
      where: { reportDefinitionId: def.id },
      paranoid: false,
    });
    for (const row of ex) {
      await ReportExport.destroy({ where: { executionId: row.id }, force: true }).catch(() => undefined);
      await row.destroy({ force: true }).catch(() => undefined);
    }
    await def.destroy({ force: true }).catch(() => undefined);
  }

  const executions = await ReportExecution.findAll({
    where: { requestId: { [Op.like]: 'm7-%' } },
    paranoid: false,
    limit: 200,
  }).catch(() => []);
  for (const exe of executions) {
    await ReportExport.destroy({ where: { executionId: exe.id }, force: true }).catch(() => undefined);
    await exe.destroy({ force: true }).catch(() => undefined);
  }
}

async function main() {
  const failures = [];

  // --- Documentation ---
  assert(failures, fs.existsSync(DOCS_PATH), 'docs_reports_module');
  assert(failures, fs.existsSync(ARCH_PATH), 'docs_reports_architecture');
  if (fs.existsSync(DOCS_PATH)) {
    const docs = fs.readFileSync(DOCS_PATH, 'utf8');
    assert(failures, /REPORTS_MODULE_COMPLETE/.test(docs), 'docs_freeze_marker');
    assert(failures, /Aggregation Engine/i.test(docs) && /Dashboard/i.test(docs), 'docs_engines');
    assert(failures, /reports-module/.test(docs), 'docs_api_base');
    assert(failures, /requestId|X-Request-Id/.test(docs), 'docs_observability');
    assert(failures, /Known limitations/i.test(docs), 'docs_limitations');
    assert(failures, /Security model/i.test(docs), 'docs_security');
    assert(failures, /Migration strategy/i.test(docs), 'docs_migration');
  }
  if (fs.existsSync(ARCH_PATH)) {
    const arch = fs.readFileSync(ARCH_PATH, 'utf8');
    assert(failures, /REPORTS_MODULE_COMPLETE/.test(arch), 'arch_freeze_marker');
  }

  // --- Engines remain canonical ---
  assert(failures, reportsRuntime.reportAggregationEngine === aggregationEngine, 'runtime_agg');
  assert(failures, reportsRuntime.dashboardAnalyticsEngine === dashboardEngine, 'runtime_dash');
  assert(failures, reportsApiService.reportsRuntime === reportsRuntime, 'api_runtime');
  assert(failures, legacyFacade.reportsRuntime === reportsRuntime, 'legacy_facade_runtime');
  assert(failures, typeof reportsRuntime.resolveRequestId === 'function', 'runtime_resolve_request_id');

  // --- Controllers remain thin ---
  const controller = read('controllers/reportsModuleController.js');
  assert(failures, /reportsApiService/.test(controller), 'controller_api_service');
  assert(failures, /reportsApiValidation/.test(controller), 'controller_validation');
  assert(failures, /scope:\s*'reportsModuleApi'/.test(controller), 'controller_structured_scope');
  assert(failures, /executionRef/.test(controller) && /reportRef/.test(controller), 'controller_log_fields');
  assert(failures, /reportCategory/.test(controller) && /dashboardRef/.test(controller), 'controller_log_category');
  assert(failures, /exportFormat/.test(controller) && /requestedBy/.test(controller), 'controller_log_export');
  assert(failures, !/require\('\.\.\/models/.test(controller), 'controller_no_models');
  assert(failures, !/sequelize\./.test(controller), 'controller_no_sequelize');
  assert(failures, !/ReportDefinition\.create\b/.test(controller), 'controller_no_def_create');
  assert(
    failures,
    !/"aadhaar"\s*:|"pan"\s*:|"idNumber"\s*:|Authorization|Bearer /.test(controller),
    'controller_no_pii_log_literals'
  );

  // --- Observability middleware ---
  assert(failures, fs.existsSync(path.join(ROOT, 'middleware/requestId.js')), 'request_id_middleware');
  assert(failures, /requestIdMiddleware/.test(read('app.js')), 'request_id_wired');
  assert(failures, /requestId/.test(read('middleware/errorHandler.js')), 'error_handler_request_id');
  assert(failures, /ReportsApiError|REPORT_DEFINITION_NOT_FOUND/.test(read('middleware/errorHandler.js')), 'error_handler_reports');

  // --- Mass-assignment / immutability / PII / pagination ---
  const apiService = read('services/reports/reportsApiService.js');
  assert(failures, /DEFINITION_UPDATE_ALLOWLIST|pickAllowlistedDefinitionUpdate/.test(apiService), 'update_allowlist');
  assert(failures, /sanitizeMetadataMerge/.test(apiService), 'metadata_sanitize');
  assert(failures, /attributes:\s*\{\s*exclude:/.test(apiService), 'list_attr_exclude');
  assert(failures, /clampPagination|MAX_PAGE_SIZE|Math\.min\(MAX_PAGE_SIZE/.test(apiService), 'pagination_cap');
  assert(failures, /fileGenerated/.test(apiService), 'export_no_file_meta');

  const validation = read('services/reports/reportsApiValidation.js');
  assert(failures, /DEFINITION_UPDATE_IMMUTABLE/.test(validation), 'immutable_fields');
  assert(failures, /DEFINITION_UPDATE_ALLOWLIST/.test(validation), 'validation_allowlist');
  assert(failures, /reportRef.*immutable|immutable.*reportRef/i.test(validation)
    || /reportRef[\s\S]*immutable/.test(validation), 'immutable_report_ref');
  assert(failures, /MAX_PAGE_SIZE\s*=\s*100/.test(validation), 'validation_page_cap');

  const runtime = read('services/reports/reportsRuntime.js');
  assert(failures, /resolveRequestId|requestId/.test(runtime), 'runtime_request_id');
  assert(failures, /runtimeLog|scope:\s*CALLER/.test(runtime), 'runtime_structured_log');
  assert(failures, /fileGenerated:\s*false/.test(runtime), 'runtime_no_file_gen');
  assert(failures, /sanitizeReportFilters/.test(runtime), 'runtime_sanitize_filters');

  // --- Routes intact ---
  assert(failures, /use\('\/reports-module'/.test(read('routes/v1/admin/index.js')), 'module_route_registered');
  assert(failures, /financial-reports|finance|dashboard/.test(read('routes/v1/admin/index.js')), 'legacy_routes_present');

  // --- API smoke ---
  await sequelize.authenticate();
  await migrateReportsModuleV1();
  await cleanup();

  const admin = await User.findOne({ where: { role: ROLES.ADMIN, status: 'ACTIVE' } });
  assert(failures, Boolean(admin), 'admin_user');
  const { server, baseUrl } = await startServer();

  try {
    const noAuth = await api(baseUrl, 'GET', `${API_PREFIX}/definitions`);
    assert(failures, noAuth.status === 401, `api_auth:${noAuth.status}`);
    assert(failures, Boolean(noAuth.requestIdHeader), 'api_request_id_header');

    if (admin) {
      const token = authService.signToken(admin);
      const customId = 'm7-reports-corr-001';

      const listed = await api(baseUrl, 'GET', `${API_PREFIX}/definitions?page=1&limit=5`, {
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

      const oversized = await api(baseUrl, 'GET', `${API_PREFIX}/definitions?page=1&limit=500`, {
        token,
        requestId: 'm7-reports-page-cap',
      });
      assert(failures, oversized.status === 200, `api_page_cap_status:${oversized.status}`);
      assert(
        failures,
        oversized.body.pagination.limit <= 100,
        `api_page_cap:${oversized.body.pagination?.limit}`
      );

      const created = await api(baseUrl, 'POST', `${API_PREFIX}/definitions`, {
        token,
        requestId: 'm7-reports-create',
        body: {
          reportCode: `${CODE_MARKER}_BOOKING`,
          reportName: 'M7 Booking Report',
          category: 'BOOKING',
          reportType: 'TABULAR',
        },
      });
      assert(failures, created.status === 201, `api_create:${created.status}`);
      assert(failures, created.requestIdHeader === 'm7-reports-create', 'api_create_corr');
      const definitionId = created.body.data?.id;
      const originalRef = created.body.data?.reportRef;
      const originalCode = created.body.data?.reportCode;

      if (definitionId) {
        const immutable = await api(baseUrl, 'PUT', `${API_PREFIX}/definitions/${definitionId}`, {
          token,
          requestId: 'm7-reports-immutable',
          body: {
            reportName: 'ShouldFail',
            reportRef: 'HACKED-REF',
            reportCode: 'HACKED_CODE',
            category: 'REVENUE',
            version: 99,
            executionRef: 'HACK-EXE',
            exportRef: 'HACK-EXP',
          },
        });
        assert(failures, immutable.status === 400, `api_immutable_status:${immutable.status}`);
        assert(failures, immutable.body.success === false, 'api_immutable_success_false');
        assert(failures, immutable.body.code === 'VALIDATION_ERROR', `api_immutable_code:${immutable.body.code}`);
        assert(
          failures,
          immutable.body.requestId === 'm7-reports-immutable' || Boolean(immutable.requestIdHeader),
          'api_immutable_request_id'
        );

        const safeUpdate = await api(baseUrl, 'PUT', `${API_PREFIX}/definitions/${definitionId}`, {
          token,
          requestId: 'm7-reports-safe-update',
          body: { reportName: 'M7 Hardened Name' },
        });
        assert(failures, safeUpdate.status === 200, `api_safe_update:${safeUpdate.status}`);
        assert(failures, safeUpdate.body.data?.reportName === 'M7 Hardened Name', 'api_safe_update_value');
        assert(failures, safeUpdate.body.data?.reportRef === originalRef, 'api_ref_unchanged');
        assert(failures, safeUpdate.body.data?.reportCode === originalCode, 'api_code_unchanged');

        const executed = await api(baseUrl, 'POST', `${API_PREFIX}/execute`, {
          token,
          requestId: 'm7-reports-exec-001',
          body: { category: 'BOOKING', filters: {}, exportFormat: 'CSV' },
        });
        assert(failures, executed.status === 200, `api_exec:${executed.status}`);
        assert(failures, executed.body.data?.requestId === 'm7-reports-exec-001'
          || executed.requestIdHeader === 'm7-reports-exec-001', 'api_exec_request_id');
        assert(failures, Boolean(executed.body.data?.executionRef), 'api_exec_ref');
        assert(failures, executed.body.data?.export?.metadata?.fileGenerated === false
          || executed.body.data?.export?.exportStatus === 'QUEUED', 'api_export_meta_only');

        await api(baseUrl, 'DELETE', `${API_PREFIX}/definitions/${definitionId}`, { token });
      }

      const badGet = await api(baseUrl, 'GET', `${API_PREFIX}/definitions/00000000-0000-0000-0000-000000000099`, {
        token,
        requestId: 'm7-reports-err-001',
      });
      assert(failures, badGet.status === 404, `api_err_status:${badGet.status}`);
      assert(failures, badGet.body.success === false, 'api_err_success_false');
      assert(failures, Boolean(badGet.body.code), 'api_err_code');
      assert(
        failures,
        badGet.body.requestId === 'm7-reports-err-001' || Boolean(badGet.requestIdHeader),
        'api_err_request_id'
      );

      // PII metadata sanitize unit check
      const sanitized = reportsApiService.sanitizeMetadataMerge(
        { source: 'test' },
        { allowedRoles: ['ADMIN'], aadhaar: '1234', pan: 'ABCDE', token: 'secret' }
      );
      assert(failures, Array.isArray(sanitized.allowedRoles), 'sanitize_keeps_roles');
      assert(failures, sanitized.aadhaar === undefined, 'sanitize_drops_aadhaar');
      assert(failures, sanitized.pan === undefined, 'sanitize_drops_pan');
      assert(failures, sanitized.token === undefined, 'sanitize_drops_token');

      const legacy = await api(baseUrl, 'GET', '/api/v1/admin/finance/reports', { token });
      assert(
        failures,
        legacy.status === 200 || legacy.status === 401 || legacy.status === 403,
        `legacy_compat:${legacy.status}`
      );
    }
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await cleanup();
  }

  await sequelize.close().catch(() => undefined);

  // --- Milestone regressions M1–M6 ---
  const milestones = [
    ['verify-reports-module-v1-m1.js', 'REPORTS_M1_VERIFY_OK'],
    ['verify-reports-module-v1-m2.js', 'REPORTS_M2_VERIFY_OK'],
    ['verify-reports-module-v1-m3.js', 'REPORTS_M3_VERIFY_OK'],
    ['verify-reports-module-v1-m4.js', 'REPORTS_M4_VERIFY_OK'],
    ['verify-reports-module-v1-m5.js', 'REPORTS_M5_VERIFY_OK'],
    ['verify-reports-module-v1-m6.js', 'REPORTS_M6_VERIFY_OK'],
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
    console.error('REPORTS_M7_VERIFY_FAILED', failures);
    process.exitCode = 1;
    return;
  }

  console.log('REPORTS_M7_VERIFY_OK');
  console.log('REPORTS_MODULE_COMPLETE');
}

main().catch((error) => {
  console.error('REPORTS_M7_VERIFY_ERROR', error);
  process.exitCode = 1;
});
