'use strict';
const express = require('express');
const router = express.Router();
const notificationController = require('../../../controllers/notificationController');
const authMiddleware = require('../../../middleware/auth');
const authorizeRoles = require('../../../middleware/authorize');
const { notificationIdRules } = require('../../../validations/bookingValidation');

router.get('/', authMiddleware, authorizeRoles('ADMIN'), notificationController.listAdmin);
router.patch('/:id/read', authMiddleware, authorizeRoles('ADMIN'), notificationIdRules, notificationController.markRead);
router.post('/read-all', authMiddleware, authorizeRoles('ADMIN'), notificationController.markAllRead);

module.exports = router;
