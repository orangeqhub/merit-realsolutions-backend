'use strict';

const express = require('express');
const router = express.Router();
const financialReportsController = require('../../../controllers/financialReportsController');
const authMiddleware = require('../../../middleware/auth');
const authorizeRoles = require('../../../middleware/authorize');

router.get('/', authMiddleware, authorizeRoles('ADMIN'), financialReportsController.reports);
router.get('/bookings/:bookingId', authMiddleware, authorizeRoles('ADMIN'), financialReportsController.bookingSummary);

module.exports = router;
