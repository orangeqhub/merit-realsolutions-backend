'use strict';

/**
 * Payment Module Milestone 2 — models, associations, constants, helpers.
 * Prints PAYMENT_M2_VERIFY_OK on success.
 */
require('dotenv').config();

const db = require('../models');
const paymentModuleConstants = require('../constants/paymentModule');
const helpers = require('../utils/paymentDomainHelpers');
const { PAYMENT_STATUSES } = require('../constants/booking');
const { migratePaymentModuleV1 } = require('../bootstrap/schemaPatches');

const REQUIRED_MODELS = [
  'Payment',
  'PaymentReceipt',
  'InstallmentSchedule',
  'Installment',
  'PaymentAllocation',
  'PaymentAdjustment',
  'PaymentTimeline',
  'PaymentStatusHistory',
  'Booking',
  'BookingInstallment',
];

const REQUIRED_PAYMENT_ATTRS = [
  // Legacy BC
  'uuid', 'paymentNumber', 'bookingId', 'amount', 'currency',
  'paymentMethod', 'status', 'paymentReference', 'receiptNumber',
  'submittedByUserId', 'approvedByUserId', 'approvedAt',
  'rejectedByUserId', 'paidAt', 'deletedAt', 'metadata',
  // M1 additive
  'paymentStatus', 'customerId',
  'expectedAmount', 'receivedAmount', 'verifiedAmount',
  'referenceNumber', 'remarks', 'verificationNotes',
  'verifiedBy', 'verifiedAt', 'approvedByUserId',
  'postedBy', 'postedAt', 'receivedBy', 'rejectedByUserId',
  'version', 'isDeleted', 'createdBy', 'updatedBy', 'attributes',
];

const REQUIRED_ASSOCIATIONS = {
  Payment: [
    'booking', 'submittedBy', 'approvedBy', 'rejectedBy',
    'receipts', 'timelineEvents', 'statusHistory', 'adjustments', 'allocations',
  ],
  PaymentReceipt: ['payment'],
  InstallmentSchedule: ['booking', 'installments'],
  Installment: ['schedule', 'allocations'],
  PaymentAllocation: ['payment', 'installment'],
  PaymentAdjustment: ['payment'],
  PaymentTimeline: ['payment'],
  PaymentStatusHistory: ['payment'],
  Booking: ['payments', 'installments', 'installmentSchedule'],
};

function assert(failures, condition, label) {
  if (!condition) failures.push(label);
}

async function main() {
  const failures = [];

  await db.sequelize.authenticate();
  await migratePaymentModuleV1();

  for (const name of REQUIRED_MODELS) {
    assert(failures, Boolean(db[name]), `missing_model:${name}`);
  }

  const Payment = db.Payment;
  if (Payment) {
    const attrs = Object.keys(Payment.rawAttributes || {});
    for (const key of REQUIRED_PAYMENT_ATTRS) {
      assert(failures, attrs.includes(key), `payment_attr:${key}`);
    }
    assert(failures, Payment.tableName === 'Payments', 'payment_table_name');
    assert(failures, Array.isArray(Payment.STATUSES), 'payment_legacy_statuses');
    assert(failures, Array.isArray(Payment.ENGINE_STATUSES), 'payment_engine_statuses');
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
    paymentModuleConstants.PAYMENT_ENGINE_STATUSES.includes('CREATED')
      && paymentModuleConstants.PAYMENT_ENGINE_STATUSES.includes('POSTED')
      && paymentModuleConstants.PAYMENT_ENGINE_STATUSES.includes('REVERSED'),
    'constants_payment_status'
  );
  assert(
    failures,
    paymentModuleConstants.RECEIPT_STATUSES.includes('ISSUED')
      && paymentModuleConstants.RECEIPT_STATUSES.includes('VOIDED'),
    'constants_receipt_status'
  );
  assert(
    failures,
    paymentModuleConstants.PAYMENT_MODULE_METHODS.includes('CASH')
      && paymentModuleConstants.PAYMENT_MODULE_METHODS.includes('UPI')
      && paymentModuleConstants.PAYMENT_MODULE_METHODS.includes('DEMAND_DRAFT'),
    'constants_methods'
  );
  assert(
    failures,
    paymentModuleConstants.ADJUSTMENT_TYPES.includes('REVERSAL')
      && paymentModuleConstants.ADJUSTMENT_TYPES.includes('CORRECTION')
      && paymentModuleConstants.ADJUSTMENT_TYPES.includes('VOID'),
    'constants_adjustments'
  );
  assert(
    failures,
    paymentModuleConstants.ALLOCATION_TYPES.includes('FIFO')
      && paymentModuleConstants.ALLOCATION_TYPES.includes('MANUAL'),
    'constants_allocations'
  );

  // Helpers — legacy mapping
  assert(failures, helpers.normalizePaymentStatus('INITIATED') === 'CREATED', 'helper_legacy_initiated');
  assert(failures, helpers.normalizePaymentStatus('PENDING_APPROVAL') === 'PENDING_VERIFICATION', 'helper_legacy_pending');
  assert(failures, helpers.normalizePaymentStatus('SUCCESS') === 'POSTED', 'helper_legacy_success');
  assert(failures, helpers.normalizePaymentStatus('FAILED') === 'VOID', 'helper_legacy_failed');
  assert(failures, helpers.normalizePaymentStatus('POSTED') === 'POSTED', 'helper_canonical');
  assert(failures, helpers.mapCanonicalToLegacyPaymentStatus('POSTED') === 'SUCCESS', 'helper_to_legacy');
  assert(failures, helpers.mapLegacyToCanonicalPaymentStatus('APPROVED') === 'APPROVED', 'helper_from_legacy');
  assert(failures, helpers.isTerminalPaymentStatus('REJECTED') === true, 'helper_terminal');
  assert(failures, helpers.isPostedPaymentStatus('POSTED') === true, 'helper_posted');
  assert(failures, helpers.isPostedPaymentStatus('APPROVED') === false, 'helper_not_posted');

  // Receipt helpers
  assert(failures, helpers.normalizeReceiptStatus('issued') === 'ISSUED', 'helper_receipt_norm');
  assert(failures, helpers.isReceiptActive('ISSUED') === true, 'helper_receipt_active');
  assert(failures, helpers.isReceiptVoided('VOIDED') === true, 'helper_receipt_voided');

  // Method / allocation / adjustment
  assert(failures, helpers.normalizePaymentMethod('neft') === 'BANK_TRANSFER', 'helper_method_alias');
  assert(failures, helpers.normalizePaymentMethod('CASH') === 'CASH', 'helper_method_cash');
  assert(failures, helpers.normalizeAdjustmentType('reversal') === 'REVERSAL', 'helper_adj');
  assert(failures, helpers.normalizeAllocationType('fifo') === 'FIFO', 'helper_alloc');

  // Outstanding (read-only)
  assert(
    failures,
    helpers.calculateOutstanding({ expectedAmount: 100, allocatedAmount: 40 }) === 60,
    'helper_outstanding'
  );

  // Installment summary
  const summary = helpers.summarizeInstallments([
    { expectedAmount: 50, allocatedAmount: 50, installmentStatus: 'PAID' },
    { expectedAmount: 50, allocatedAmount: 10, installmentStatus: 'PARTIAL' },
  ]);
  assert(failures, summary.count === 2, 'helper_summary_count');
  assert(failures, summary.expectedTotal === 100, 'helper_summary_expected');
  assert(failures, summary.allocatedTotal === 60, 'helper_summary_allocated');
  assert(failures, summary.paidCount === 1 && summary.partialCount === 1, 'helper_summary_status');

  const defaults = helpers.defaultPaymentFields({ paymentMethod: 'UPI' });
  assert(failures, defaults.paymentStatus === 'CREATED', 'helper_defaults_status');
  assert(failures, defaults.paymentMethod === 'UPI', 'helper_defaults_method');
  assert(failures, defaults.currency === 'INR', 'helper_defaults_currency');

  const meta = helpers.mergeMetadata({ a: 1 }, { b: 2, __proto__: { x: 1 } });
  assert(failures, meta.a === 1 && meta.b === 2 && !Object.prototype.hasOwnProperty.call(meta, '__proto__'), 'helper_metadata');

  // Legacy Payment model still loads a row
  const sample = await Payment.findOne();
  if (sample) {
    const plain = sample.get({ plain: true });
    assert(failures, plain.bookingId != null, 'payment_sample_bookingId');
    assert(failures, plain.status != null, 'payment_sample_legacy_status');
    assert(
      failures,
      PAYMENT_STATUSES.includes(plain.status) || typeof plain.status === 'string',
      'payment_sample_status_type'
    );
    const resolved = helpers.resolvePaymentStatus(sample);
    assert(
      failures,
      paymentModuleConstants.PAYMENT_ENGINE_STATUSES.includes(resolved),
      `payment_sample_resolved:${resolved}`
    );
    console.log('payment_sample_ok', {
      id: plain.id,
      status: plain.status,
      paymentStatus: plain.paymentStatus,
      resolved,
    });
  } else {
    console.log('no_payments_skip_sample');
  }

  // Association smoke: Payment → can describe include paths
  assert(
    failures,
    typeof Payment.findAll === 'function'
      && Boolean(Payment.associations.receipts)
      && Boolean(Payment.associations.allocations),
    'payment_assoc_smoke'
  );
  assert(
    failures,
    Boolean(db.InstallmentSchedule.associations.installments)
      && Boolean(db.Installment.associations.schedule),
    'schedule_installment_assoc'
  );
  assert(
    failures,
    Boolean(db.Booking.associations.installmentSchedule)
      && Boolean(db.Booking.associations.installments),
    'booking_dual_installment_assoc'
  );

  // Legacy BookingInstallment still present (BC)
  assert(failures, Boolean(db.BookingInstallment), 'legacy_booking_installment_model');
  assert(
    failures,
    db.BookingInstallment.tableName === 'booking_installments'
      || db.BookingInstallment.getTableName() === 'booking_installments',
    'legacy_booking_installment_table'
  );

  if (failures.length) {
    console.error('PAYMENT_M2_VERIFY_FAILED', failures);
    process.exitCode = 1;
  } else {
    console.log('PAYMENT_M2_VERIFY_OK');
  }

  await db.sequelize.close();
}

main().catch(async (error) => {
  console.error('PAYMENT_M2_VERIFY_ERROR', error);
  process.exitCode = 1;
  try { await db.sequelize.close(); } catch { /* ignore */ }
});
