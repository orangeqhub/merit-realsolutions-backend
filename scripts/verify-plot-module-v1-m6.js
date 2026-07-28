'use strict';

/**
 * Plot Module Milestone 6 — Final hardening & production sign-off.
 *
 * Covers: E2E workflow, regression touch-points, API/auth/validation,
 * lifecycle/history/related entities, soft delete, rollback, sales facade BC.
 *
 * Prints exactly:
 * ====================================
 * PLOT_MODULE_COMPLETE
 * ====================================
 */
require('dotenv').config();

const http = require('http');
const fs = require('fs');
const path = require('path');
const app = require('../app');
const serverState = require('../state');
const {
  sequelize,
  User,
  CompanyVenture,
  PlotLayoutConfiguration,
  PlotInventoryPlot,
  PlotStatusHistory,
  PlotTimelineEvent,
  PlotPriceHistory,
  PlotOwnershipRecord,
  PlotDocument,
  PlotNote,
} = require('../models');
const authService = require('../services/authService');
const plotLifecycleEngine = require('../services/plotInventory/plotLifecycleEngine');
const plotLifecycleService = require('../services/plotSalesEngine/plotLifecycleService');
const plotApiService = require('../services/plotInventory/plotApiService');
const { PlotLifecycleError } = require('../services/plotInventory/plotLifecycleErrors');
const { LIFECYCLE_TRANSITIONS, LIFECYCLE_STATUSES } = require('../constants/plot');
const { ROLES } = require('../constants/hierarchy');
const { PLOT_STATUS } = require('../services/plotSalesEngine/constants');

const LAYOUT_REF = 'LYT-M6-FINAL';
const VENTURE_REF = 'VNT-M6-FINAL';
const API_PREFIX = '/api/v1/admin/plots';
const DOCS_PATH = path.resolve(__dirname, '../../docs/modules/plot-module.md');

function assert(failures, condition, label) {
  if (!condition) failures.push(label);
}

async function ensureVenture() {
  let venture = await CompanyVenture.findOne({ where: { refId: VENTURE_REF } });
  if (venture) return venture;
  return CompanyVenture.create({
    refId: VENTURE_REF,
    name: 'M6 Plot Sign-off Venture',
    state: 'Telangana',
    isActive: true,
    lifecycleStatus: 'Active',
    publishStatus: 'PUBLISHED',
    metadata: { source: 'm6-verify' },
  });
}

async function ensureLayout() {
  let layout = await PlotLayoutConfiguration.findOne({ where: { layoutRef: LAYOUT_REF } });
  if (layout) {
    if (layout.ventureRef !== VENTURE_REF) {
      await layout.update({ ventureRef: VENTURE_REF, ventureName: 'M6 Plot Sign-off Venture' });
    }
    return layout;
  }
  return PlotLayoutConfiguration.create({
    layoutRef: LAYOUT_REF,
    layoutName: 'M6 Final Layout',
    ventureRef: VENTURE_REF,
    ventureName: 'M6 Plot Sign-off Venture',
    configuration: { source: 'm6-verify', phase: 'Phase 3' },
    lifecycleStatus: 'PUBLISHED',
    engineMode: 'LEAFLET',
  });
}

async function cleanupPlots() {
  const plots = await PlotInventoryPlot.findAll({ where: { layoutRef: LAYOUT_REF } });
  for (const plot of plots) {
    const ref = plot.plotRef;
    await PlotNote.destroy({ where: { plotRef: ref } }).catch(() => undefined);
    await PlotDocument.destroy({ where: { plotRef: ref } }).catch(() => undefined);
    await PlotOwnershipRecord.destroy({ where: { plotRef: ref } }).catch(() => undefined);
    await PlotPriceHistory.destroy({ where: { plotRef: ref } }).catch(() => undefined);
    await PlotTimelineEvent.destroy({ where: { plotRef: ref } }).catch(() => undefined);
    await PlotStatusHistory.destroy({ where: { plotRef: ref } }).catch(() => undefined);
    await plot.destroy().catch(() => undefined);
  }
}

async function getAdminToken() {
  const admin = await User.findOne({ where: { role: ROLES.ADMIN, status: 'ACTIVE' } });
  if (!admin) return null;
  return { token: authService.signToken(admin), user: admin };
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

async function expectReject(fn, code) {
  try {
    await fn();
    return `expected_reject:${code}`;
  } catch (error) {
    if (!(error instanceof PlotLifecycleError)) return `wrong_error_type:${code}:${error?.name}`;
    if (error.code !== code) return `wrong_code:${code}:got:${error.code}`;
    return null;
  }
}

async function main() {
  const failures = [];
  await sequelize.authenticate();

  // --- Documentation present ---
  assert(failures, fs.existsSync(DOCS_PATH), 'docs_plot_module_present');

  // --- Schema / indexes smoke ---
  const [cols] = await sequelize.query(
    `SELECT column_name FROM information_schema.columns
     WHERE table_name = 'plot_inventory_plots'
       AND column_name IN ('lifecycleStatus','bookingState','isDeleted','deletedAt','currentPrice')`
  );
  assert(failures, cols.length >= 5, `schema_v1_columns:${cols.length}`);

  const relatedTables = [
    'plot_price_history',
    'plot_ownership_records',
    'plot_documents',
    'plot_notes',
    'plot_status_history',
    'plot_timeline_events',
  ];
  const missingTables = [];
  for (const tableName of relatedTables) {
    const [rows] = await sequelize.query(
      `SELECT to_regclass('public.${tableName}') AS reg`
    );
    if (!rows[0]?.reg) missingTables.push(tableName);
  }
  assert(failures, missingTables.length === 0, `schema_related_tables_missing:${missingTables.join(',')}`);

  // --- Hierarchy fixtures (Venture → Layout) without mutating other modules' APIs ---
  const venture = await ensureVenture();
  const layout = await ensureLayout();
  assert(failures, venture.refId === VENTURE_REF, 'venture_fixture');
  assert(failures, layout.layoutRef === LAYOUT_REF && layout.ventureRef === VENTURE_REF, 'layout_fixture');
  await cleanupPlots();

  // --- Regression: Venture / Layout models still queryable ---
  const ventureCount = await CompanyVenture.count();
  const layoutCount = await PlotLayoutConfiguration.count();
  assert(failures, ventureCount >= 1, 'regression_venture_readable');
  assert(failures, layoutCount >= 1, 'regression_layout_readable');

  // --- Regression: Sales facade + engine matrix ---
  assert(failures, typeof plotLifecycleService.updatePlotStatus === 'function', 'regression_sales_facade');
  assert(failures, plotLifecycleService.canTransition('Available', 'Reserved'), 'regression_sales_matrix');
  assert(failures, plotLifecycleService.canTransition('Booked', 'Registered'), 'regression_sales_booked_registered');
  assert(failures, LIFECYCLE_STATUSES.includes('AVAILABLE'), 'lifecycle_statuses_loaded');
  assert(failures, LIFECYCLE_TRANSITIONS.COMPLETED.length === 0, 'matrix_completed_terminal');
  assert(failures, !plotLifecycleEngine.canTransition('AVAILABLE', 'SOLD'), 'matrix_skip_forbidden');

  // --- Booking integration points still resolve (require chain) ---
  let bookingIntegrationOk = false;
  try {
    // eslint-disable-next-line global-require, import/no-unresolved
    require('../services/plotSalesEngine/plotLifecycleService');
    bookingIntegrationOk = true;
  } catch {
    bookingIntegrationOk = false;
  }
  assert(failures, bookingIntegrationOk, 'regression_booking_integration_point');

  // Existing inventory list path (legacy plot-inventory) still mounts
  const auth = await getAdminToken();
  assert(failures, Boolean(auth?.token), 'admin_token_available');
  if (!auth?.token) {
    console.error('PLOT_M6_VERIFY_FAILED', failures);
    process.exitCode = 1;
    await sequelize.close();
    return;
  }

  const { server, baseUrl } = await startServer();

  try {
    // Auth / authz
    const unauth = await api(baseUrl, 'GET', API_PREFIX);
    assert(failures, unauth.status === 401, `auth_unauth:${unauth.status}`);

    const legacyLayouts = await api(baseUrl, 'GET', '/api/v1/admin/plot-inventory/layouts/x/plots', {
      token: auth.token,
    });
    assert(failures, legacyLayouts.status === 200, `regression_plot_inventory:${legacyLayouts.status}`);

    // Validation
    const badCreate = await api(baseUrl, 'POST', API_PREFIX, {
      token: auth.token,
      body: { plotNumber: 'X' },
    });
    assert(failures, badCreate.status === 400, `validation_create:${badCreate.status}`);
    assert(failures, badCreate.body.code === 'VALIDATION_ERROR', 'validation_code');

    // ========== E2E: Create → Update → Lifecycle → Related → Soft Delete ==========
    const createRes = await api(baseUrl, 'POST', API_PREFIX, {
      token: auth.token,
      body: {
        layoutRef: LAYOUT_REF,
        ventureRef: VENTURE_REF,
        plotNumber: 'M6-A1',
        areaSqYards: 220,
        ratePerSqYard: 3000,
        facing: 'North',
        propertyType: 'RESIDENTIAL_PLOT',
        isCorner: true,
      },
    });
    assert(failures, createRes.status === 201, `e2e_create:${createRes.status}`);
    const plot = createRes.body.data;
    assert(failures, plot?.ventureRef === VENTURE_REF, 'e2e_venture_link');
    assert(failures, plot?.layoutRef === LAYOUT_REF, 'e2e_layout_link');
    assert(failures, plot?.lifecycleStatus === 'AVAILABLE' && plot.status === 'Available', 'e2e_dual_status');
    const plotRef = plot.plotRef;

    // Update (and reject lifecycle via PUT)
    const badUpdate = await api(baseUrl, 'PUT', `${API_PREFIX}/${plotRef}`, {
      token: auth.token,
      body: { lifecycleStatus: 'RESERVED' },
    });
    assert(failures, badUpdate.status === 400, `e2e_put_blocks_lifecycle:${badUpdate.status}`);

    const updateRes = await api(baseUrl, 'PUT', `${API_PREFIX}/${plotRef}`, {
      token: auth.token,
      body: { facing: 'East', isPremium: true, displayName: 'M6 Corner A1' },
    });
    assert(failures, updateRes.status === 200, `e2e_update:${updateRes.status}`);
    assert(failures, updateRes.body.data?.facing === 'East' && updateRes.body.data?.isPremium === true, 'e2e_update_fields');

    // Lifecycle path AVAILABLE → HOLD → RESERVED → BOOKED
    for (const [to, label] of [
      ['HOLD', 'hold'],
      ['RESERVED', 'reserved'],
      ['BOOKED', 'booked'],
    ]) {
      const lc = await api(baseUrl, 'POST', `${API_PREFIX}/${plotRef}/lifecycle`, {
        token: auth.token,
        body: { toStatus: to, reason: `m6:${label}` },
      });
      assert(failures, lc.status === 200, `e2e_lifecycle_${label}:${lc.status}`);
      assert(failures, lc.body.data?.to === to, `e2e_lifecycle_to_${label}`);
    }

    // Invalid transition (BOOKED → COMPLETED is not allowed)
    const skipLc = await api(baseUrl, 'POST', `${API_PREFIX}/${plotRef}/lifecycle`, {
      token: auth.token,
      body: { toStatus: 'COMPLETED' },
    });
    assert(failures, skipLc.status === 409, `e2e_invalid_transition:${skipLc.status}`);
    assert(failures, skipLc.body.code === 'INVALID_PLOT_TRANSITION', 'e2e_invalid_code');

    // Continue BOOKED → SOLD for history depth
    const toSold = await api(baseUrl, 'POST', `${API_PREFIX}/${plotRef}/lifecycle`, {
      token: auth.token,
      body: { toStatus: 'SOLD', reason: 'm6:sold' },
    });
    assert(failures, toSold.status === 200, `e2e_sold:${toSold.status}`);

    // Timeline + status history
    const timeline = await api(baseUrl, 'GET', `${API_PREFIX}/${plotRef}/timeline`, { token: auth.token });
    assert(failures, timeline.status === 200 && Array.isArray(timeline.body.data), 'e2e_timeline');
    assert(
      failures,
      timeline.body.data.some((e) => e.eventType === 'PLOT_CREATED')
        && timeline.body.data.some((e) => String(e.eventType).includes('LIFECYCLE')),
      'e2e_timeline_events'
    );

    const statusHist = await api(baseUrl, 'GET', `${API_PREFIX}/${plotRef}/status-history`, {
      token: auth.token,
    });
    assert(failures, statusHist.status === 200 && statusHist.body.data.length >= 1, 'e2e_status_history');

    // Price history
    const pricePost = await api(baseUrl, 'POST', `${API_PREFIX}/${plotRef}/price-history`, {
      token: auth.token,
      body: {
        priceField: 'currentPrice',
        fromAmount: 660000,
        toAmount: 700000,
        reason: 'REVISION',
        notes: 'm6 price bump',
      },
    });
    assert(failures, pricePost.status === 201, `e2e_price_post:${pricePost.status}`);
    const priceGet = await api(baseUrl, 'GET', `${API_PREFIX}/${plotRef}/price-history`, {
      token: auth.token,
    });
    assert(failures, priceGet.status === 200 && priceGet.body.data.length >= 1, 'e2e_price_get');

    // Ownership
    const ownPost = await api(baseUrl, 'POST', `${API_PREFIX}/${plotRef}/ownership`, {
      token: auth.token,
      body: {
        ownershipType: 'COMPANY',
        ownerRef: 'OWN-M6-1',
        ownerName: 'Merit Holdings',
        isCurrent: true,
      },
    });
    assert(failures, ownPost.status === 201, `e2e_ownership_post:${ownPost.status}`);
    const ownGet = await api(baseUrl, 'GET', `${API_PREFIX}/${plotRef}/ownership`, { token: auth.token });
    assert(failures, ownGet.status === 200 && ownGet.body.data.some((r) => r.isCurrent), 'e2e_ownership_get');

    // Documents
    const docPost = await api(baseUrl, 'POST', `${API_PREFIX}/${plotRef}/documents`, {
      token: auth.token,
      body: {
        documentType: 'SALE_DEED',
        title: 'M6 Deed',
        fileUrl: 'https://example.local/m6-deed.pdf',
        mimeType: 'application/pdf',
        isPrimary: true,
      },
    });
    assert(failures, docPost.status === 201, `e2e_doc_post:${docPost.status}`);
    const docGet = await api(baseUrl, 'GET', `${API_PREFIX}/${plotRef}/documents`, { token: auth.token });
    assert(failures, docGet.status === 200 && docGet.body.data.length >= 1, 'e2e_doc_get');

    // Notes
    const notePost = await api(baseUrl, 'POST', `${API_PREFIX}/${plotRef}/notes`, {
      token: auth.token,
      body: { noteType: 'INTERNAL', title: 'M6 note', body: 'Sign-off note', isPinned: true },
    });
    assert(failures, notePost.status === 201, `e2e_note_post:${notePost.status}`);
    const noteGet = await api(baseUrl, 'GET', `${API_PREFIX}/${plotRef}/notes`, { token: auth.token });
    assert(failures, noteGet.status === 200 && noteGet.body.data.length >= 1, 'e2e_note_get');

    // List pagination / filtering
    const listRes = await api(
      baseUrl,
      'GET',
      `${API_PREFIX}?layoutRef=${LAYOUT_REF}&lifecycleStatus=SOLD&page=1&limit=10`,
      { token: auth.token }
    );
    assert(failures, listRes.status === 200, `e2e_list:${listRes.status}`);
    assert(failures, Array.isArray(listRes.body.data) && listRes.body.pagination?.limit === 10, 'e2e_list_pagination');
    assert(failures, listRes.body.data.some((p) => p.plotRef === plotRef), 'e2e_list_filter');

    // Soft delete
    const delRes = await api(baseUrl, 'DELETE', `${API_PREFIX}/${plotRef}`, { token: auth.token });
    assert(failures, delRes.status === 200 && delRes.body.data?.isDeleted === true, `e2e_soft_delete:${delRes.status}`);
    const getDeleted = await api(baseUrl, 'GET', `${API_PREFIX}/${plotRef}`, { token: auth.token });
    assert(failures, getDeleted.status === 404, `e2e_deleted_hidden:${getDeleted.status}`);

    const deletedRow = await PlotInventoryPlot.findOne({ where: { plotRef } });
    assert(failures, deletedRow?.isDeleted === true, 'e2e_deleted_flag');
    const rejectDeleted = await expectReject(
      () => plotLifecycleEngine.transition({
        plotId: deletedRow.id,
        toStatus: 'REGISTERED',
        reason: 'blocked',
      }),
      'PLOT_DELETED'
    );
    assert(failures, rejectDeleted == null, rejectDeleted || 'e2e_deleted_lifecycle_block');

    // ========== Rollback / transaction failure ==========
    const create2 = await api(baseUrl, 'POST', API_PREFIX, {
      token: auth.token,
      body: {
        layoutRef: LAYOUT_REF,
        plotNumber: 'M6-B1',
        areaSqYards: 100,
        ratePerSqYard: 1000,
      },
    });
    assert(failures, create2.status === 201, `rollback_fixture:${create2.status}`);
    const plot2 = create2.body.data;
    const beforeHist = await PlotStatusHistory.count({ where: { plotRef: plot2.plotRef } });

    try {
      await sequelize.transaction(async (transaction) => {
        await plotLifecycleEngine.transition({
          plotId: plot2.id,
          toStatus: 'RESERVED',
          reason: 'm6 rollback setup',
          transaction,
          callerModule: 'm6.verify',
        });
        throw new Error('M6_FORCED_ROLLBACK');
      });
    } catch (error) {
      assert(failures, error.message === 'M6_FORCED_ROLLBACK', 'rollback_threw');
    }
    const afterHist = await PlotStatusHistory.count({ where: { plotRef: plot2.plotRef } });
    const reloaded = await PlotInventoryPlot.findByPk(plot2.id);
    assert(failures, afterHist === beforeHist, `rollback_history_unchanged:${beforeHist}->${afterHist}`);
    assert(failures, reloaded.lifecycleStatus === 'AVAILABLE', 'rollback_lifecycle_unchanged');
    assert(failures, reloaded.status === 'Available', 'rollback_legacy_unchanged');

    // ========== Sales facade compatibility ==========
    await plotLifecycleService.updatePlotStatus({
      plotId: plot2.id,
      toStatus: PLOT_STATUS.RESERVED,
      reason: 'm6 facade',
      activeReservationId: 96001,
    });
    const facadePlot = await PlotInventoryPlot.findByPk(plot2.id);
    assert(failures, facadePlot.status === 'Reserved' && facadePlot.lifecycleStatus === 'RESERVED', 'facade_dual_write');
    assert(failures, Number(facadePlot.activeReservationId) === 96001, 'facade_pointer');

    // Legacy Title-case via API
    const legacyLc = await api(baseUrl, 'POST', `${API_PREFIX}/${plot2.plotRef}/lifecycle`, {
      token: auth.token,
      body: { toStatus: 'Booked', reason: 'm6 legacy title-case' },
    });
    assert(failures, legacyLc.status === 200 && legacyLc.body.data?.to === 'BOOKED', 'legacy_compat_api');

    // ========== Service-level CRUD smoke (DTO consistency) ==========
    const dto = await plotApiService.getPlot(plot2.plotRef);
    assert(failures, dto.plotRef === plot2.plotRef && dto.uuid && !('dataValues' in dto), 'dto_no_sequelize_leak');

    // Soft-delete plot2 for cleanup path
    await api(baseUrl, 'DELETE', `${API_PREFIX}/${plot2.plotRef}`, { token: auth.token });
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await cleanupPlots();
  }

  if (failures.length) {
    console.error('PLOT_M6_VERIFY_FAILED', failures);
    process.exitCode = 1;
  } else {
    console.log('====================================');
    console.log('PLOT_MODULE_COMPLETE');
    console.log('====================================');
  }

  await sequelize.close();
}

main().catch(async (error) => {
  console.error('PLOT_M6_VERIFY_ERROR', error);
  process.exitCode = 1;
  try { await sequelize.close(); } catch { /* ignore */ }
});
