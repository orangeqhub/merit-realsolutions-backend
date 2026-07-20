'use strict';

const express = require('express');
const router = express.Router();
const adminDashboardController = require('../../../controllers/adminDashboardController');
const authMiddleware = require('../../../middleware/auth');
const authorizeRoles = require('../../../middleware/authorize');

router.get('/', authMiddleware, authorizeRoles('ADMIN'), adminDashboardController.overview);

module.exports = router;
