'use strict';

const express = require('express');
const router = express.Router();
const installmentPaymentController = require('../../../controllers/installmentPaymentController');
const authMiddleware = require('../../../middleware/auth');
const authorizeRoles = require('../../../middleware/authorize');
const skipPasswordSetupCheck = require('../../../middleware/skipPasswordSetupCheck');
const { uploadProof } = require('../../../utils/paymentUpload');
const { ROLES } = require('../../../constants/hierarchy');

router.get(
  '/bookings/:bookingId/payment-eligibility',
  authMiddleware,
  authorizeRoles(ROLES.CUSTOMER),
  installmentPaymentController.getPaymentEligibility
);
router.get(
  '/bookings/:bookingId/payment-eligibility/public',
  installmentPaymentController.getPaymentEligibility
);
router.get(
  '/:bookingId/payment-eligibility',
  installmentPaymentController.getPaymentEligibility
);
router.get(
  '/bookings/:bookingId/payment-summary',
  authMiddleware,
  authorizeRoles(ROLES.CUSTOMER),
  installmentPaymentController.getPaymentSummary
);
router.get(
  '/:bookingId/payment-summary',
  installmentPaymentController.getPaymentSummary
);

router.post(
  '/installments',
  skipPasswordSetupCheck,
  authMiddleware,
  authorizeRoles(ROLES.CUSTOMER),
  uploadProof,
  installmentPaymentController.createInstallment
);
router.post(
  '/razorpay/initiate',
  skipPasswordSetupCheck,
  authMiddleware,
  authorizeRoles(ROLES.CUSTOMER),
  installmentPaymentController.initiateRazorpay
);
router.post(
  '/razorpay/verify',
  skipPasswordSetupCheck,
  authMiddleware,
  authorizeRoles(ROLES.CUSTOMER),
  installmentPaymentController.verifyRazorpay
);

module.exports = router;
