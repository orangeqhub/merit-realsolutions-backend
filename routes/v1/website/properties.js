'use strict';
const express = require('express');
const router = express.Router();
const propertyController = require('../../../controllers/propertyController');
const propertyEnquiryController = require('../../../controllers/propertyEnquiryController');
const propertyBookingController = require('../../../controllers/propertyBookingController');
const {
  propertyUuidRules,
  listPropertyRules
} = require('../../../validations/propertyValidation');
const {
  websiteEnquiryRules,
  websiteBookingRules
} = require('../../../validations/propertyEnquiryValidation');
const optionalAuth = require('../../../middleware/optionalAuth');

router.get('/filters', propertyController.getWebsiteFilters);
router.get('/', listPropertyRules, propertyController.listWebsite);
router.get('/:uuid', propertyUuidRules, propertyController.getWebsiteByUuid);
router.post('/:uuid/enquiries', optionalAuth, websiteEnquiryRules, propertyEnquiryController.createWebsite);
router.post('/:uuid/bookings', websiteBookingRules, propertyBookingController.createWebsite);

module.exports = router;
