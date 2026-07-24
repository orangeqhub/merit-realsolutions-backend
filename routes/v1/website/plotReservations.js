'use strict';

const express = require('express');
const router = express.Router();
const plotSalesEngineController = require('../../../controllers/plotSalesEngineController');
const optionalAuth = require('../../../middleware/optionalAuth');

router.post('/', optionalAuth, plotSalesEngineController.createWebsiteReservation);
router.get('/:reservationId', optionalAuth, plotSalesEngineController.getReservation);

module.exports = router;
