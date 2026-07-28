'use strict';

/**
 * Reports Module Milestone 6 — REST API Layer verification.
 * Prints REPORTS_M6_VERIFY_OK on success.
 */
require('dotenv').config();

const fs = require('fs');
const http = require('http');
const path = require('path');
const { Op } = require('sequelize');
const app = require('../app');
const serverState = require('../state');
const {
  sequelize,
  User,
  ReportDefinition,
  ReportExecution,
  ReportExport,
  DashboardSummary,
  Booking,
  Payment,
  Customer,
} = require('../models');
const { migrateReportsModuleV1 } = require('../bootstrap/schemaPatches');
const authService = require('../services/authService');
const { ROLES } = require('../constants/hierarchy');

const API_PREFIX = '/api/v1/admin/reports-module';
const CODE_MARKER = 'M6_VERIFY';
const ROOT = path.join(__dirname, '..');

function assert(failures, condition, label) {
  if (!condition) failures.push(label);
}

function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

async function cleanup() {
  const defs = await ReportDefinition.findAll({
    where: {
      [Op.or]: [
        { reportCode: { [Op.like]: `%${CODE_MARKER}%` } },
        { reportCode: { [Op.like]: 'DASHBOARD_%' } },
        { reportCode: { [Op.in]: ['BOOKING', 'DASHBOARD_KPI_PACK', 'DASHBOARD_ADMIN_HOME'] } },
        { reportRef: { [Op.like]: `RPT-REF-${CODE_MARKER}%` } },
        { reportRef: { [Op.in]: ['RPT-REF-000006'] } },
        { 'metadata.source': 'reports.reportsApiService' },
      ],
    },
    paranoid: false,
  }).catch(() => []);

  const executions = await ReportExecution.findAll({
    where: {
      [Op.or]: [
        { requestId: { [Op.like]: 'm6-%' } },
        { executionRef: { [Op.like]: 'RPT-EXE-%' } },
      ],
    },
    paranoid: false,
    limit: 500,
  }).catch(() => []);

  for (const exe of executions) {
    await ReportExport.destroy({ where: { executionId: exe.id }, force: true }).catch(() => undefined);
    await exe.destroy({ force: true }).catch(() => undefined);
  }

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

  await DashboardSummary.destroy({
    where: {
      [Op.or]: [
        { dashboardRef: { [Op.iLike]: '%ADMIN_HOME%' } },
        { dashboardRef: { [Op.iLike]: '%M6_%' } },
        { dashboardRef: { [Op.iLike]: '%WIDGET%' } },
        { dashboardRef: { [Op.in]: ['RPT-DASH-000006'] } },
        { 'metadata.source': 'reports.reportsRuntime' },
      ],
    },
    force: true,
  }).catch(() => undefined);
}

async function getTokenForRole(role) {
  const user = await User.findOne({ where: { role, status: 'ACTIVE' } });
  if (!user) return null;
  return { token: authService.signToken(user), user };
}

async function getAdminToken() {
  return getTokenForRole(ROLES.ADMIN);
}

async function getSalesToken() {
  return (
    (await getTokenForRole(ROLES.AREA_BUSINESS_EXECUTIVE))
    || (await getTokenForRole(ROLES.AREA_BUSINESS_COORDINATOR))
  );
}

async function getCustomerToken() {
  return getTokenForRole(ROLES.CUSTOMER);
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

async function api(baseUrl, method, pathName, { token, body, headers = {} } = {}) {
  const hdrs = { 'Content-Type': 'application/json', ...headers };
  if (token) hdrs.Authorization = `Bearer ${token}`;
  const response = await fetch(`${baseUrl}${pathName}`, {
    method,
    headers: hdrs,
    body: body == null ? undefined : JSON.stringify(body),
  });
  const json = await response.json().catch(() => ({}));
  return { status: response.status, body: json };
}

function scanController(failures) {
  const src = read('controllers/reportsModuleController.js');
  assert(failures, !/ReportDefinition\.create\b/.test(src), 'controller_no_def_create');
  assert(failures, !/sequelize\./.test(src), 'controller_no_sequelize');
  assert(failures, !/require\('\.\.\/models/.test(src), 'controller_no_models');
  assert(failures, /reportsApiService/.test(src), 'controller_uses_api_service');
  assert(failures, /reportsApiValidation/.test(src), 'controller_uses_validation');
}

async function main() {
  const failures = [];
  await sequelize.authenticate();
  await migrateReportsModuleV1();
  await cleanup();

  assert(failures, fs.existsSync(path.join(ROOT, 'controllers/reportsModuleController.js')), 'file_controller');
  assert(failures, fs.existsSync(path.join(ROOT, 'routes/v1/admin/reportsModule.js')), 'file_routes');
  assert(failures, fs.existsSync(path.join(ROOT, 'services/reports/reportsApiService.js')), 'file_api_service');
  assert(failures, fs.existsSync(path.join(ROOT, 'services/reports/reportsApiValidation.js')), 'file_validation');

  scanController(failures);

  const adminIndex = read('routes/v1/admin/index.js');
  assert(failures, /reports-module/.test(adminIndex), 'admin_index_mount');
  assert(failures, /financial-reports|finance|dashboard/.test(adminIndex), 'legacy_routes_present');

  const errorHandler = read('middleware/errorHandler.js');
  assert(failures, /REPORT_DEFINITION_NOT_FOUND|ReportsApiError/.test(errorHandler), 'error_handler_wired');

  const apiService = read('services/reports/reportsApiService.js');
  assert(failures, /reportsRuntime/.test(apiService), 'api_uses_runtime');
  assert(failures, /assertReportAccess|REPORT_CATEGORY_RESTRICTED/.test(apiService), 'api_role_gates');
  assert(failures, !/reportAggregationEngine\.runReport/.test(apiService), 'api_no_direct_aggregation');

  const adminAuth = await getAdminToken();
  assert(failures, Boolean(adminAuth?.token), 'admin_token');
  if (!adminAuth?.token) {
    console.error('REPORTS_M6_VERIFY_FAILED', failures);
    process.exitCode = 1;
    await sequelize.close();
    return;
  }

  const { server, baseUrl } = await startServer();
  const token = adminAuth.token;

  try {
    // Auth
    const noAuth = await api(baseUrl, 'GET', `${API_PREFIX}/definitions`);
    assert(failures, noAuth.status === 401, `auth_required:${noAuth.status}`);

    const customerAuth = await getCustomerToken();
    if (customerAuth?.token) {
      const forbidden = await api(baseUrl, 'GET', `${API_PREFIX}/definitions`, {
        token: customerAuth.token,
      });
      assert(failures, forbidden.status === 403, `authz_customer_forbidden:${forbidden.status}`);
    }

    // Validation
    const badCreate = await api(baseUrl, 'POST', `${API_PREFIX}/definitions`, {
      token,
      body: { reportName: 'Missing code' },
    });
    assert(failures, badCreate.status === 400, `validation_status:${badCreate.status}`);
    assert(failures, badCreate.body.success === false, 'validation_success_false');
    assert(failures, badCreate.body.code === 'VALIDATION_ERROR', `validation_code:${badCreate.body.code}`);

    // Definition CRUD
    const created = await api(baseUrl, 'POST', `${API_PREFIX}/definitions`, {
      token,
      body: {
        reportCode: `${CODE_MARKER}_BOOKING`,
        reportName: 'M6 Booking Report',
        category: 'BOOKING',
        reportType: 'TABULAR',
        description: 'Verify definition',
      },
      headers: { 'x-request-id': 'm6-def-create-001' },
    });
    assert(failures, created.status === 201, `create_status:${created.status}:${created.body.code || ''}:${created.body.message || ''}`);
    assert(failures, created.body.success === true, 'create_success');
    assert(failures, Boolean(created.body.data?.id), 'create_id');
    assert(failures, created.body.data?.reportCode === `${CODE_MARKER}_BOOKING`, 'create_code');
    if (!created.body.data?.id) {
      throw new Error(`create_definition_failed:${created.status}:${JSON.stringify(created.body)}`);
    }
    const definitionId = created.body.data.id;
    const reportRef = created.body.data.reportRef;

    const got = await api(baseUrl, 'GET', `${API_PREFIX}/definitions/${definitionId}`, { token });
    assert(failures, got.status === 200 && got.body.data?.id === definitionId, 'get_definition');

    const updated = await api(baseUrl, 'PUT', `${API_PREFIX}/definitions/${definitionId}`, {
      token,
      body: { reportName: 'M6 Booking Report Updated' },
    });
    assert(
      failures,
      updated.status === 200 && updated.body.data?.reportName === 'M6 Booking Report Updated',
      'update_definition'
    );

    // Search & pagination
    const listed = await api(
      baseUrl,
      'GET',
      `${API_PREFIX}/definitions?reportCode=${CODE_MARKER}&category=BOOKING&page=1&limit=10&sort=createdAt&order=DESC`,
      { token }
    );
    assert(failures, listed.status === 200, `list_status:${listed.status}`);
    assert(failures, Array.isArray(listed.body.data), 'list_data_array');
    assert(failures, Boolean(listed.body.pagination), 'list_pagination');
    assert(failures, listed.body.pagination.page === 1, 'list_page');
    assert(
      failures,
      listed.body.data.some((d) => d.id === definitionId),
      'list_contains_created'
    );

    // Restricted definition (Admin-only allowedRoles)
    const restricted = await api(baseUrl, 'POST', `${API_PREFIX}/definitions`, {
      token,
      body: {
        reportCode: `${CODE_MARKER}_ADMIN_ONLY`,
        reportName: 'Admin Only Revenue',
        category: 'REVENUE',
        allowedRoles: ['ADMIN', 'FINANCE'],
      },
    });
    assert(
      failures,
      restricted.status === 201,
      `restricted_create:${restricted.status}:${restricted.body.code || ''}:${restricted.body.message || ''}`
    );
    const restrictedRef = restricted.body.data?.reportRef;

    // Execute report
    const executed = await api(baseUrl, 'POST', `${API_PREFIX}/execute`, {
      token,
      body: {
        category: 'BOOKING',
        filters: {},
        grain: 'MONTHLY',
        exportFormat: 'CSV',
      },
      headers: { 'x-request-id': 'm6-exec-001' },
    });
    assert(failures, executed.status === 200, `execute_status:${executed.status}`);
    assert(failures, executed.body.success === true, 'execute_success');
    assert(failures, Boolean(executed.body.data?.executionRef), 'execute_ref');
    assert(failures, executed.body.data?.execution?.executionStatus === 'SUCCEEDED', 'execute_audit');
    assert(failures, executed.body.data?.export?.exportStatus === 'QUEUED', 'execute_export_meta');
    const executionRef = executed.body.data.executionRef;

    const execByRef = await api(baseUrl, 'POST', `${API_PREFIX}/execute/${encodeURIComponent(reportRef)}`, {
      token,
      body: { filters: {} },
      headers: { 'x-request-id': 'm6-exec-by-ref-001' },
    });
    assert(failures, execByRef.status === 200, `execute_by_ref:${execByRef.status}`);

    // KPIs
    const kpis = await api(baseUrl, 'POST', `${API_PREFIX}/kpis`, {
      token,
      body: { kpiKeys: ['TOTAL_BOOKINGS', 'TODAYS_COLLECTIONS'] },
      headers: { 'x-request-id': 'm6-kpi-001' },
    });
    assert(failures, kpis.status === 200, `kpi_status:${kpis.status}`);
    assert(failures, Array.isArray(kpis.body.data?.kpis), 'kpi_array');

    // Default dashboard
    const dashDefault = await api(baseUrl, 'POST', `${API_PREFIX}/dashboards/default`, {
      token,
      body: {},
      headers: { 'x-request-id': 'm6-dash-default-001' },
    });
    assert(failures, dashDefault.status === 200, `dash_default:${dashDefault.status}`);
    assert(failures, Boolean(dashDefault.body.data?.executionRef), 'dash_default_exec');

    // Widget subset
    const dashWidgets = await api(baseUrl, 'POST', `${API_PREFIX}/dashboards/M6_WIDGET_SUBSET/widgets`, {
      token,
      body: {
        widgets: [
          { id: 'k1', widgetType: 'KPI_CARD', kpiKey: 'TOTAL_VENTURES', title: 'Ventures' },
        ],
      },
      headers: { 'x-request-id': 'm6-dash-widgets-001' },
    });
    assert(
      failures,
      dashWidgets.status === 200,
      `dash_widgets:${dashWidgets.status}:${dashWidgets.body.code || ''}:${dashWidgets.body.message || ''}`
    );

    // Dashboard list / get (after execute seeded metadata)
    const dashList = await api(
      baseUrl,
      'GET',
      `${API_PREFIX}/dashboards?page=1&limit=10`,
      { token }
    );
    assert(failures, dashList.status === 200 && Array.isArray(dashList.body.data), 'dash_list');
    assert(failures, Boolean(dashList.body.pagination), 'dash_pagination');

    if (dashList.body.data?.[0]?.dashboardRef) {
      const dashGet = await api(
        baseUrl,
        'GET',
        `${API_PREFIX}/dashboards/${encodeURIComponent(dashList.body.data[0].dashboardRef)}`,
        { token }
      );
      assert(failures, dashGet.status === 200, `dash_get:${dashGet.status}`);
    }

    // Executions history
    const execList = await api(
      baseUrl,
      'GET',
      `${API_PREFIX}/executions?executionStatus=SUCCEEDED&page=1&limit=10&sort=startedAt&order=DESC`,
      { token }
    );
    assert(failures, execList.status === 200, `exec_list:${execList.status}`);
    assert(failures, Array.isArray(execList.body.data), 'exec_list_array');
    assert(failures, Boolean(execList.body.pagination), 'exec_pagination');

    const execGet = await api(
      baseUrl,
      'GET',
      `${API_PREFIX}/executions/${encodeURIComponent(executionRef)}`,
      { token }
    );
    assert(failures, execGet.status === 200, `exec_get:${execGet.status}`);
    assert(failures, execGet.body.data?.execution?.executionRef === executionRef, 'exec_get_ref');

    // Export metadata
    const exportCreate = await api(baseUrl, 'POST', `${API_PREFIX}/exports`, {
      token,
      body: { executionRef, exportFormat: 'PDF' },
      headers: { 'x-request-id': 'm6-export-001' },
    });
    assert(failures, exportCreate.status === 201, `export_create:${exportCreate.status}`);
    assert(failures, exportCreate.body.data?.export?.exportFormat === 'PDF', 'export_format');
    assert(failures, exportCreate.body.data?.meta?.fileGenerated === false, 'export_no_file');
    const exportRef = exportCreate.body.data?.export?.exportRef;

    const exportList = await api(
      baseUrl,
      'GET',
      `${API_PREFIX}/exports?exportStatus=QUEUED&page=1&limit=10`,
      { token }
    );
    assert(failures, exportList.status === 200 && Array.isArray(exportList.body.data), 'export_list');

    if (exportRef) {
      const exportGet = await api(
        baseUrl,
        'GET',
        `${API_PREFIX}/exports/${encodeURIComponent(exportRef)}`,
        { token }
      );
      assert(failures, exportGet.status === 200, `export_get:${exportGet.status}`);
    }

    // Role enforcement — Sales read-only definitions + blocked finance category
    const salesAuth = await getSalesToken();
    if (salesAuth?.token) {
      const salesList = await api(baseUrl, 'GET', `${API_PREFIX}/definitions`, {
        token: salesAuth.token,
      });
      assert(failures, salesList.status === 200, `sales_read:${salesList.status}`);

      const salesWrite = await api(baseUrl, 'POST', `${API_PREFIX}/definitions`, {
        token: salesAuth.token,
        body: {
          reportCode: `${CODE_MARKER}_SALES_WRITE`,
          reportName: 'Should Fail',
          category: 'BOOKING',
        },
      });
      assert(failures, salesWrite.status === 403, `sales_write_denied:${salesWrite.status}`);

      const salesFinance = await api(baseUrl, 'POST', `${API_PREFIX}/execute`, {
        token: salesAuth.token,
        body: { category: 'REVENUE', filters: {} },
      });
      assert(
        failures,
        salesFinance.status === 403,
        `sales_finance_denied:${salesFinance.status}`
      );
      assert(
        failures,
        salesFinance.body.code === 'REPORT_CATEGORY_RESTRICTED'
          || salesFinance.body.code === 'REPORT_EXECUTION_RESTRICTED',
        `sales_finance_code:${salesFinance.body.code}`
      );

      if (restrictedRef) {
        const salesRestricted = await api(
          baseUrl,
          'POST',
          `${API_PREFIX}/execute/${encodeURIComponent(restrictedRef)}`,
          { token: salesAuth.token, body: {} }
        );
        assert(
          failures,
          salesRestricted.status === 403,
          `sales_restricted_def:${salesRestricted.status}`
        );
      }

      const salesBooking = await api(baseUrl, 'POST', `${API_PREFIX}/execute`, {
        token: salesAuth.token,
        body: { category: 'BOOKING', filters: {} },
        headers: { 'x-request-id': 'm6-sales-booking-001' },
      });
      assert(failures, salesBooking.status === 200, `sales_booking_ok:${salesBooking.status}`);
    } else {
      failures.push('sales_token_missing');
    }

    // Soft delete definition
    const deleted = await api(baseUrl, 'DELETE', `${API_PREFIX}/definitions/${definitionId}`, {
      token,
    });
    assert(failures, deleted.status === 200, `delete_status:${deleted.status}`);

    // Upstream unaffected
    assert(failures, Boolean(Booking) && Boolean(Payment) && Boolean(Customer), 'upstream_models');
    assert(
      failures,
      Boolean(Booking.associations?.payments) || Boolean(Payment.associations?.booking),
      'upstream_assoc'
    );

    // Legacy facade still present
    assert(
      failures,
      fs.existsSync(path.join(ROOT, 'services/reports/legacyReportsFacade.js')),
      'legacy_facade'
    );
    assert(
      failures,
      /legacyReportsFacade|moduleReports/.test(read('services/financeModuleService.js')),
      'finance_bc'
    );
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await cleanup();
  }

  if (failures.length) {
    console.error('REPORTS_M6_VERIFY_FAILED', failures);
    process.exitCode = 1;
  } else {
    console.log('REPORTS_M6_VERIFY_OK');
  }

  await sequelize.close();
}

main().catch(async (error) => {
  console.error('REPORTS_M6_VERIFY_ERROR', error);
  process.exitCode = 1;
  try { await sequelize.close(); } catch { /* ignore */ }
});
