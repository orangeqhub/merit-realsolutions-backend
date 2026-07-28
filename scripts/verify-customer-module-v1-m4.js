'use strict';

/**
 * Customer Module Milestone 4 — CRM & Relationship Engine verification.
 * Prints CUSTOMER_M4_VERIFY_OK on success.
 */
require('dotenv').config();

const { Op } = require('sequelize');
const {
  sequelize,
  Customer,
  CustomerNote,
  CustomerTag,
  CustomerPreference,
  CustomerCommunicationPreference,
  CustomerRelationship,
  CustomerTimeline,
  CustomerStatusHistory,
  CustomerKyc,
  Booking,
  Payment,
  User,
} = require('../models');
const { migrateCustomerModuleV1 } = require('../bootstrap/schemaPatches');
const customerLifecycleEngine = require('../services/customer/customerLifecycleEngine');
const customerCrmEngine = require('../services/customer/customerCrmEngine');
const customerRelationshipEngine = require('../services/customer/customerRelationshipEngine');
const {
  CustomerCrmError,
  DuplicateRelationshipError,
  InvalidRelationshipError,
  DuplicateTagError,
  CustomerNoteError,
  CustomerPreferenceError,
} = require('../services/customer/customerCrmErrors');
const {
  assertNotePayload,
  assertTagName,
  assertPreferencePayload,
  assertCommunicationPreferencePayload,
} = require('../services/customer/customerCrmValidators');
const {
  assertRelationshipPayload,
} = require('../services/customer/customerRelationshipValidators');
const {
  assertTagLimit,
  DEFAULT_MAX_TAGS,
} = require('../services/customer/customerCrmPolicies');
const {
  UNIQUE_RELATIONSHIP_TYPES,
  assertRelationshipUniqueness,
} = require('../services/customer/customerRelationshipPolicies');

const PREFIX = 'CUS-M4-';

function assert(failures, condition, label) {
  if (!condition) failures.push(label);
}

async function expectReject(fn, code) {
  try {
    await fn();
    return `expected_reject:${code}`;
  } catch (error) {
    if (!(error instanceof CustomerCrmError)) {
      return `wrong_error_type:${code}:${error?.name}:${error?.message}`;
    }
    if (error.code !== code) return `wrong_code:${code}:got:${error.code}`;
    return null;
  }
}

async function cleanup() {
  const rows = await Customer.findAll({
    where: {
      [Op.or]: [
        { customerNumber: { [Op.like]: `${PREFIX}%` } },
        { customerRef: { [Op.like]: '%M4-VERIFY%' } },
      ],
    },
    paranoid: false,
  });

  for (const customer of rows) {
    const id = customer.id;
    await CustomerNote.destroy({ where: { customerId: id }, force: true }).catch(() => undefined);
    await CustomerTag.destroy({ where: { customerId: id }, force: true }).catch(() => undefined);
    await CustomerPreference.destroy({ where: { customerId: id }, force: true }).catch(() => undefined);
    await CustomerCommunicationPreference.destroy({ where: { customerId: id }, force: true }).catch(() => undefined);
    await CustomerRelationship.destroy({ where: { customerId: id }, force: true }).catch(() => undefined);
    await CustomerRelationship.destroy({ where: { relatedCustomerId: id }, force: true }).catch(() => undefined);
    await CustomerTimeline.destroy({ where: { customerId: id }, force: true }).catch(() => undefined);
    await CustomerStatusHistory.destroy({ where: { customerId: id }, force: true }).catch(() => undefined);
    await CustomerKyc.destroy({ where: { customerId: id }, force: true }).catch(() => undefined);
    await customer.destroy({ force: true }).catch(() => undefined);
  }
}

async function makeCustomer(suffix, overrides = {}) {
  const created = await customerLifecycleEngine.createCustomer({
    firstName: 'M4',
    lastName: `Cust${suffix}`,
    primaryPhone: `9111100${suffix}`,
    primaryEmail: `m4${suffix}@example.com`,
    customerNumber: `${PREFIX}${suffix}`,
    customerRef: `CUS-REF-M4-VERIFY-${suffix}`,
    ...overrides,
  }, { actorUserId: 1 });
  return created.customer;
}

async function main() {
  const failures = [];
  await sequelize.authenticate();
  await migrateCustomerModuleV1();
  await cleanup();

  // --- Error classes ---
  assert(failures, new DuplicateRelationshipError('NOMINEE', 1) instanceof CustomerCrmError, 'err_dup_rel');
  assert(failures, new InvalidRelationshipError('x') instanceof CustomerCrmError, 'err_invalid_rel');
  assert(failures, new DuplicateTagError('vip', 1) instanceof CustomerCrmError, 'err_dup_tag');
  assert(failures, new CustomerNoteError('x') instanceof CustomerCrmError, 'err_note');
  assert(failures, new CustomerPreferenceError('x') instanceof CustomerCrmError, 'err_pref');

  // --- Validators ---
  try {
    assertNotePayload({});
    failures.push('validator_note_empty');
  } catch (error) {
    assert(failures, error instanceof CustomerNoteError, 'validator_note_type');
  }
  const noteData = assertNotePayload({ body: 'Hello CRM', noteType: 'follow_up' });
  assert(failures, noteData.noteType === 'FOLLOW_UP', 'validator_note_type_norm');
  assert(failures, assertTagName('  Hot Lead ') === 'Hot Lead', 'validator_tag');
  try {
    assertPreferencePayload({ budgetMin: 'x' });
    failures.push('validator_pref_bad_budget');
  } catch (error) {
    assert(failures, error instanceof CustomerPreferenceError, 'validator_pref_type');
  }
  const comm = assertCommunicationPreferencePayload({ preferredCommunicationMethod: 'whatsapp' });
  assert(failures, comm.preferredCommunicationMethod === 'WHATSAPP', 'validator_comm');

  try {
    assertRelationshipPayload({ relationshipType: 'NOMINEE' });
    failures.push('validator_rel_missing_target');
  } catch (error) {
    assert(failures, error instanceof InvalidRelationshipError, 'validator_rel_type');
  }
  const relData = assertRelationshipPayload({
    relationshipType: 'nominee',
    relatedDisplayName: 'Spouse Name',
    relatedPhone: '999',
  });
  assert(failures, relData.relationshipType === 'NOMINEE', 'validator_rel_norm');

  // --- Policies ---
  assert(failures, UNIQUE_RELATIONSHIP_TYPES.includes('NOMINEE'), 'policy_unique_nominee');
  try {
    assertTagLimit(DEFAULT_MAX_TAGS, { adding: 1, maxTags: DEFAULT_MAX_TAGS, customerId: 1 });
    failures.push('policy_tag_limit_should_fail');
  } catch (error) {
    assert(failures, error.code === 'CUSTOMER_TAG_LIMIT_EXCEEDED', 'policy_tag_limit');
  }
  try {
    assertRelationshipUniqueness({
      customerId: 1,
      relationshipType: 'NOMINEE',
      existingActive: [{ id: 9, relationshipType: 'NOMINEE' }],
    });
    failures.push('policy_rel_unique_should_fail');
  } catch (error) {
    assert(failures, error instanceof DuplicateRelationshipError, 'policy_rel_unique');
  }

  // --- CRM engine ---
  const customer = await makeCustomer('001');
  const v0 = Number(customer.version || 1);

  const noteAdd = await customerCrmEngine.addNote(customer.id, {
    title: 'First note',
    body: 'CRM note body',
    noteType: 'GENERAL',
  }, { actorUserId: 1 });
  assert(failures, noteAdd.action === 'NOTE_ADDED', 'crm_note_add');
  assert(failures, noteAdd.version === v0 + 1, `crm_note_version:${noteAdd.version}`);
  assert(failures, noteAdd.entity.body === 'CRM note body', 'crm_note_body');

  const noteUpd = await customerCrmEngine.updateNote(noteAdd.entity.id, {
    body: 'Updated body',
    isPinned: true,
  }, { actorUserId: 1 });
  assert(failures, noteUpd.entity.body === 'Updated body', 'crm_note_update');
  assert(failures, noteUpd.entity.isPinned === true, 'crm_note_pinned');
  assert(failures, noteUpd.version === v0 + 2, `crm_note_upd_version:${noteUpd.version}`);

  const noteArch = await customerCrmEngine.archiveNote(noteAdd.entity.id, { actorUserId: 1 });
  assert(failures, noteArch.action === 'NOTE_ARCHIVED', 'crm_note_archive');
  assert(failures, Boolean(noteArch.entity.deletedAt), 'crm_note_deleted_at');

  const tagAdd = await customerCrmEngine.addTag(customer.id, 'VIP', {
    color: '#ff0',
    actorUserId: 1,
  });
  assert(failures, tagAdd.entity.tagName === 'VIP', 'crm_tag_add');

  let fail = await expectReject(
    () => customerCrmEngine.addTag(customer.id, 'vip', { actorUserId: 1 }),
    'DUPLICATE_TAG'
  );
  if (fail) failures.push(fail);

  const tagReplace = await customerCrmEngine.replaceTags(customer.id, ['Hot', 'NRI'], {
    actorUserId: 1,
  });
  assert(failures, tagReplace.entities.length === 2, 'crm_tag_replace_count');
  assert(failures, tagReplace.action === 'TAGS_REPLACED', 'crm_tag_replace');

  await customerCrmEngine.removeTag(customer.id, 'Hot', { actorUserId: 1 });
  const remainingTags = await CustomerTag.findAll({ where: { customerId: customer.id } });
  assert(failures, remainingTags.length === 1 && remainingTags[0].tagName === 'NRI', 'crm_tag_remove');

  const prefs = await customerCrmEngine.updatePreferences(customer.id, {
    preferredLanguage: 'te',
    preferredLocations: ['Hyderabad', 'Vizag'],
    budgetMin: 1000000,
    budgetMax: 2500000,
    preferredPropertyTypes: ['PLOT', 'VILLA'],
  }, { actorUserId: 1 });
  assert(failures, prefs.entity.preferredLanguage === 'te', 'crm_pref_lang');
  assert(failures, Array.isArray(prefs.entity.preferredLocations)
    && prefs.entity.preferredLocations.includes('Hyderabad'), 'crm_pref_locations');
  assert(failures, Number(prefs.entity.budgetMin) === 1000000, 'crm_pref_budget');
  assert(
    failures,
    prefs.entity.preferredPropertyType === 'PLOT'
      || (prefs.entity.attributes && prefs.entity.attributes.preferredPropertyTypes),
    'crm_pref_property_types'
  );

  const loc = await customerCrmEngine.updatePreferredLocations(customer.id, ['Warangal'], {
    actorUserId: 1,
  });
  assert(failures, loc.entity.preferredLocations.includes('Warangal'), 'crm_pref_locations_helper');

  const budget = await customerCrmEngine.updateBudgetRange(customer.id, 500000, 900000, {
    actorUserId: 1,
  });
  assert(failures, Number(budget.entity.budgetMax) === 900000, 'crm_budget_helper');

  const commUpd = await customerCrmEngine.updateCommunicationPreferences(customer.id, {
    preferredCommunicationMethod: 'WHATSAPP',
    doNotContact: false,
    lastWhatsAppAt: new Date(),
  }, { actorUserId: 1 });
  assert(
    failures,
    commUpd.entity.preferredCommunicationMethod === 'WHATSAPP',
    'crm_comm_method'
  );

  const lang = await customerCrmEngine.updatePreferredLanguage(customer.id, 'hi', {
    actorUserId: 1,
  });
  assert(failures, lang.entity.preferredLanguage === 'hi', 'crm_lang_helper');

  // No timeline / status history from CRM
  const timelineCount = await CustomerTimeline.count({ where: { customerId: customer.id } });
  const historyCount = await CustomerStatusHistory.count({ where: { customerId: customer.id } });
  assert(failures, timelineCount === 0, `crm_no_timeline:${timelineCount}`);
  assert(failures, historyCount === 0, `crm_no_history:${historyCount}`);

  // --- Relationship engine ---
  const related = await makeCustomer('002');
  const partner = await makeCustomer('003');

  const nominee = await customerRelationshipEngine.assignNominee(customer.id, {
    relatedCustomerId: related.id,
    relatedDisplayName: related.displayName,
  }, { actorUserId: 1 });
  assert(failures, nominee.relationship.relationshipType === 'NOMINEE', 'rel_nominee');
  assert(failures, nominee.relationship.isPrimary === true, 'rel_nominee_primary');

  fail = await expectReject(
    () => customerRelationshipEngine.assignNominee(customer.id, {
      relatedDisplayName: 'Another Nominee',
      relatedPhone: '888',
    }, { actorUserId: 1 }),
    'DUPLICATE_RELATIONSHIP'
  );
  if (fail) failures.push(fail);

  const coOwner = await customerRelationshipEngine.assignCoOwner(customer.id, {
    relatedCustomerId: partner.id,
    sharePercent: 40,
  }, { actorUserId: 1 });
  assert(failures, coOwner.relationship.relationshipType === 'CO_OWNER', 'rel_co_owner');
  assert(failures, Number(coOwner.relationship.sharePercent) === 40, 'rel_share');

  const coOwner2 = await customerRelationshipEngine.assignCoOwner(customer.id, {
    relatedDisplayName: 'Second CoOwner',
    relatedPhone: '777',
    sharePercent: 10,
  }, { actorUserId: 1 });
  assert(failures, coOwner2.relationship.relationshipType === 'CO_OWNER', 'rel_co_owner_multi');

  const coApp = await customerRelationshipEngine.assignCoApplicant(customer.id, {
    relatedDisplayName: 'Co App',
    relatedPhone: '666',
  }, { actorUserId: 1 });
  assert(failures, coApp.relationship.relationshipType === 'CO_APPLICANT', 'rel_co_app');

  const emergency = await customerRelationshipEngine.assignEmergencyContact(customer.id, {
    relatedDisplayName: 'Emergency',
    relatedPhone: '555',
  }, { actorUserId: 1 });
  assert(failures, emergency.relationship.relationshipType === 'EMERGENCY_CONTACT', 'rel_emergency');

  const biz = await customerRelationshipEngine.assignBusinessPartner(customer.id, {
    relatedDisplayName: 'Biz Partner',
    relatedPhone: '444',
  }, { actorUserId: 1 });
  assert(failures, biz.relationship.relationshipType === 'BUSINESS_PARTNER', 'rel_biz');

  const guardian = await customerRelationshipEngine.assignGuardian(customer.id, {
    relatedDisplayName: 'Guardian',
    relatedPhone: '333',
  }, { actorUserId: 1 });
  assert(failures, guardian.relationship.relationshipType === 'LEGAL_GUARDIAN', 'rel_guardian');

  const updated = await customerRelationshipEngine.updateRelationship(coOwner.relationship.id, {
    sharePercent: 45,
    remarks: 'adjusted',
  }, { actorUserId: 1 });
  assert(failures, Number(updated.relationship.sharePercent) === 45, 'rel_update');

  const removed = await customerRelationshipEngine.removeRelationship(biz.relationship.id, {
    actorUserId: 1,
    reason: 'ended',
  });
  assert(failures, removed.action === 'RELATIONSHIP_REMOVED', 'rel_remove');
  assert(failures, Boolean(removed.relationship.deletedAt), 'rel_removed_deleted');

  fail = await expectReject(
    () => customerRelationshipEngine.addRelationship(customer.id, {
      relationshipType: 'SPOUSE',
      relatedCustomerId: customer.id,
    }),
    'INVALID_RELATIONSHIP'
  );
  if (fail) failures.push(fail);

  // Self-relationship uses InvalidRelationshipError / SELF via message — code is INVALID_RELATIONSHIP
  // Duplicate prevention already covered for NOMINEE

  const relTimeline = await CustomerTimeline.count({ where: { customerId: customer.id } });
  assert(failures, relTimeline === 0, 'rel_no_timeline');

  // Version advanced beyond create
  const finalCustomer = await Customer.findByPk(customer.id);
  assert(failures, Number(finalCustomer.version) > v0, `final_version:${finalCustomer.version}`);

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
    console.error('CUSTOMER_M4_VERIFY_FAILED', failures);
    process.exitCode = 1;
  } else {
    console.log('CUSTOMER_M4_VERIFY_OK');
  }

  await sequelize.close();
}

main().catch(async (error) => {
  console.error('CUSTOMER_M4_VERIFY_ERROR', error);
  process.exitCode = 1;
  try { await sequelize.close(); } catch { /* ignore */ }
});
