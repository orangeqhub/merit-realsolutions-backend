'use strict';

const installmentPaymentService = require('../services/installmentPaymentService');
const { Payment, sequelize } = require('../models');
const paymentRepository = require('../repositories/paymentRepository');

(async () => {
  const payment = await Payment.findOne({
    where: { paymentMethod: 'RAZORPAY' },
    order: [['id', 'DESC']],
  });

  if (!payment) {
    console.log('No RAZORPAY payment');
    process.exit(0);
  }

  // Reset to INITIATED for test if currently approved
  if (payment.status === 'APPROVED') {
    await payment.update({
      status: 'INITIATED',
      receiptNumber: null,
      transactionReference: null,
      transactionId: null,
      paidAt: null,
      approvedAt: null,
    });
  }

  console.log('Testing verifyRazorpay for payment', payment.id);

  try {
    const result = await installmentPaymentService.verifyRazorpay({
      paymentId: payment.id,
      razorpayPaymentId: `rzp_test_${Date.now()}`,
      razorpayOrderId: payment.paymentReference,
    }, null);
    console.log('verifyRazorpay OK:', result.payment?.status, result.payment?.receiptNumber);
  } catch (e) {
    console.log('FAIL name:', e.name);
    console.log('FAIL message:', e.message);
    console.log('errors:', e.errors?.map((x) => ({
      path: x.path,
      message: x.message,
      value: x.value,
      type: x.type,
    })));
    console.log('parent message:', e.parent?.message);
    console.log('parent detail:', e.parent?.detail);
    console.log('original message:', e.original?.message);
    console.log('original detail:', e.original?.detail);
  }

  // Check unique constraints
  const [indexes] = await sequelize.query(`
    SELECT indexname, indexdef
    FROM pg_indexes
    WHERE tablename = 'Payments'
  `);
  console.log('Indexes:', indexes);

  process.exit(0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
