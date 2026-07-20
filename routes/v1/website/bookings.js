'use strict';
const express = require('express');
const router = express.Router();
const bookingController = require('../../../controllers/bookingController');
const authMiddleware = require('../../../middleware/auth');
const authorizeRoles = require('../../../middleware/authorize');
const skipPasswordSetupCheck = require('../../../middleware/skipPasswordSetupCheck');
const { ROLES } = require('../../../constants/hierarchy');
const {
  createWebsiteBookingRules,
  bookingKeyRules
} = require('../../../validations/bookingValidation');

router.post('/', skipPasswordSetupCheck, authMiddleware, authorizeRoles(ROLES.CUSTOMER), createWebsiteBookingRules, bookingController.createWebsite);
router.get('/:bookingId/payment-eligibility', skipPasswordSetupCheck, authMiddleware, authorizeRoles(ROLES.CUSTOMER), bookingKeyRules, bookingController.getPaymentEligibility);
router.get('/:bookingId/payment-eligibility/public', bookingKeyRules, bookingController.getPaymentEligibility);
router.get('/:bookingId', bookingKeyRules, bookingController.getWebsite);

module.exports = router;
