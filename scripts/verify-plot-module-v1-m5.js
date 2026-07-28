'use strict';

/**
 * Plot Module Milestone 5 — API layer verification.
 * Prints PLOT_M5_VERIFY_OK on success.
 */
require('dotenv').config();

const http = require('http');
const app = require('../app');
const serverState = require('../state');
const {
  sequelize,
  User,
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
const plotApiService = require('../services/plotInventory/plotApiService');
const { ROLES } = require('../constants/hierarchy');

const LAYOUT_REF = 'LYT-M5-API';
const API_PREFIX = '/api/v1/admin/plots';

function assert(failures, condition, label) {
  if (!condition) failures.push(label);
}

async function ensureLayout() {
  const existing = await PlotLayoutConfiguration.findOne({ where: { layoutRef: LAYOUT_REF } });
  if (existing) return existing;
  return PlotLayoutConfiguration.create({
    layoutRef: LAYOUT_REF,
    layoutName: 'M5 API Layout',
    ventureRef: 'VNT-2001',
    ventureName: 'M5 Venture',
    configuration: { source: 'm5-verify', phase: 'Phase 1' },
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
  const admin = await User.findOne({
    where: { role: ROLES.ADMIN, status: 'ACTIVE' },
  });
  if (!admin) return null;
  return {
    token: authService.signToken(admin),
    user: admin,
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

async function api(baseUrl, method, path, { token, body } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body == null ? undefined : JSON.stringify(body),
  });
  const json = await response.json().catch(() => ({}));
  return { status: response.status, body: json };
}

async function main() {
  const failures = [];
  await sequelize.authenticate();
  await ensureLayout();
  await cleanupPlots();

  const auth = await getAdminToken();
  assert(failures, Boolean(auth?.token), 'admin_token_available');
  if (!auth?.token) {
    console.error('PLOT_M5_VERIFY_FAILED', failures);
    process.exitCode = 1;
    await sequelize.close();
    return;
  }

  const { server, baseUrl } = await startServer();

  try {
    // Authorization: no token → 401
    const unauth = await api(baseUrl, 'GET', API_PREFIX);
    assert(failures, unauth.status === 401, `unauth_status:${unauth.status}`);

    // Validation failure
    const badCreate = await api(baseUrl, 'POST', API_PREFIX, {
      token: auth.token,
      body: { plotNumber: 'X' },
    });
    assert(failures, badCreate.status === 400, `validation_status:${badCreate.status}`);
    assert(failures, badCreate.body.success === false, 'validation_success_false');
    assert(
      failures,
      Array.isArray(badCreate.body.errors) && badCreate.body.errors.length > 0,
      'validation_errors'
    );

    // Create
    const createRes = await api(baseUrl, 'POST', API_PREFIX, {
      token: auth.token,
      body: {
        layoutRef: LAYOUT_REF,
        plotNumber: 'M5-A1',
        areaSqYards: 200,
        ratePerSqYard: 2500,
        facing: 'East',
        propertyType: 'RESIDENTIAL_PLOT',
        isCorner: true,
      },
    });
    assert(failures, createRes.status === 201, `create_status:${createRes.status}`);
    assert(failures, createRes.body.success === true, 'create_success');
    const plot = createRes.body.data;
    assert(failures, plot?.plotRef && plot.lifecycleStatus === 'AVAILABLE', 'create_lifecycle');
    assert(failures, plot.status === 'Available', 'create_legacy_status');
    assert(failures, plot.isCorner === true, 'create_corner');

    const plotId = plot.plotRef;

    // Get by ref
    const getRes = await api(baseUrl, 'GET', `${API_PREFIX}/${plotId}`, { token: auth.token });
    assert(failures, getRes.status === 200, `get_status:${getRes.status}`);
    assert(failures, getRes.body.data?.plotRef === plotId, 'get_ref');

    // List
    const listRes = await api(baseUrl, 'GET', `${API_PREFIX}?layoutRef=${LAYOUT_REF}`, {
      token: auth.token,
    });
    assert(failures, listRes.status === 200, `list_status:${listRes.status}`);
    assert(failures, Array.isArray(listRes.body.data) && listRes.body.data.length >= 1, 'list_items');
    assert(failures, listRes.body.pagination?.total >= 1, 'list_pagination');

    // Update
    const updateRes = await api(baseUrl, 'PUT', `${API_PREFIX}/${plotId}`, {
      token: auth.token,
      body: { displayName: 'M5 Corner Plot', facing: 'North', currentPrice: 520000 },
    });
    assert(failures, updateRes.status === 200, `update_status:${updateRes.status}`);
    assert(failures, updateRes.body.data?.displayName === 'M5 Corner Plot', 'update_name');
    assert(failures, Number(updateRes.body.data?.currentPrice) === 520000, 'update_price');

    // Reject lifecycle via update body
    const badUpdate = await api(baseUrl, 'PUT', `${API_PREFIX}/${plotId}`, {
      token: auth.token,
      body: { lifecycleStatus: 'BOOKED' },
    });
    assert(failures, badUpdate.status === 400, `update_lifecycle_blocked:${badUpdate.status}`);

    // Lifecycle transition
    const lifeRes = await api(baseUrl, 'POST', `${API_PREFIX}/${plotId}/lifecycle`, {
      token: auth.token,
      body: { toStatus: 'HOLD', reason: 'M5 soft hold' },
    });
    assert(failures, lifeRes.status === 200, `lifecycle_status:${lifeRes.status}`);
    assert(failures, lifeRes.body.data?.to === 'HOLD', 'lifecycle_to');
    assert(failures, lifeRes.body.data?.plot?.lifecycleStatus === 'HOLD', 'lifecycle_plot');
    assert(failures, lifeRes.body.data?.plot?.status === 'Available', 'lifecycle_legacy_hold');

    // Invalid lifecycle
    const badLife = await api(baseUrl, 'POST', `${API_PREFIX}/${plotId}/lifecycle`, {
      token: auth.token,
      body: { toStatus: 'SOLD' },
    });
    assert(failures, badLife.status === 409, `invalid_lifecycle:${badLife.status}`);
    assert(failures, badLife.body.code === 'INVALID_PLOT_TRANSITION', 'invalid_lifecycle_code');

    // Status history
    const histRes = await api(baseUrl, 'GET', `${API_PREFIX}/${plotId}/status-history`, {
      token: auth.token,
    });
    assert(failures, histRes.status === 200, `history_status:${histRes.status}`);
    assert(failures, Array.isArray(histRes.body.data) && histRes.body.data.length >= 1, 'history_rows');

    // Timeline
    const timeRes = await api(baseUrl, 'GET', `${API_PREFIX}/${plotId}/timeline`, {
      token: auth.token,
    });
    assert(failures, timeRes.status === 200, `timeline_status:${timeRes.status}`);
    assert(failures, Array.isArray(timeRes.body.data) && timeRes.body.data.length >= 1, 'timeline_rows');

    // Price history
    const pricePost = await api(baseUrl, 'POST', `${API_PREFIX}/${plotId}/price-history`, {
      token: auth.token,
      body: {
        priceField: 'currentPrice',
        fromAmount: 500000,
        toAmount: 520000,
        reason: 'REVISION',
      },
    });
    assert(failures, pricePost.status === 201, `price_post:${pricePost.status}`);
    const priceGet = await api(baseUrl, 'GET', `${API_PREFIX}/${plotId}/price-history`, {
      token: auth.token,
    });
    assert(failures, priceGet.body.data?.length >= 1, 'price_get');

    // Ownership
    const ownPost = await api(baseUrl, 'POST', `${API_PREFIX}/${plotId}/ownership`, {
      token: auth.token,
      body: { ownershipType: 'COMPANY', ownerName: 'Merit Co', isCurrent: true },
    });
    assert(failures, ownPost.status === 201, `own_post:${ownPost.status}`);
    const ownGet = await api(baseUrl, 'GET', `${API_PREFIX}/${plotId}/ownership`, {
      token: auth.token,
    });
    assert(failures, ownGet.body.data?.length >= 1, 'own_get');

    // Documents
    const docPost = await api(baseUrl, 'POST', `${API_PREFIX}/${plotId}/documents`, {
      token: auth.token,
      body: {
        documentType: 'SURVEY',
        title: 'Survey Sketch',
        fileUrl: '/uploads/m5-survey.pdf',
      },
    });
    assert(failures, docPost.status === 201, `doc_post:${docPost.status}`);
    const docGet = await api(baseUrl, 'GET', `${API_PREFIX}/${plotId}/documents`, {
      token: auth.token,
    });
    assert(failures, docGet.body.data?.length >= 1, 'doc_get');

    // Notes
    const notePost = await api(baseUrl, 'POST', `${API_PREFIX}/${plotId}/notes`, {
      token: auth.token,
      body: { body: 'M5 verification note', noteType: 'GENERAL' },
    });
    assert(failures, notePost.status === 201, `note_post:${notePost.status}`);
    const noteGet = await api(baseUrl, 'GET', `${API_PREFIX}/${plotId}/notes`, {
      token: auth.token,
    });
    assert(failures, noteGet.body.data?.length >= 1, 'note_get');

    // Soft delete
    const delRes = await api(baseUrl, 'DELETE', `${API_PREFIX}/${plotId}`, { token: auth.token });
    assert(failures, delRes.status === 200, `delete_status:${delRes.status}`);
    assert(failures, delRes.body.data?.isDeleted === true, 'delete_flag');

    const getDeleted = await api(baseUrl, 'GET', `${API_PREFIX}/${plotId}`, { token: auth.token });
    assert(failures, getDeleted.status === 404, `deleted_hidden:${getDeleted.status}`);

    // Service-layer regression
    const plotLifecycleService = require('../services/plotSalesEngine/plotLifecycleService');
    assert(failures, typeof plotLifecycleService.updatePlotStatus === 'function', 'sales_facade_intact');

    const servicePlot = await plotApiService.createPlot({
      layoutRef: LAYOUT_REF,
      plotNumber: 'M5-B1',
      areaSqYards: 150,
      ratePerSqYard: 2000,
    }, auth.user.id);
    assert(failures, servicePlot.lifecycleStatus === 'AVAILABLE', 'service_create_lifecycle');
    assert(failures, servicePlot.status === 'Available', 'service_create_legacy');

    // Existing inventory routes still registered
    const inventoryRoute = await api(baseUrl, 'GET', '/api/v1/admin/plot-inventory/layouts/x/plots', {
      token: auth.token,
    });
    assert(failures, inventoryRoute.status !== 401, 'inventory_route_still_authed');
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await cleanupPlots();
  }

  if (failures.length) {
    console.error('PLOT_M5_VERIFY_FAILED', failures);
    process.exitCode = 1;
  } else {
    console.log('PLOT_M5_VERIFY_OK');
  }

  await sequelize.close();
}

main().catch(async (error) => {
  console.error('PLOT_M5_VERIFY_ERROR', error);
  try { await cleanupPlots(); } catch (_) { /* ignore */ }
  process.exitCode = 1;
  try { await sequelize.close(); } catch (_) { /* ignore */ }
});
