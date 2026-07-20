'use strict';

const express = require('express');
const router = express.Router();
const websiteCustomerController = require('../../../controllers/websiteCustomerController');
const { websiteCustomerRegisterRules } = require('../../../validations/websiteCustomerValidation');

router.post('/register', websiteCustomerRegisterRules, websiteCustomerController.register);

module.exports = router;
