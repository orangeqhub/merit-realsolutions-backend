'use strict';
const express = require('express');
const router = express.Router();
const bookingController = require('../../../controllers/bookingController');
const installmentPaymentController = require('../../../controllers/installmentPaymentController');
const authMiddleware = require('../../../middleware/auth');
const authorizeRoles = require('../../../middleware/authorize');
const {
  listBookingRules,
  updateBookingStatusRules,
  updateSettingsRules
} = require('../../../validations/bookingValidation');

router.get('/', authMiddleware, authorizeRoles('ADMIN'), listBookingRules, bookingController.listAdmin);
router.get('/settings', authMiddleware, authorizeRoles('ADMIN'), bookingController.getSettings);
router.get('/:id', authMiddleware, authorizeRoles('ADMIN'), bookingController.getAdminDetail);
router.put('/settings', authMiddleware, authorizeRoles('ADMIN'), updateSettingsRules, bookingController.updateSettings);
router.post('/process-expiry', authMiddleware, authorizeRoles('ADMIN'), bookingController.processExpiry);
router.post('/:id/extend-reservation', authMiddleware, authorizeRoles('ADMIN'), installmentPaymentController.extendReservation);
router.post('/:id/cancel', authMiddleware, authorizeRoles('ADMIN'), installmentPaymentController.cancelBooking);
router.post('/:id/registration-pending', authMiddleware, authorizeRoles('ADMIN'), installmentPaymentController.markRegistrationPending);
router.post('/:id/complete', authMiddleware, authorizeRoles('ADMIN'), installmentPaymentController.markCompleted);
router.patch('/:id/status', authMiddleware, authorizeRoles('ADMIN'), updateBookingStatusRules, bookingController.updateAdminStatus);

module.exports = router;
