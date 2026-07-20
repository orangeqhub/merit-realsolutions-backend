'use strict';
const express = require('express');
const router = express.Router();
const paymentController = require('../../../controllers/paymentController');
const {
  initiatePaymentRules,
  confirmPaymentRules
} = require('../../../validations/bookingValidation');

router.post('/initiate', initiatePaymentRules, paymentController.initiate);
router.post('/confirm', confirmPaymentRules, paymentController.confirm);

module.exports = router;
