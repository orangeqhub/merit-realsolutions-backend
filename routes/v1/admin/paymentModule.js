'use strict';

/**
 * Payment Module admin routes (M6).
 *
 * Base: /api/v1/admin/payments-module
 *
 * Legacy /api/v1/admin/payments remains untouched for BC.
 */

const express = require('express');
const router = express.Router();
const authMiddleware = require('../../../middleware/auth');
const authorizeRoles = require('../../../middleware/authorize');
const paymentModuleController = require('../../../controllers/paymentModuleController');

const adminOnly = [authMiddleware, authorizeRoles('ADMIN')];

// Receipt collection (before /payments/:id)
router.get('/receipts', ...adminOnly, paymentModuleController.listReceipts);
router.post('/receipts/:id/void', ...adminOnly, paymentModuleController.voidReceipt);

// Installment schedule by booking
router.post(
  '/bookings/:bookingId/installment-schedule',
  ...adminOnly,
  paymentModuleController.createInstallmentSchedule
);
router.get(
  '/bookings/:bookingId/installment-schedule',
  ...adminOnly,
  paymentModuleController.getInstallmentSchedule
);

// Payment collection
router.post('/payments', ...adminOnly, paymentModuleController.createPayment);
router.get('/payments', ...adminOnly, paymentModuleController.listPayments);

// Payment related resources (before bare :id lifecycle if needed)
router.get('/payments/:id/receipt', ...adminOnly, paymentModuleController.getPaymentReceipt);
router.get('/payments/:id/timeline', ...adminOnly, paymentModuleController.getTimeline);
router.get('/payments/:id/status-history', ...adminOnly, paymentModuleController.getStatusHistory);
router.get('/payments/:id/allocations', ...adminOnly, paymentModuleController.listAllocations);
router.post('/payments/:id/allocate', ...adminOnly, paymentModuleController.allocatePayment);
router.post('/payments/:id/reallocate', ...adminOnly, paymentModuleController.reallocatePayment);

// Payment lifecycle
router.post('/payments/:id/submit-verification', ...adminOnly, paymentModuleController.submitVerification);
router.post('/payments/:id/verify', ...adminOnly, paymentModuleController.verifyPayment);
router.post('/payments/:id/approve', ...adminOnly, paymentModuleController.approvePayment);
router.post('/payments/:id/post', ...adminOnly, paymentModuleController.postPayment);
router.post('/payments/:id/reject', ...adminOnly, paymentModuleController.rejectPayment);
router.post('/payments/:id/void', ...adminOnly, paymentModuleController.voidPayment);
router.post('/payments/:id/reverse', ...adminOnly, paymentModuleController.reversePayment);

// Payment item
router.get('/payments/:id', ...adminOnly, paymentModuleController.getPayment);
router.put('/payments/:id', ...adminOnly, paymentModuleController.updatePayment);

module.exports = router;
