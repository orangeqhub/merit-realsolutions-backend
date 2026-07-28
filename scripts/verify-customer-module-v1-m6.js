'use strict';

/**
 * Customer Module Milestone 6 — REST API Layer verification.
 * Prints CUSTOMER_M6_VERIFY_OK on success.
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
  Customer,
  CustomerTimeline,
  CustomerStatusHistory,
  CustomerNote,
  CustomerTag,
  CustomerPreference,
  CustomerCommunicationPreference,
  CustomerRelationship,
  CustomerKyc,
  Booking,
  Payment,
} = require('../models');
const { migrateCustomerModuleV1 } = require('../bootstrap/schemaPatches');
const authService = require('../services/authService');
const { ROLES } = require('../constants/hierarchy');

const API_PREFIX = '/api/v1/admin/customers-module';
const REF_MARKER = 'CUS-REF-M6-VERIFY';

function assert(failures, condition, label) {
  if (!condition) failures.push(label);
}

async function cleanup() {
  const rows = await Customer.findAll({
    where: {
      customerRef: { [Op.like]: `${REF_MARKER}%` },
    },
    paranoid: false,
  });
  for (const customer of rows) {
    const id = customer.id;
    await CustomerTimeline.destroy({ where: { customerId: id }, force: true }).catch(() => undefined);
    await CustomerStatusHistory.destroy({ where: { customerId: id }, force: true }).catch(() => undefined);
    await CustomerNote.destroy({ where: { customerId: id }, force: true }).catch(() => undefined);
    await CustomerTag.destroy({ where: { customerId: id }, force: true }).catch(() => undefined);
    await CustomerPreference.destroy({ where: { customerId: id }, force: true }).catch(() => undefined);
    await CustomerCommunicationPreference.destroy({ where: { customerId: id }, force: true }).catch(() => undefined);
    await CustomerRelationship.destroy({ where: { customerId: id }, force: true }).catch(() => undefined);
    await CustomerRelationship.destroy({ where: { relatedCustomerId: id }, force: true }).catch(() => undefined);
    await CustomerKyc.destroy({ where: { customerId: id }, force: true }).catch(() => undefined);
    await customer.destroy({ force: true }).catch(() => undefined);
  }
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
      role: { [Op.ne]: ROLES.ADMIN },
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
  const file = path.join(__dirname, '../controllers/customerModuleController.js');
  const src = fs.readFileSync(file, 'utf8');
  assert(failures, !/Customer\.create\b/.test(src), 'controller_no_customer_create');
  assert(failures, !/sequelize\./.test(src), 'controller_no_sequelize');
  assert(failures, !/require\('\.\.\/models/.test(src), 'controller_no_models');
  assert(failures, /customerApiService/.test(src), 'controller_uses_api_service');
  assert(failures, /customerApiValidation/.test(src), 'controller_uses_validation');
}

async function main() {
  const failures = [];
  await sequelize.authenticate();
  await migrateCustomerModuleV1();
  await cleanup();

  scanControllerNoBusinessLogic(failures);

  assert(
    failures,
    fs.existsSync(path.join(__dirname, '../routes/v1/admin/customerModule.js')),
    'customer_module_route_file'
  );

  const adminIndex = fs.readFileSync(
    path.join(__dirname, '../routes/v1/admin/index.js'),
    'utf8'
  );
  assert(failures, /customers-module/.test(adminIndex), 'admin_index_mount');
  assert(failures, /sales-crm|users/.test(adminIndex), 'legacy_customer_routes_still_present');

  const adminAuth = await getAdminToken();
  assert(failures, Boolean(adminAuth?.token), 'admin_token');
  if (!adminAuth?.token) {
    console.error('CUSTOMER_M6_VERIFY_FAILED', failures);
    process.exitCode = 1;
    await sequelize.close();
    return;
  }

  const { server, baseUrl } = await startServer();
  const token = adminAuth.token;

  try {
    // Auth
    const noAuth = await api(baseUrl, 'GET', `${API_PREFIX}/customers`);
    assert(failures, noAuth.status === 401, `auth_required:${noAuth.status}`);

    const nonAdmin = await getNonAdminToken();
    if (nonAdmin?.token) {
      const forbidden = await api(baseUrl, 'GET', `${API_PREFIX}/customers`, {
        token: nonAdmin.token,
      });
      assert(failures, forbidden.status === 403, `authz_forbidden:${forbidden.status}`);
    }

    // Validation
    const badCreate = await api(baseUrl, 'POST', `${API_PREFIX}/customers`, {
      token,
      body: { firstName: 'X' },
    });
    assert(failures, badCreate.status === 400, `validation_status:${badCreate.status}`);
    assert(failures, badCreate.body.success === false, 'validation_success_false');
    assert(failures, badCreate.body.code === 'VALIDATION_ERROR', `validation_code:${badCreate.body.code}`);

    // CRUD create
    const created = await api(baseUrl, 'POST', `${API_PREFIX}/customers`, {
      token,
      body: {
        firstName: 'Api',
        lastName: 'Customer',
        primaryPhone: '9444400001',
        primaryEmail: 'm6api@example.com',
        customerRef: `${REF_MARKER}-1`,
        customerType: 'BUYER',
      },
    });
    assert(failures, created.status === 201, `create_status:${created.status}`);
    assert(failures, created.body.success === true, 'create_success');
    assert(failures, Boolean(created.body.data?.id), 'create_id');
    assert(failures, Boolean(created.body.data?.customerNumber), 'create_customer_number');
    const customerId = created.body.data.id;
    const customerNumber = created.body.data.customerNumber;

    // Get
    const got = await api(baseUrl, 'GET', `${API_PREFIX}/customers/${customerId}`, { token });
    assert(failures, got.status === 200 && got.body.data?.id === customerId, 'get_customer');

    // Update
    const updated = await api(baseUrl, 'PUT', `${API_PREFIX}/customers/${customerId}`, {
      token,
      body: { lastName: 'Updated' },
    });
    assert(failures, updated.status === 200 && updated.body.data?.lastName === 'Updated', 'update_customer');

    // List / search / pagination
    const listed = await api(
      baseUrl,
      'GET',
      `${API_PREFIX}/customers?customerRef=${encodeURIComponent(REF_MARKER)}&page=1&limit=10&sort=createdAt&order=DESC`,
      { token }
    );
    assert(failures, listed.status === 200, `list_status:${listed.status}`);
    assert(failures, Array.isArray(listed.body.data), 'list_data_array');
    assert(failures, Boolean(listed.body.pagination), 'list_pagination');
    assert(failures, listed.body.pagination.page === 1, 'list_page');
    assert(
      failures,
      listed.body.data.some((c) => c.id === customerId),
      'list_contains_created'
    );

    const searchNumber = await api(
      baseUrl,
      'GET',
      `${API_PREFIX}/customers?customerNumber=${encodeURIComponent(customerNumber)}`,
      { token }
    );
    assert(
      failures,
      searchNumber.status === 200
        && searchNumber.body.data.some((c) => c.id === customerId),
      'search_customer_number'
    );

    const searchName = await api(
      baseUrl,
      'GET',
      `${API_PREFIX}/customers?displayName=Api&lifecycleStatus=CREATED`,
      { token }
    );
    assert(failures, searchName.status === 200, 'search_display_name');

    // Lifecycle happy path (skip KYC checks via force where needed)
    let step = await api(baseUrl, 'POST', `${API_PREFIX}/customers/${customerId}/profile-pending`, {
      token,
      body: {},
    });
    assert(failures, step.status === 200 && step.body.data.lifecycleStatus === 'PROFILE_PENDING', 'lifecycle_profile');

    step = await api(baseUrl, 'POST', `${API_PREFIX}/customers/${customerId}/kyc-pending`, {
      token,
      body: {},
    });
    assert(failures, step.status === 200 && step.body.data.lifecycleStatus === 'KYC_PENDING', 'lifecycle_kyc_pending');

    await CustomerKyc.create({
      customerId,
      idType: 'PAN',
      idNumber: 'M6PAN001',
      verificationStatus: 'SUBMITTED',
      version: 1,
      metadata: {},
      attributes: {},
    });

    step = await api(baseUrl, 'POST', `${API_PREFIX}/customers/${customerId}/submit-kyc`, {
      token,
      body: {},
    });
    assert(failures, step.status === 200 && step.body.data.lifecycleStatus === 'KYC_SUBMITTED', 'lifecycle_submit_kyc');

    step = await api(baseUrl, 'POST', `${API_PREFIX}/customers/${customerId}/start-review`, {
      token,
      body: {},
    });
    assert(failures, step.status === 200 && step.body.data.lifecycleStatus === 'UNDER_REVIEW', 'lifecycle_review');

    await CustomerKyc.update(
      { verificationStatus: 'VERIFIED', verifiedAt: new Date(), verifiedBy: adminAuth.user.id },
      { where: { customerId } }
    );

    step = await api(baseUrl, 'POST', `${API_PREFIX}/customers/${customerId}/verify`, {
      token,
      body: {},
    });
    assert(failures, step.status === 200 && step.body.data.lifecycleStatus === 'VERIFIED', 'lifecycle_verify');

    step = await api(baseUrl, 'POST', `${API_PREFIX}/customers/${customerId}/activate`, {
      token,
      body: {},
    });
    assert(failures, step.status === 200 && step.body.data.lifecycleStatus === 'ACTIVE', 'lifecycle_activate');

    step = await api(baseUrl, 'POST', `${API_PREFIX}/customers/${customerId}/suspend`, {
      token,
      body: { reason: 'temp hold' },
    });
    assert(failures, step.status === 200 && step.body.data.lifecycleStatus === 'SUSPENDED', 'lifecycle_suspend');

    step = await api(baseUrl, 'POST', `${API_PREFIX}/customers/${customerId}/unsuspend`, {
      token,
      body: { reason: 'cleared' },
    });
    assert(failures, step.status === 200 && step.body.data.lifecycleStatus === 'ACTIVE', 'lifecycle_unsuspend');

    // CRM
    const note = await api(baseUrl, 'POST', `${API_PREFIX}/customers/${customerId}/notes`, {
      token,
      body: { body: 'M6 note', title: 'Hello' },
    });
    assert(failures, note.status === 201 && Boolean(note.body.data?.id), 'crm_note_add');
    const noteId = note.body.data.id;

    const noteUpd = await api(baseUrl, 'PUT', `${API_PREFIX}/customers/${customerId}/notes/${noteId}`, {
      token,
      body: { body: 'M6 note updated' },
    });
    assert(failures, noteUpd.status === 200 && noteUpd.body.data.body === 'M6 note updated', 'crm_note_update');

    const tag = await api(baseUrl, 'POST', `${API_PREFIX}/customers/${customerId}/tags`, {
      token,
      body: { tagName: 'M6VIP' },
    });
    assert(failures, tag.status === 201 && tag.body.data.tagName === 'M6VIP', 'crm_tag_add');
    const tagId = tag.body.data.id;

    const prefs = await api(baseUrl, 'PUT', `${API_PREFIX}/customers/${customerId}/preferences`, {
      token,
      body: { preferredLanguage: 'te', budgetMin: 1000, budgetMax: 5000 },
    });
    assert(failures, prefs.status === 200 && prefs.body.data.preferredLanguage === 'te', 'crm_prefs');

    const comm = await api(
      baseUrl,
      'PUT',
      `${API_PREFIX}/customers/${customerId}/communication-preferences`,
      { token, body: { preferredCommunicationMethod: 'WHATSAPP', doNotContact: false } }
    );
    assert(
      failures,
      comm.status === 200 && comm.body.data.preferredCommunicationMethod === 'WHATSAPP',
      'crm_comm'
    );

    // Relationships
    const related = await api(baseUrl, 'POST', `${API_PREFIX}/customers`, {
      token,
      body: {
        firstName: 'Related',
        lastName: 'Person',
        primaryPhone: '9444400002',
        customerRef: `${REF_MARKER}-2`,
      },
    });
    const relatedId = related.body.data.id;

    const rel = await api(baseUrl, 'POST', `${API_PREFIX}/customers/${customerId}/relationships`, {
      token,
      body: {
        relationshipType: 'CO_OWNER',
        relatedCustomerId: relatedId,
        sharePercent: 25,
        allowMultiple: true,
      },
    });
    assert(failures, rel.status === 201 && rel.body.data.relationshipType === 'CO_OWNER', 'rel_add');
    const relationshipId = rel.body.data.id;

    const relUpd = await api(
      baseUrl,
      'PUT',
      `${API_PREFIX}/customers/${customerId}/relationships/${relationshipId}`,
      { token, body: { sharePercent: 30 } }
    );
    assert(failures, relUpd.status === 200 && Number(relUpd.body.data.sharePercent) === 30, 'rel_update');

    // Timeline / status history
    const timeline = await api(baseUrl, 'GET', `${API_PREFIX}/customers/${customerId}/timeline`, {
      token,
    });
    assert(failures, timeline.status === 200 && Array.isArray(timeline.body.data), 'timeline');
    assert(failures, timeline.body.data.length > 0, 'timeline_not_empty');
    assert(failures, Boolean(timeline.body.pagination), 'timeline_pagination');

    const history = await api(
      baseUrl,
      'GET',
      `${API_PREFIX}/customers/${customerId}/status-history`,
      { token }
    );
    assert(failures, history.status === 200 && Array.isArray(history.body.data), 'status_history');
    assert(failures, history.body.data.length > 0, 'status_history_not_empty');

    // Delete nested
    const noteDel = await api(
      baseUrl,
      'DELETE',
      `${API_PREFIX}/customers/${customerId}/notes/${noteId}`,
      { token }
    );
    assert(failures, noteDel.status === 200, 'crm_note_delete');

    const tagDel = await api(
      baseUrl,
      'DELETE',
      `${API_PREFIX}/customers/${customerId}/tags/${tagId}`,
      { token }
    );
    assert(failures, tagDel.status === 200, 'crm_tag_delete');

    const relDel = await api(
      baseUrl,
      'DELETE',
      `${API_PREFIX}/customers/${customerId}/relationships/${relationshipId}`,
      { token }
    );
    assert(failures, relDel.status === 200, 'rel_delete');

    // Patch status + reject/blacklist/archive/merge on other customers
    const rejectTarget = await api(baseUrl, 'POST', `${API_PREFIX}/customers`, {
      token,
      body: {
        firstName: 'Reject',
        lastName: 'Case',
        primaryPhone: '9444400003',
        customerRef: `${REF_MARKER}-3`,
      },
    });
    await api(baseUrl, 'POST', `${API_PREFIX}/customers/${rejectTarget.body.data.id}/profile-pending`, {
      token,
      body: {},
    });
    const rejected = await api(
      baseUrl,
      'POST',
      `${API_PREFIX}/customers/${rejectTarget.body.data.id}/reject`,
      { token, body: { reason: 'incomplete' } }
    );
    assert(failures, rejected.status === 200 && rejected.body.data.lifecycleStatus === 'REJECTED', 'lifecycle_reject');

    const bl = await api(baseUrl, 'POST', `${API_PREFIX}/customers`, {
      token,
      body: {
        firstName: 'Black',
        lastName: 'List',
        primaryPhone: '9444400004',
        customerRef: `${REF_MARKER}-4`,
      },
    });
    await api(baseUrl, 'PATCH', `${API_PREFIX}/customers/${bl.body.data.id}/status`, {
      token,
      body: { lifecycleStatus: 'ACTIVE', reason: 'force active', forceOverride: true },
    });
    const blacklisted = await api(baseUrl, 'POST', `${API_PREFIX}/customers/${bl.body.data.id}/blacklist`, {
      token,
      body: { reason: 'fraud' },
    });
    assert(
      failures,
      blacklisted.status === 200 && blacklisted.body.data.lifecycleStatus === 'BLACKLISTED',
      'lifecycle_blacklist'
    );

    const p1 = await api(baseUrl, 'POST', `${API_PREFIX}/customers`, {
      token,
      body: {
        firstName: 'Primary',
        lastName: 'Merge',
        primaryPhone: '9444400005',
        customerRef: `${REF_MARKER}-5`,
      },
    });
    const p2 = await api(baseUrl, 'POST', `${API_PREFIX}/customers`, {
      token,
      body: {
        firstName: 'Secondary',
        lastName: 'Merge',
        primaryPhone: '9444400006',
        customerRef: `${REF_MARKER}-6`,
      },
    });
    await api(baseUrl, 'PATCH', `${API_PREFIX}/customers/${p1.body.data.id}/status`, {
      token,
      body: { lifecycleStatus: 'ACTIVE', reason: 'force', forceOverride: true },
    });
    await api(baseUrl, 'PATCH', `${API_PREFIX}/customers/${p2.body.data.id}/status`, {
      token,
      body: { lifecycleStatus: 'ACTIVE', reason: 'force', forceOverride: true },
    });
    const merged = await api(baseUrl, 'POST', `${API_PREFIX}/customers/${p1.body.data.id}/merge`, {
      token,
      body: { mergedCustomerId: p2.body.data.id, reason: 'duplicate' },
    });
    assert(
      failures,
      merged.status === 200 && merged.body.data.mergedCustomer.lifecycleStatus === 'MERGED',
      'lifecycle_merge'
    );

    const archived = await api(baseUrl, 'POST', `${API_PREFIX}/customers/${relatedId}/archive`, {
      token,
      body: { reason: 'cleanup' },
    });
    assert(failures, archived.status === 200 && archived.body.data.lifecycleStatus === 'ARCHIVED', 'lifecycle_archive');

    // Soft delete primary path customer
    const deleted = await api(baseUrl, 'DELETE', `${API_PREFIX}/customers/${customerId}`, { token });
    assert(failures, deleted.status === 200, `delete_status:${deleted.status}`);
    assert(failures, Boolean(deleted.body.data?.deletedAt), 'delete_soft');

    // Upstream modules unaffected
    assert(failures, Boolean(Booking) && typeof Booking.findOne === 'function', 'upstream_booking');
    assert(failures, Boolean(Payment) && typeof Payment.findOne === 'function', 'upstream_payment');
    assert(
      failures,
      Boolean(Payment.associations?.booking) && Boolean(Booking.associations?.payments),
      'upstream_assoc'
    );

    // Legacy sales-crm still mounted
    const legacyUsers = await api(baseUrl, 'GET', '/api/v1/admin/users?limit=1', { token });
    assert(
      failures,
      legacyUsers.status === 200 || legacyUsers.status === 400 || legacyUsers.status === 403,
      `legacy_users_reachable:${legacyUsers.status}`
    );
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await cleanup();
  }

  if (failures.length) {
    console.error('CUSTOMER_M6_VERIFY_FAILED', failures);
    process.exitCode = 1;
  } else {
    console.log('CUSTOMER_M6_VERIFY_OK');
  }

  await sequelize.close();
}

main().catch(async (error) => {
  console.error('CUSTOMER_M6_VERIFY_ERROR', error);
  process.exitCode = 1;
  try { await sequelize.close(); } catch { /* ignore */ }
});
