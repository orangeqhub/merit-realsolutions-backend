'use strict';
const express = require('express');
const router = express.Router();
const propertyBookingController = require('../../../controllers/propertyBookingController');
const authMiddleware = require('../../../middleware/auth');
const authorizeRoles = require('../../../middleware/authorize');
const {
  enquiryIdRules,
  updateBookingRequestRules,
  listBookingRequestRules
} = require('../../../validations/propertyEnquiryValidation');

router.get('/', authMiddleware, authorizeRoles('ADMIN'), listBookingRequestRules, propertyBookingController.listAdmin);
router.get('/:id', authMiddleware, authorizeRoles('ADMIN'), enquiryIdRules, propertyBookingController.getById);
router.patch('/:id', authMiddleware, authorizeRoles('ADMIN'), updateBookingRequestRules, propertyBookingController.update);

module.exports = router;
