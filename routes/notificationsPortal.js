'use strict';

const express = require('express');
const router = express.Router();
const appNotificationController = require('../controllers/appNotificationController');
const authMiddleware = require('../middleware/auth');
const skipPasswordSetupCheck = require('../middleware/skipPasswordSetupCheck');
const { param, query } = require('express-validator');
const validateRequest = require('../utils/validateRequest');

router.use(skipPasswordSetupCheck, authMiddleware);

router.get('/', [
  query('page').optional().isInt({ min: 1 }),
  query('limit').optional().isInt({ min: 1, max: 100 }),
  validateRequest,
], appNotificationController.list);

router.get('/unread', appNotificationController.listUnread);
router.get('/count', appNotificationController.count);
router.get('/banners', appNotificationController.banners);
router.get('/active-alert', appNotificationController.activeAlert);
router.get('/action-center', appNotificationController.actionCenter);
router.get('/action-center/history', appNotificationController.actionHistory);
router.get('/meeting-popups', appNotificationController.meetingPopups);
router.post('/active-alert/snooze', appNotificationController.snoozeAlert);
router.post('/active-alert/dismiss', appNotificationController.dismissAlert);
router.post('/active-alert/open', appNotificationController.openAlert);
router.post('/active-alert/complete', appNotificationController.completeAction);
router.post('/action-center/snooze', appNotificationController.snoozeAlert);
router.post('/action-center/dismiss', appNotificationController.dismissAlert);
router.post('/action-center/open', appNotificationController.openAlert);
router.post('/action-center/complete', appNotificationController.completeAction);
router.patch('/read-all', appNotificationController.markAllRead);
router.get('/:id', [param('id').notEmpty(), validateRequest], appNotificationController.getById);
router.patch('/:id/dismiss-banner', [param('id').notEmpty(), validateRequest], appNotificationController.dismissBanner);
router.patch('/:id/read', [param('id').notEmpty(), validateRequest], appNotificationController.markRead);
router.delete('/:id', [param('id').notEmpty(), validateRequest], appNotificationController.remove);

module.exports = router;
