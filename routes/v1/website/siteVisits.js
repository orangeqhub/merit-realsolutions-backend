'use strict';

const express = require('express');
const router = express.Router();
const siteVisitController = require('../../../controllers/siteVisitController');
const { websiteSiteVisitRules } = require('../../../validations/siteVisitValidation');

router.post('/', websiteSiteVisitRules, siteVisitController.createWebsite);

module.exports = router;
