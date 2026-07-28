'use strict';

/**
 * Customer Module Milestone 2 — models, associations, constants, helpers.
 * Prints CUSTOMER_M2_VERIFY_OK on success.
 */
require('dotenv').config();

const db = require('../models');
const customerModuleConstants = require('../constants/customerModule');
const helpers = require('../utils/customerDomainHelpers');
const { migrateCustomerModuleV1 } = require('../bootstrap/schemaPatches');

const REQUIRED_MODELS = [
  'Customer',
  'CustomerAddress',
  'CustomerDocument',
  'CustomerKyc',
  'CustomerRelationship',
  'CustomerNote',
  'CustomerTimeline',
  'CustomerStatusHistory',
  'CustomerTag',
  'CustomerPreference',
  'CustomerCommunicationPreference',
  'CustomerRoleAssignment',
  'CustomerMergeHistory',
  // Upstream still boots
  'Booking',
  'Payment',
  'User',
];

const REQUIRED_CUSTOMER_ATTRS = [
  'uuid',
  'customerRef',
  'customerNumber',
  'customerType',
  'entityType',
  'lifecycleStatus',
  'firstName',
  'middleName',
  'lastName',
  'displayName',
  'organizationName',
  'primaryPhone',
  'secondaryPhone',
  'primaryEmail',
  'secondaryEmail',
  'dateOfBirth',
  'gender',
  'nationality',
  'profilePhoto',
  'leadSource',
  'priority',
  'userId',
  'approvedBy',
  'approvedAt',
  'version',
  'metadata',
  'attributes',
  'createdBy',
  'updatedBy',
  'deletedAt',
];

const AUDIT_ATTRS = [
  'uuid',
  'version',
  'metadata',
  'attributes',
  'createdBy',
  'updatedBy',
  'deletedAt',
];

const REQUIRED_ASSOCIATIONS = {
  Customer: [
    'addresses',
    'documents',
    'kycRecords',
    'relationships',
    'notes',
    'timelineEvents',
    'statusHistory',
    'tags',
    'roleAssignments',
    'preferences',
    'communicationPreferences',
    'mergeHistory',
    'mergedAsHistory',
  ],
  CustomerAddress: ['customer'],
  CustomerDocument: ['customer'],
  CustomerKyc: ['customer'],
  CustomerRelationship: ['customer', 'relatedCustomer'],
  CustomerNote: ['customer'],
  CustomerTimeline: ['customer'],
  CustomerStatusHistory: ['customer'],
  CustomerTag: ['customer'],
  CustomerPreference: ['customer'],
  CustomerCommunicationPreference: ['customer'],
  CustomerRoleAssignment: ['customer'],
  CustomerMergeHistory: ['primaryCustomer', 'mergedCustomer'],
};

const REQUIRED_HELPERS = [
  'normalizeLifecycleStatus',
  'generateDisplayName',
  'formatCustomerRef',
  'formatCustomerNumber',
  'calculateAge',
  'resolvePrimaryContact',
  'resolvePreferredLanguage',
  'normalizeRole',
  'normalizeRoles',
  'summarizeKyc',
  'summarizeDocuments',
  'softDeleteFilter',
  'mergeMetadata',
];

function assert(failures, condition, label) {
  if (!condition) failures.push(label);
}

async function main() {
  const failures = [];

  await db.sequelize.authenticate();
  await migrateCustomerModuleV1();

  for (const name of REQUIRED_MODELS) {
    assert(failures, Boolean(db[name]), `missing_model:${name}`);
  }

  const Customer = db.Customer;
  if (Customer) {
    const attrs = Object.keys(Customer.rawAttributes || {});
    for (const key of REQUIRED_CUSTOMER_ATTRS) {
      assert(failures, attrs.includes(key), `customer_attr:${key}`);
    }
    assert(failures, Customer.tableName === 'customers', 'customer_table_name');
    assert(failures, Customer.options.paranoid === true, 'customer_paranoid');
    assert(failures, Array.isArray(Customer.LIFECYCLE_STATUSES), 'customer_lifecycle_static');
    assert(failures, Array.isArray(Customer.TYPES), 'customer_types_static');
  }

  // Audit / soft-delete on all Customer Module models
  for (const name of REQUIRED_MODELS) {
    if (!name.startsWith('Customer')) continue;
    const model = db[name];
    if (!model) continue;
    const attrs = Object.keys(model.rawAttributes || {});
    for (const col of AUDIT_ATTRS) {
      assert(failures, attrs.includes(col), `audit_attr:${name}.${col}`);
    }
    assert(failures, model.options.paranoid === true, `paranoid:${name}`);
  }

  // Associations
  for (const [modelName, aliases] of Object.entries(REQUIRED_ASSOCIATIONS)) {
    const model = db[modelName];
    if (!model) continue;
    const associations = model.associations || {};
    for (const alias of aliases) {
      assert(failures, Boolean(associations[alias]), `assoc:${modelName}.${alias}`);
    }
  }

  // Constants
  assert(
    failures,
    customerModuleConstants.CUSTOMER_TYPES.includes('BUYER')
      && customerModuleConstants.CUSTOMER_TYPES.includes('INVESTOR')
      && customerModuleConstants.CUSTOMER_TYPES.includes('CHANNEL_PARTNER'),
    'constants_customer_types'
  );
  assert(
    failures,
    customerModuleConstants.CUSTOMER_ENTITY_TYPES.includes('INDIVIDUAL')
      && customerModuleConstants.CUSTOMER_ENTITY_TYPES.includes('ORGANIZATION'),
    'constants_entity_types'
  );
  assert(
    failures,
    customerModuleConstants.CUSTOMER_LIFECYCLE_STATUSES.includes('CREATED')
      && customerModuleConstants.CUSTOMER_LIFECYCLE_STATUSES.includes('ACTIVE')
      && customerModuleConstants.CUSTOMER_LIFECYCLE_STATUSES.includes('MERGED'),
    'constants_lifecycle'
  );
  assert(
    failures,
    customerModuleConstants.CUSTOMER_RELATIONSHIP_TYPES.includes('NOMINEE')
      && customerModuleConstants.CUSTOMER_RELATIONSHIP_TYPES.includes('CO_APPLICANT'),
    'constants_relationships'
  );
  assert(
    failures,
    customerModuleConstants.CUSTOMER_DOCUMENT_TYPES.includes('IDENTITY')
      && customerModuleConstants.CUSTOMER_ADDRESS_TYPES.includes('PERMANENT'),
    'constants_docs_addresses'
  );
  assert(
    failures,
    customerModuleConstants.CUSTOMER_ROLE_TYPES.includes('SELLER')
      && customerModuleConstants.CUSTOMER_PRIORITY_LEVELS.includes('VIP')
      && customerModuleConstants.CUSTOMER_COMMUNICATION_METHODS.includes('WHATSAPP')
      && customerModuleConstants.CUSTOMER_KYC_VERIFICATION_STATUSES.includes('VERIFIED'),
    'constants_roles_priority_comm_kyc'
  );

  // Helpers
  for (const name of REQUIRED_HELPERS) {
    assert(failures, typeof helpers[name] === 'function', `helper_export:${name}`);
  }

  assert(failures, helpers.normalizeLifecycleStatus('active') === 'ACTIVE', 'helper_lifecycle_norm');
  assert(failures, helpers.normalizeLifecycleStatus('bogus') === 'CREATED', 'helper_lifecycle_fallback');
  assert(failures, helpers.isTerminalLifecycleStatus('MERGED') === true, 'helper_terminal');
  assert(failures, helpers.isActiveLifecycleStatus('ACTIVE') === true, 'helper_active');

  assert(
    failures,
    helpers.generateDisplayName({ firstName: 'Ram', lastName: 'Kumar' }) === 'Ram Kumar',
    'helper_display_name'
  );
  assert(
    failures,
    helpers.generateDisplayName({
      entityType: 'ORGANIZATION',
      organizationName: 'Acme Pvt Ltd',
    }) === 'Acme Pvt Ltd',
    'helper_display_org'
  );

  assert(failures, helpers.formatCustomerNumber(42) === 'CUS-000042', 'helper_customer_number');
  assert(failures, helpers.formatCustomerRef(7) === 'CUS-REF-000007', 'helper_customer_ref');

  assert(
    failures,
    helpers.calculateAge('2000-01-01', '2026-01-01') === 26,
    'helper_age'
  );

  const contact = helpers.resolvePrimaryContact({
    primaryPhone: '999',
    secondaryEmail: 'a@b.com',
  });
  assert(failures, contact.phone === '999' && contact.email === 'a@b.com', 'helper_primary_contact');

  assert(
    failures,
    helpers.resolvePreferredLanguage({ preferredLanguage: 'te' }) === 'te',
    'helper_preferred_language'
  );

  assert(
    failures,
    helpers.normalizeRoles(['buyer', 'INVESTOR', 'BUYER']).join(',') === 'BUYER,INVESTOR',
    'helper_roles'
  );

  const kycSummary = helpers.summarizeKyc([
    { idType: 'PAN', verificationStatus: 'VERIFIED' },
    { idType: 'AADHAAR', verificationStatus: 'SUBMITTED' },
  ]);
  assert(failures, kycSummary.count === 2 && kycSummary.verifiedCount === 1, 'helper_kyc_summary');

  const docSummary = helpers.summarizeDocuments([
    { documentCategory: 'IDENTITY', approvalStatus: 'APPROVED' },
    { documentCategory: 'BANK', approvalStatus: 'PENDING' },
  ]);
  assert(failures, docSummary.count === 2 && docSummary.approvedCount === 1, 'helper_doc_summary');

  assert(failures, helpers.softDeleteFilter().deletedAt === null, 'helper_soft_delete');

  const meta = helpers.mergeMetadata({ a: 1 }, { b: 2, __proto__: { x: 1 } });
  assert(
    failures,
    meta.a === 1 && meta.b === 2 && !Object.prototype.hasOwnProperty.call(meta, '__proto__'),
    'helper_metadata'
  );

  assert(failures, helpers.nextVersion(1) === 2, 'helper_next_version');
  assert(
    failures,
    helpers.assertOptimisticVersion({ version: 3 }, 3).ok === true,
    'helper_optimistic_ok'
  );
  assert(
    failures,
    helpers.assertOptimisticVersion({ version: 3 }, 2).ok === false,
    'helper_optimistic_conflict'
  );

  // No circular dependency: re-require models/constants/helpers
  let circularOk = true;
  try {
    // eslint-disable-next-line global-require
    require('../models');
    // eslint-disable-next-line global-require
    require('../constants/customerModule');
    // eslint-disable-next-line global-require
    require('../utils/customerDomainHelpers');
  } catch (error) {
    circularOk = false;
    failures.push(`circular_require:${error.message}`);
  }
  assert(failures, circularOk, 'no_circular_dependencies');

  // Upstream modules still boot / associate
  assert(failures, Boolean(db.Booking), 'upstream_booking_model');
  assert(failures, Boolean(db.Payment), 'upstream_payment_model');
  assert(failures, Boolean(db.User), 'upstream_user_model');
  assert(
    failures,
    Boolean(db.Payment.associations.booking) && Boolean(db.Booking.associations.payments),
    'upstream_payment_booking_assoc_intact'
  );

  // Association smoke on Customer
  assert(
    failures,
    typeof Customer.findAll === 'function'
      && Boolean(Customer.associations.addresses)
      && Boolean(Customer.associations.kycRecords)
      && Boolean(Customer.associations.preferences),
    'customer_assoc_smoke'
  );

  if (failures.length) {
    console.error('CUSTOMER_M2_VERIFY_FAILED', failures);
    process.exitCode = 1;
  } else {
    console.log('CUSTOMER_M2_VERIFY_OK');
  }

  await db.sequelize.close();
}

main().catch(async (error) => {
  console.error('CUSTOMER_M2_VERIFY_ERROR', error);
  process.exitCode = 1;
  try { await db.sequelize.close(); } catch { /* ignore */ }
});
