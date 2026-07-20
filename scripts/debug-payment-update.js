'use strict';

const { Payment, sequelize } = require('../models');

(async () => {
  const [enumRows] = await sequelize.query(`
    SELECT e.enumlabel
    FROM pg_type t
    JOIN pg_enum e ON t.oid = e.enumtypid
    WHERE t.typname = 'enum_Payments_status'
    ORDER BY e.enumsortorder
  `);
  console.log('PG enum_Payments_status:', enumRows.map((r) => r.enumlabel));

  const payment = await Payment.findOne({
    where: { paymentMethod: 'RAZORPAY', status: 'INITIATED' },
    order: [['id', 'DESC']],
  });

  if (!payment) {
    console.log('No INITIATED RAZORPAY payment found');
    process.exit(0);
  }

  console.log('Sample payment id:', payment.id, 'receiptNumber:', payment.receiptNumber);

  const receiptNumber = `RCP-DEBUG-${Date.now()}`;
  try {
    await payment.update({
      status: 'APPROVED',
      transactionReference: 'test_rzp',
      transactionId: 'test_rzp',
      receiptNumber,
      paidAt: new Date(),
      approvedAt: new Date(),
      gatewayPayload: {
        ...(payment.gatewayPayload || {}),
        verifiedAt: new Date().toISOString(),
        razorpayPaymentId: 'test_rzp',
      },
    });
    console.log('Update OK with receiptNumber:', receiptNumber);
  } catch (e) {
    console.log('ERROR name:', e.name);
    console.log('ERROR message:', e.message);
    console.log('errors:', e.errors?.map((x) => ({
      path: x.path,
      message: x.message,
      value: x.value,
      validatorKey: x.validatorKey,
      type: x.type,
    })));
    console.log('parent message:', e.parent?.message);
    console.log('parent detail:', e.parent?.detail);
    console.log('original message:', e.original?.message);
    console.log('original detail:', e.original?.detail);
  }

  process.exit(0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
