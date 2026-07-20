'use strict';
const express = require('express');
const router = express.Router();
const propertyEnquiryController = require('../../../controllers/propertyEnquiryController');
const authMiddleware = require('../../../middleware/auth');
const authorizeRoles = require('../../../middleware/authorize');
const {
  enquiryIdRules,
  updateEnquiryRules,
  listEnquiryRules,
  adminCreateEnquiryRules,
} = require('../../../validations/propertyEnquiryValidation');

router.get('/', authMiddleware, authorizeRoles('ADMIN'), listEnquiryRules, propertyEnquiryController.listAdmin);
router.post('/', authMiddleware, authorizeRoles('ADMIN'), adminCreateEnquiryRules, propertyEnquiryController.createAdmin);
router.get('/:id', authMiddleware, authorizeRoles('ADMIN'), enquiryIdRules, propertyEnquiryController.getById);
router.patch('/:id', authMiddleware, authorizeRoles('ADMIN'), updateEnquiryRules, propertyEnquiryController.update);

module.exports = router;
