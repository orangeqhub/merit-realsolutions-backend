'use strict';

/**
 * Customer Module Milestone 5 — Runtime Integration verification.
 * Prints CUSTOMER_M5_VERIFY_OK on success.
 */
require('dotenv').config();

const fs = require('fs');
const path = require('path');
const { Op } = require('sequelize');
const {
  sequelize,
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
  User,
} = require('../models');
const { migrateCustomerModuleV1 } = require('../bootstrap/schemaPatches');
const customerRuntime = require('../services/customer/customerRuntime');
const legacyCustomerFacade = require('../services/customer/legacyCustomerFacade');
const customerLifecycleEngine = require('../services/customer/customerLifecycleEngine');
const { CUSTOMER_TIMELINE_EVENTS } = require('../constants/customerModule');

const PREFIX = 'CUS-M5-';

function assert(failures, condition, label) {
  if (!condition) failures.push(label);
}

async function cleanup() {
  const rows = await Customer.findAll({
    where: {
      [Op.or]: [
        { customerNumber: { [Op.like]: `${PREFIX}%` } },
        { customerRef: { [Op.like]: '%M5-VERIFY%' } },
      ],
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

async function main() {
  const failures = [];
  await sequelize.authenticate();
  await migrateCustomerModuleV1();
  await cleanup();

  // --- Facade / runtime files exist ---
  const runtimePath = path.join(__dirname, '../services/customer/customerRuntime.js');
  const facadePath = path.join(__dirname, '../services/customer/legacyCustomerFacade.js');
  assert(failures, fs.existsSync(runtimePath), 'runtime_file');
  assert(failures, fs.existsSync(facadePath), 'facade_file');
  assert(failures, typeof customerRuntime.createCustomer === 'function', 'runtime_create');
  assert(failures, typeof customerRuntime.addNote === 'function', 'runtime_note');
  assert(failures, typeof legacyCustomerFacade.afterLegacyCustomerCreated === 'function', 'facade_created');

  // Sales / website facades reference legacyCustomerFacade
  const salesSrc = fs.readFileSync(
    path.join(__dirname, '../services/salesCustomerService.js'),
    'utf8'
  );
  const websiteSrc = fs.readFileSync(
    path.join(__dirname, '../services/websiteCustomerService.js'),
    'utf8'
  );
  const crmSrc = fs.readFileSync(
    path.join(__dirname, '../services/salesCrmService.js'),
    'utf8'
  );
  assert(failures, salesSrc.includes('legacyCustomerFacade'), 'sales_facade_wired');
  assert(failures, websiteSrc.includes('legacyCustomerFacade'), 'website_facade_wired');
  assert(failures, crmSrc.includes('legacyCustomerFacade'), 'crm_facade_wired');

  // --- Runtime orchestration + timeline + status history ---
  const created = await customerRuntime.createCustomer({
    firstName: 'Runtime',
    lastName: 'Path',
    primaryPhone: '9222200001',
    primaryEmail: 'm5path@example.com',
    customerNumber: `${PREFIX}000001`,
    customerRef: 'CUS-REF-M5-VERIFY-1',
  }, { actorUserId: 1 });

  assert(failures, created.toStatus === 'CREATED', 'rt_create_status');
  const customerId = created.customer.id;

  let timeline = await CustomerTimeline.findAll({
    where: { customerId },
    order: [['id', 'ASC']],
  });
  assert(failures, timeline.length >= 1, 'rt_timeline_created');
  assert(
    failures,
    timeline.some((t) => t.eventType === CUSTOMER_TIMELINE_EVENTS.CUSTOMER_CREATED),
    'rt_timeline_event_created'
  );

  let history = await CustomerStatusHistory.findAll({
    where: { customerId },
    order: [['id', 'ASC']],
  });
  assert(failures, history.length >= 1, 'rt_status_history_created');
  assert(failures, history[0].toStatus === 'CREATED', 'rt_history_to_created');
  assert(failures, history[0].fromStatus == null, 'rt_history_from_null');

  await customerRuntime.markProfilePending(customerId, { actorUserId: 1 });
  await customerRuntime.markKycPending(customerId, { actorUserId: 1 });

  await CustomerKyc.create({
    customerId,
    idType: 'PAN',
    idNumber: 'M5PAN001',
    verificationStatus: 'SUBMITTED',
    version: 1,
    metadata: {},
    attributes: {},
  });

  await customerRuntime.submitKyc(customerId, { actorUserId: 1 });
  await customerRuntime.startReview(customerId, { actorUserId: 1 });

  const kyc = await CustomerKyc.findOne({ where: { customerId } });
  await kyc.update({ verificationStatus: 'VERIFIED', verifiedAt: new Date(), verifiedBy: 1 });

  await customerRuntime.verify(customerId, { actorUserId: 1 });
  await customerRuntime.activate(customerId, { actorUserId: 1 });

  history = await CustomerStatusHistory.findAll({
    where: { customerId },
    order: [['id', 'ASC']],
  });
  const statuses = history.map((h) => h.toStatus);
  for (const expected of [
    'CREATED',
    'PROFILE_PENDING',
    'KYC_PENDING',
    'KYC_SUBMITTED',
    'UNDER_REVIEW',
    'VERIFIED',
    'ACTIVE',
  ]) {
    assert(failures, statuses.includes(expected), `rt_history_has_${expected}`);
  }

  timeline = await CustomerTimeline.findAll({ where: { customerId } });
  const events = timeline.map((t) => t.eventType);
  assert(failures, events.includes(CUSTOMER_TIMELINE_EVENTS.ACTIVATED), 'rt_event_activated');
  assert(failures, events.includes(CUSTOMER_TIMELINE_EVENTS.KYC_SUBMITTED), 'rt_event_kyc');
  assert(failures, events.includes(CUSTOMER_TIMELINE_EVENTS.REVIEW_STARTED), 'rt_event_review');

  // CRM timeline events
  await customerRuntime.addNote(customerId, { body: 'M5 note' }, { actorUserId: 1 });
  await customerRuntime.addTag(customerId, 'M5Tag', { actorUserId: 1 });
  await customerRuntime.updatePreferences(customerId, {
    preferredLanguage: 'te',
    budgetMin: 100,
    budgetMax: 200,
  }, { actorUserId: 1 });
  await customerRuntime.updateCommunicationPreferences(customerId, {
    preferredCommunicationMethod: 'CALL',
  }, { actorUserId: 1 });
  await customerRuntime.removeTag(customerId, 'M5Tag', { actorUserId: 1 });

  const note = await CustomerNote.findOne({ where: { customerId } });
  await customerRuntime.archiveNote(note.id, { actorUserId: 1, reason: 'done' });

  // Relationship timeline
  const related = await customerRuntime.createCustomer({
    firstName: 'Related',
    lastName: 'Person',
    primaryPhone: '9222200002',
    customerNumber: `${PREFIX}000002`,
    customerRef: 'CUS-REF-M5-VERIFY-2',
  }, { actorUserId: 1 });

  const rel = await customerRuntime.assignNominee(customerId, {
    relatedCustomerId: related.customer.id,
  }, { actorUserId: 1 });
  await customerRuntime.removeRelationship(rel.relationship.id, {
    actorUserId: 1,
    reason: 'changed',
    force: true,
  });

  timeline = await CustomerTimeline.findAll({ where: { customerId } });
  const eventSet = new Set(timeline.map((t) => t.eventType));
  for (const ev of [
    CUSTOMER_TIMELINE_EVENTS.NOTE_ADDED,
    CUSTOMER_TIMELINE_EVENTS.NOTE_ARCHIVED,
    CUSTOMER_TIMELINE_EVENTS.TAG_ADDED,
    CUSTOMER_TIMELINE_EVENTS.TAG_REMOVED,
    CUSTOMER_TIMELINE_EVENTS.PREFERENCE_UPDATED,
    CUSTOMER_TIMELINE_EVENTS.COMMUNICATION_PREFERENCE_UPDATED,
    CUSTOMER_TIMELINE_EVENTS.RELATIONSHIP_ADDED,
    CUSTOMER_TIMELINE_EVENTS.RELATIONSHIP_REMOVED,
  ]) {
    assert(failures, eventSet.has(ev), `rt_event_${ev}`);
  }

  // Suspend / unsuspend / reject / blacklist / archive / merge coverage (separate customers)
  await customerRuntime.suspend(customerId, { actorUserId: 1, reason: 'hold' });
  await customerRuntime.unsuspend(customerId, { actorUserId: 1, reason: 'cleared' });

  const rejectTarget = await customerRuntime.createCustomer({
    firstName: 'Reject',
    lastName: 'Me',
    primaryPhone: '9222200003',
    customerNumber: `${PREFIX}000003`,
    customerRef: 'CUS-REF-M5-VERIFY-3',
  });
  await customerRuntime.markProfilePending(rejectTarget.customer.id);
  await customerRuntime.reject(rejectTarget.customer.id, {
    actorUserId: 1,
    reason: 'incomplete',
  });

  const bl = await customerRuntime.createCustomer({
    firstName: 'Black',
    lastName: 'List',
    primaryPhone: '9222200004',
    customerNumber: `${PREFIX}000004`,
    customerRef: 'CUS-REF-M5-VERIFY-4',
  });
  await customerRuntime.transition(bl.customer.id, 'ACTIVE', {
    forceOverride: true,
    reason: 'force active',
    actorUserId: 1,
  });
  await customerRuntime.blacklist(bl.customer.id, { actorUserId: 1, reason: 'fraud' });

  const ar = await customerRuntime.createCustomer({
    firstName: 'Arch',
    lastName: 'Ive',
    primaryPhone: '9222200005',
    customerNumber: `${PREFIX}000005`,
    customerRef: 'CUS-REF-M5-VERIFY-5',
  });
  await customerRuntime.archive(ar.customer.id, { actorUserId: 1, reason: 'stale' });

  const p1 = await customerRuntime.createCustomer({
    firstName: 'Prim',
    lastName: 'Merge',
    primaryPhone: '9222200006',
    customerNumber: `${PREFIX}000006`,
    customerRef: 'CUS-REF-M5-VERIFY-6',
  });
  const p2 = await customerRuntime.createCustomer({
    firstName: 'Sec',
    lastName: 'Merge',
    primaryPhone: '9222200007',
    customerNumber: `${PREFIX}000007`,
    customerRef: 'CUS-REF-M5-VERIFY-7',
  });
  await customerRuntime.transition(p1.customer.id, 'ACTIVE', {
    forceOverride: true,
    reason: 'force',
    actorUserId: 1,
  });
  await customerRuntime.transition(p2.customer.id, 'ACTIVE', {
    forceOverride: true,
    reason: 'force',
    actorUserId: 1,
  });
  await customerRuntime.mergeCustomers(p1.customer.id, p2.customer.id, {
    actorUserId: 1,
    reason: 'dup',
  });

  const mergeHistory = await CustomerStatusHistory.findOne({
    where: { customerId: p2.customer.id, toStatus: 'MERGED' },
  });
  assert(failures, Boolean(mergeHistory), 'rt_merge_history');
  const mergeTimeline = await CustomerTimeline.findOne({
    where: {
      customerId: p2.customer.id,
      eventType: CUSTOMER_TIMELINE_EVENTS.CUSTOMER_MERGED,
    },
  });
  assert(failures, Boolean(mergeTimeline), 'rt_merge_timeline');

  // Profile update timeline
  await customerRuntime.updateProfile(customerId, {
    lastName: 'Updated',
    reason: 'name fix',
  }, { actorUserId: 1 });
  const profileEvt = await CustomerTimeline.findOne({
    where: {
      customerId,
      eventType: CUSTOMER_TIMELINE_EVENTS.PROFILE_UPDATED,
    },
  });
  assert(failures, Boolean(profileEvt), 'rt_profile_timeline');

  // --- Transaction rollback ---
  const beforeCount = await Customer.count({
    where: { customerNumber: { [Op.like]: `${PREFIX}RB%` } },
    paranoid: false,
  });
  let rolledBack = false;
  let rollbackError = null;
  try {
    await sequelize.transaction(async (transaction) => {
      const midResult = await customerRuntime.createCustomer({
        firstName: 'Rollback',
        lastName: 'Test',
        primaryPhone: '9222200099',
        customerNumber: `${PREFIX}RB001`,
        customerRef: 'CUS-REF-M5-VERIFY-RB',
      }, { actorUserId: 1, transaction });

      assert(failures, Boolean(midResult.customer?.id), 'rollback_mid_customer');

      const midTimeline = await CustomerTimeline.count({
        where: { customerId: midResult.customer.id },
        transaction,
      });
      assert(failures, midTimeline >= 1, 'rollback_mid_timeline');

      const midHistory = await CustomerStatusHistory.count({
        where: { customerId: midResult.customer.id },
        transaction,
      });
      assert(failures, midHistory >= 1, 'rollback_mid_history');

      throw new Error('FORCE_ROLLBACK_M5');
    });
  } catch (error) {
    rollbackError = error;
    rolledBack = /FORCE_ROLLBACK_M5/.test(error.message);
  }
  assert(failures, rolledBack, `rollback_threw:${rollbackError?.message || 'none'}`);

  const afterCustomer = await Customer.findOne({
    where: { customerNumber: `${PREFIX}RB001` },
    paranoid: false,
  });
  assert(failures, afterCustomer == null, 'rollback_customer_gone');
  const afterCount = await Customer.count({
    where: { customerNumber: { [Op.like]: `${PREFIX}RB%` } },
    paranoid: false,
  });
  assert(failures, afterCount === beforeCount, 'rollback_count_stable');

  // --- Legacy facade compatibility ---
  const fakeUser = {
    id: 900001,
    name: 'Legacy Buyer Facade',
    mobile: '9333300001',
    email: 'legacy-m5@example.com',
    customerType: 'BUYER',
    customerNotes: 'from facade',
    createdBy: 1,
    createdByRole: 'ADMIN',
  };

  // Use a high synthetic userId that won't collide with real FKs (no FK enforced)
  const legacy = await legacyCustomerFacade.afterLegacyCustomerCreated(fakeUser, {
    actorUserId: 1,
    customerType: 'BUYER',
    notes: 'from facade',
    throwOnError: true,
  });
  assert(failures, legacy.ok === true, 'legacy_ok');
  assert(failures, Boolean(legacy.customer?.id), 'legacy_customer');
  assert(failures, Number(legacy.customer.userId) === 900001, 'legacy_user_link');

  const legacyAgain = await legacyCustomerFacade.afterLegacyCustomerCreated(fakeUser, {
    actorUserId: 1,
    throwOnError: true,
  });
  assert(failures, legacyAgain.created === false, 'legacy_idempotent');

  // Cleanup synthetic legacy customer
  if (legacy.customer?.id) {
    await CustomerTimeline.destroy({ where: { customerId: legacy.customer.id }, force: true });
    await CustomerStatusHistory.destroy({ where: { customerId: legacy.customer.id }, force: true });
    await CustomerNote.destroy({ where: { customerId: legacy.customer.id }, force: true });
    await Customer.destroy({ where: { id: legacy.customer.id }, force: true });
  }

  // Engines still callable directly (BC) but runtime is preferred path
  assert(
    failures,
    typeof customerLifecycleEngine.createCustomer === 'function',
    'engine_still_exported'
  );

  // --- Upstream unaffected ---
  assert(failures, Boolean(Booking) && typeof Booking.findOne === 'function', 'upstream_booking');
  assert(failures, Boolean(Payment) && typeof Payment.findOne === 'function', 'upstream_payment');
  assert(failures, Boolean(User) && typeof User.findOne === 'function', 'upstream_user');
  assert(
    failures,
    Boolean(Payment.associations?.booking) && Boolean(Booking.associations?.payments),
    'upstream_assoc'
  );

  await cleanup();

  if (failures.length) {
    console.error('CUSTOMER_M5_VERIFY_FAILED', failures);
    process.exitCode = 1;
  } else {
    console.log('CUSTOMER_M5_VERIFY_OK');
  }

  await sequelize.close();
}

main().catch(async (error) => {
  console.error('CUSTOMER_M5_VERIFY_ERROR', error);
  process.exitCode = 1;
  try { await sequelize.close(); } catch { /* ignore */ }
});
