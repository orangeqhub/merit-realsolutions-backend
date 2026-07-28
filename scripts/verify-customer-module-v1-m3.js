'use strict';

/**
 * Customer Module Milestone 3 — Lifecycle Engine verification.
 * Prints CUSTOMER_M3_VERIFY_OK on success.
 */
require('dotenv').config();

const {
  sequelize,
  Customer,
  CustomerKyc,
  CustomerTimeline,
  CustomerStatusHistory,
  Booking,
  Payment,
  User,
} = require('../models');
const { migrateCustomerModuleV1 } = require('../bootstrap/schemaPatches');
const customerLifecycleEngine = require('../services/customer/customerLifecycleEngine');
const {
  CustomerLifecycleError,
  InvalidLifecycleTransition,
  CustomerAlreadyActive,
  CustomerAlreadyMerged,
  CustomerBlacklisted,
  CustomerArchived,
  CustomerValidationError,
} = require('../services/customer/customerLifecycleErrors');
const {
  CUSTOMER_LIFECYCLE_TRANSITIONS,
  canTransition,
} = require('../services/customer/customerLifecycleTransitions');
const {
  assertProfileFields,
  assertEntityType,
  assertCustomerType,
  assertCreatePayload,
} = require('../services/customer/customerLifecycleValidators');
const {
  assertActivationPolicy,
  assertSuspensionPolicy,
  assertBlacklistPolicy,
  assertMergePolicy,
  assertArchivePolicy,
  assertRejectionPolicy,
} = require('../services/customer/customerLifecyclePolicies');

const PREFIX = 'CUS-M3-';

function assert(failures, condition, label) {
  if (!condition) failures.push(label);
}

async function expectReject(fn, code) {
  try {
    await fn();
    return `expected_reject:${code}`;
  } catch (error) {
    if (!(error instanceof CustomerLifecycleError)) {
      return `wrong_error_type:${code}:${error?.name}:${error?.message}`;
    }
    if (error.code !== code) return `wrong_code:${code}:got:${error.code}`;
    return null;
  }
}

async function cleanup() {
  const { Op } = require('sequelize');
  const rows = await Customer.findAll({
    where: {
      [Op.or]: [
        { customerNumber: { [Op.like]: `${PREFIX}%` } },
        { customerRef: { [Op.like]: '%M3-VERIFY%' } },
      ],
    },
    paranoid: false,
  });

  for (const customer of rows) {
    await CustomerKyc.destroy({ where: { customerId: customer.id }, force: true }).catch(() => undefined);
    await CustomerTimeline.destroy({ where: { customerId: customer.id }, force: true }).catch(() => undefined);
    await CustomerStatusHistory.destroy({ where: { customerId: customer.id }, force: true }).catch(() => undefined);
    await customer.destroy({ force: true }).catch(() => undefined);
  }
}

async function createVerifiedKyc(customerId, { status = 'VERIFIED' } = {}) {
  return CustomerKyc.create({
    customerId,
    idType: 'PAN',
    idNumber: `M3PAN${customerId}`,
    verificationStatus: status,
    verifiedBy: status === 'VERIFIED' ? 1 : null,
    verifiedAt: status === 'VERIFIED' ? new Date() : null,
    remarks: 'm3-verify',
    version: 1,
    metadata: { source: 'm3-verify' },
    attributes: {},
  });
}

async function main() {
  const failures = [];
  await sequelize.authenticate();
  await migrateCustomerModuleV1();
  await cleanup();

  // --- Matrix ---
  assert(failures, canTransition('CREATED', 'PROFILE_PENDING'), 'matrix_created_profile');
  assert(failures, canTransition('PROFILE_PENDING', 'KYC_PENDING'), 'matrix_profile_kyc');
  assert(failures, canTransition('KYC_PENDING', 'KYC_SUBMITTED'), 'matrix_kyc_submitted');
  assert(failures, canTransition('KYC_SUBMITTED', 'UNDER_REVIEW'), 'matrix_under_review');
  assert(failures, canTransition('UNDER_REVIEW', 'VERIFIED'), 'matrix_verified');
  assert(failures, canTransition('VERIFIED', 'ACTIVE'), 'matrix_active');
  assert(failures, canTransition('ACTIVE', 'SUSPENDED'), 'matrix_suspend');
  assert(failures, canTransition('SUSPENDED', 'ACTIVE'), 'matrix_unsuspend');
  assert(failures, canTransition('UNDER_REVIEW', 'REJECTED'), 'matrix_reject');
  assert(failures, canTransition('ACTIVE', 'BLACKLISTED'), 'matrix_blacklist');
  assert(failures, canTransition('ACTIVE', 'MERGED'), 'matrix_merged');
  assert(failures, canTransition('ACTIVE', 'ARCHIVED'), 'matrix_archived');
  assert(failures, !canTransition('ACTIVE', 'CREATED'), 'matrix_block_active_created');
  assert(failures, !canTransition('MERGED', 'ACTIVE'), 'matrix_merged_terminal');
  assert(failures, !canTransition('ARCHIVED', 'ACTIVE'), 'matrix_archived_terminal_no_force');
  assert(
    failures,
    canTransition('ARCHIVED', 'ACTIVE', { forceOverride: true }),
    'matrix_archived_force'
  );
  assert(
    failures,
    Boolean(CUSTOMER_LIFECYCLE_TRANSITIONS.CREATED)
      && CUSTOMER_LIFECYCLE_TRANSITIONS.MERGED.length === 0,
    'matrix_export'
  );

  // --- Error classes ---
  assert(failures, new InvalidLifecycleTransition('A', 'B') instanceof CustomerLifecycleError, 'err_invalid_transition');
  assert(failures, new CustomerAlreadyActive('x') instanceof CustomerLifecycleError, 'err_already_active');
  assert(failures, new CustomerAlreadyMerged('x') instanceof CustomerLifecycleError, 'err_already_merged');
  assert(failures, new CustomerBlacklisted('x') instanceof CustomerLifecycleError, 'err_blacklisted');
  assert(failures, new CustomerArchived('x') instanceof CustomerLifecycleError, 'err_archived');
  assert(failures, new CustomerValidationError('y') instanceof CustomerLifecycleError, 'err_validation');

  // --- Validators ---
  try {
    assertCreatePayload({});
    failures.push('validator_create_empty_should_fail');
  } catch (error) {
    assert(failures, error instanceof CustomerValidationError, 'validator_create_empty_type');
  }

  const createData = assertCreatePayload({
    firstName: 'M3',
    lastName: 'Buyer',
    primaryPhone: '9000000001',
    customerType: 'BUYER',
    entityType: 'INDIVIDUAL',
  });
  assert(failures, createData.displayName === 'M3 Buyer', 'validator_display_name');
  assert(failures, assertEntityType('ORGANIZATION') === 'ORGANIZATION', 'validator_entity');
  assert(failures, assertCustomerType('investor') === 'INVESTOR', 'validator_type');

  // --- Happy path ---
  const created = await customerLifecycleEngine.createCustomer({
    firstName: 'Lifecycle',
    lastName: 'Path',
    primaryPhone: '9000000011',
    primaryEmail: 'm3path@example.com',
    customerType: 'BUYER',
    entityType: 'INDIVIDUAL',
    customerNumber: `${PREFIX}000001`,
    customerRef: 'CUS-REF-M3-VERIFY-1',
  }, { actorUserId: 1 });

  assert(failures, created.toStatus === 'CREATED', `create_status:${created.toStatus}`);
  assert(failures, created.version === 1, `create_version:${created.version}`);
  assert(failures, created.customer.lifecycleStatus === 'CREATED', 'create_customer_status');
  const customerId = created.customer.id;

  assertProfileFields(created.customer);

  const profile = await customerLifecycleEngine.markProfilePending(customerId, { actorUserId: 1 });
  assert(failures, profile.toStatus === 'PROFILE_PENDING', 'profile_pending');
  assert(failures, profile.version === 2, `profile_version:${profile.version}`);
  assert(failures, profile.fromStatus === 'CREATED', 'profile_from');

  const kycPending = await customerLifecycleEngine.markKycPending(customerId, { actorUserId: 1 });
  assert(failures, kycPending.toStatus === 'KYC_PENDING', 'kyc_pending');
  assert(failures, kycPending.version === 3, `kyc_pending_version:${kycPending.version}`);

  await createVerifiedKyc(customerId, { status: 'SUBMITTED' });

  const submitted = await customerLifecycleEngine.submitKyc(customerId, { actorUserId: 1 });
  assert(failures, submitted.toStatus === 'KYC_SUBMITTED', 'kyc_submitted');
  assert(failures, submitted.version === 4, `submitted_version:${submitted.version}`);

  const review = await customerLifecycleEngine.startReview(customerId, { actorUserId: 1 });
  assert(failures, review.toStatus === 'UNDER_REVIEW', 'under_review');
  assert(failures, review.version === 5, `review_version:${review.version}`);

  const kycRow = await CustomerKyc.findOne({ where: { customerId } });
  await kycRow.update({ verificationStatus: 'VERIFIED', verifiedAt: new Date(), verifiedBy: 1 });

  const verified = await customerLifecycleEngine.verify(customerId, { actorUserId: 1 });
  assert(failures, verified.toStatus === 'VERIFIED', 'verified');
  assert(failures, verified.version === 6, `verified_version:${verified.version}`);
  assert(failures, Boolean(verified.customer.approvedAt), 'verified_approved_at');

  const activated = await customerLifecycleEngine.activate(customerId, { actorUserId: 1 });
  assert(failures, activated.toStatus === 'ACTIVE', 'activated');
  assert(failures, activated.version === 7, `active_version:${activated.version}`);
  assert(
    failures,
    Boolean(activated.customer.metadata?.lastTransition),
    'transition_metadata_recorded'
  );

  // No timeline / status history in M3
  const timelineCount = await CustomerTimeline.count({ where: { customerId } });
  const historyCount = await CustomerStatusHistory.count({ where: { customerId } });
  assert(failures, timelineCount === 0, `no_timeline_yet:${timelineCount}`);
  assert(failures, historyCount === 0, `no_status_history_yet:${historyCount}`);

  // --- Invalid transitions ---
  let fail = await expectReject(
    () => customerLifecycleEngine.transition(customerId, 'CREATED'),
    'INVALID_LIFECYCLE_TRANSITION'
  );
  if (fail) failures.push(fail);

  fail = await expectReject(
    () => customerLifecycleEngine.activate(customerId),
    'CUSTOMER_ALREADY_ACTIVE'
  );
  if (fail) failures.push(fail);

  // --- Admin: suspend / unsuspend ---
  const suspended = await customerLifecycleEngine.suspend(customerId, {
    actorUserId: 1,
    reason: 'temp hold',
  });
  assert(failures, suspended.toStatus === 'SUSPENDED', 'suspended');
  assert(failures, suspended.version === 8, `suspend_version:${suspended.version}`);

  const unsuspended = await customerLifecycleEngine.unsuspend(customerId, {
    actorUserId: 1,
    reason: 'cleared',
  });
  assert(failures, unsuspended.toStatus === 'ACTIVE', 'unsuspended');
  assert(failures, unsuspended.version === 9, `unsuspend_version:${unsuspended.version}`);

  // --- Reject path ---
  const rejectCreate = await customerLifecycleEngine.createCustomer({
    firstName: 'Reject',
    lastName: 'Case',
    primaryPhone: '9000000022',
    customerNumber: `${PREFIX}000002`,
    customerRef: 'CUS-REF-M3-VERIFY-2',
  });
  await customerLifecycleEngine.markProfilePending(rejectCreate.customer.id);
  const rejected = await customerLifecycleEngine.reject(rejectCreate.customer.id, {
    actorUserId: 1,
    reason: 'incomplete docs',
  });
  assert(failures, rejected.toStatus === 'REJECTED', 'rejected');

  fail = await expectReject(
    () => customerLifecycleEngine.reject(rejectCreate.customer.id, { reason: 'again' }),
    'CUSTOMER_REJECTION_NOT_ELIGIBLE'
  );
  if (fail) failures.push(fail);

  // --- Blacklist / archive / merge ---
  const primary = await customerLifecycleEngine.createCustomer({
    firstName: 'Primary',
    lastName: 'Merge',
    primaryPhone: '9000000033',
    customerNumber: `${PREFIX}000003`,
    customerRef: 'CUS-REF-M3-VERIFY-3',
  });
  const secondary = await customerLifecycleEngine.createCustomer({
    firstName: 'Secondary',
    lastName: 'Merge',
    primaryPhone: '9000000044',
    customerNumber: `${PREFIX}000004`,
    customerRef: 'CUS-REF-M3-VERIFY-4',
  });

  // Force to ACTIVE for merge test
  await customerLifecycleEngine.transition(primary.customer.id, 'ACTIVE', {
    forceOverride: true,
    reason: 'm3 force active primary',
    actorUserId: 1,
  });
  await customerLifecycleEngine.transition(secondary.customer.id, 'ACTIVE', {
    forceOverride: true,
    reason: 'm3 force active secondary',
    actorUserId: 1,
  });

  const merged = await customerLifecycleEngine.mergeCustomers(
    primary.customer.id,
    secondary.customer.id,
    { actorUserId: 1, reason: 'duplicate profile' }
  );
  assert(failures, merged.toStatus === 'MERGED', 'merge_status');
  assert(failures, merged.mergedCustomer.lifecycleStatus === 'MERGED', 'merge_secondary');
  assert(failures, merged.primaryCustomer.lifecycleStatus === 'ACTIVE', 'merge_primary_active');

  fail = await expectReject(
    () => customerLifecycleEngine.activate(secondary.customer.id),
    'CUSTOMER_ALREADY_MERGED'
  );
  if (fail) failures.push(fail);

  const blacklistTarget = await customerLifecycleEngine.createCustomer({
    firstName: 'Black',
    lastName: 'List',
    primaryPhone: '9000000055',
    customerNumber: `${PREFIX}000005`,
    customerRef: 'CUS-REF-M3-VERIFY-5',
  });
  await customerLifecycleEngine.transition(blacklistTarget.customer.id, 'ACTIVE', {
    forceOverride: true,
    reason: 'm3 force active blacklist target',
  });
  const blacklisted = await customerLifecycleEngine.blacklist(blacklistTarget.customer.id, {
    actorUserId: 1,
    reason: 'fraud',
  });
  assert(failures, blacklisted.toStatus === 'BLACKLISTED', 'blacklisted');

  fail = await expectReject(
    () => customerLifecycleEngine.activate(blacklistTarget.customer.id),
    'CUSTOMER_BLACKLISTED'
  );
  if (fail) failures.push(fail);

  const archiveTarget = await customerLifecycleEngine.createCustomer({
    firstName: 'Archive',
    lastName: 'Case',
    primaryPhone: '9000000066',
    customerNumber: `${PREFIX}000006`,
    customerRef: 'CUS-REF-M3-VERIFY-6',
  });
  const archived = await customerLifecycleEngine.archive(archiveTarget.customer.id, {
    actorUserId: 1,
    reason: 'inactive lead',
  });
  assert(failures, archived.toStatus === 'ARCHIVED', 'archived');

  fail = await expectReject(
    () => customerLifecycleEngine.activate(archiveTarget.customer.id),
    'CUSTOMER_ARCHIVED'
  );
  if (fail) failures.push(fail);

  // --- Policies smoke (direct) ---
  try {
    assertActivationPolicy({ lifecycleStatus: 'CREATED', customerNumber: 'x' });
    failures.push('policy_activation_should_fail');
  } catch (error) {
    assert(failures, error.code === 'CUSTOMER_ACTIVATION_NOT_ELIGIBLE', 'policy_activation');
  }
  try {
    assertSuspensionPolicy({ lifecycleStatus: 'ACTIVE', customerNumber: 'x' }, { reason: null });
    failures.push('policy_suspend_reason_should_fail');
  } catch (error) {
    assert(failures, error instanceof CustomerValidationError, 'policy_suspend_reason');
  }
  try {
    assertBlacklistPolicy({ lifecycleStatus: 'CREATED', customerNumber: 'x' }, { reason: 'x' });
    failures.push('policy_blacklist_should_fail');
  } catch (error) {
    assert(failures, error.code === 'CUSTOMER_BLACKLIST_NOT_ELIGIBLE', 'policy_blacklist');
  }
  try {
    assertArchivePolicy({ lifecycleStatus: 'MERGED', customerNumber: 'x' }, { reason: 'x' });
    failures.push('policy_archive_merged_should_fail');
  } catch (error) {
    assert(failures, error instanceof CustomerAlreadyMerged, 'policy_archive_merged');
  }
  try {
    assertMergePolicy(
      { id: 1, lifecycleStatus: 'ACTIVE', customerNumber: 'a' },
      { id: 1, lifecycleStatus: 'ACTIVE', customerNumber: 'a' },
      { reason: 'x' }
    );
    failures.push('policy_merge_self_should_fail');
  } catch (error) {
    assert(failures, error.code === 'CUSTOMER_MERGE_NOT_ELIGIBLE', 'policy_merge_self');
  }
  try {
    assertRejectionPolicy({ lifecycleStatus: 'ACTIVE', customerNumber: 'x' }, { reason: 'x' });
    failures.push('policy_reject_active_should_fail');
  } catch (error) {
    assert(failures, error.code === 'CUSTOMER_REJECTION_NOT_ELIGIBLE', 'policy_reject_active');
  }

  // KYC prerequisite rejection
  const kycGate = await customerLifecycleEngine.createCustomer({
    firstName: 'Kyc',
    lastName: 'Gate',
    primaryPhone: '9000000077',
    customerNumber: `${PREFIX}000007`,
    customerRef: 'CUS-REF-M3-VERIFY-7',
  });
  await customerLifecycleEngine.markProfilePending(kycGate.customer.id);
  await customerLifecycleEngine.markKycPending(kycGate.customer.id);
  fail = await expectReject(
    () => customerLifecycleEngine.submitKyc(kycGate.customer.id),
    'CUSTOMER_VALIDATION_ERROR'
  );
  if (fail) failures.push(fail);

  // --- Upstream unaffected ---
  assert(failures, Boolean(Booking) && typeof Booking.findOne === 'function', 'upstream_booking');
  assert(failures, Boolean(Payment) && typeof Payment.findOne === 'function', 'upstream_payment');
  assert(failures, Boolean(User) && typeof User.findOne === 'function', 'upstream_user');
  assert(
    failures,
    Boolean(Payment.associations?.booking) && Boolean(Booking.associations?.payments),
    'upstream_assoc_intact'
  );

  await cleanup();

  if (failures.length) {
    console.error('CUSTOMER_M3_VERIFY_FAILED', failures);
    process.exitCode = 1;
  } else {
    console.log('CUSTOMER_M3_VERIFY_OK');
  }

  await sequelize.close();
}

main().catch(async (error) => {
  console.error('CUSTOMER_M3_VERIFY_ERROR', error);
  process.exitCode = 1;
  try { await sequelize.close(); } catch { /* ignore */ }
});
