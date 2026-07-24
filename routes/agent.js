'use strict';

const express = require('express');
const router = express.Router();
const { ROLES } = require('../constants/hierarchy');

const authController = require('../controllers/authController');
const agentPortalController = require('../controllers/agentPortalController');
const authMiddleware = require('../middleware/auth');
const authorizeRoles = require('../middleware/authorize');
const { loginRules, setPermanentPasswordRules, changePasswordRules } = require('../validations/authValidation');
const skipPasswordSetupCheck = require('../middleware/skipPasswordSetupCheck');
const { registerProfileRoutes } = require('./profileRoutes');

const setAllowedRoles = (roles) => (req, res, next) => {
  req.allowedRoles = roles;
  next();
};

router.post('/auth/login', setAllowedRoles([ROLES.CHANNEL_AGENT]), loginRules, authController.login);
router.post('/auth/register', agentPortalController.register);
router.post('/auth/forgot-password', agentPortalController.forgotPassword);
router.get('/auth/me', skipPasswordSetupCheck, authMiddleware, authorizeRoles(ROLES.CHANNEL_AGENT), authController.getMe);
router.post('/auth/set-permanent-password', skipPasswordSetupCheck, authMiddleware, authorizeRoles(ROLES.CHANNEL_AGENT), setPermanentPasswordRules, authController.setPermanentPassword);
router.post('/auth/change-password', skipPasswordSetupCheck, authMiddleware, authorizeRoles(ROLES.CHANNEL_AGENT), changePasswordRules, authController.changePassword);
router.post('/auth/logout', skipPasswordSetupCheck, authMiddleware, authorizeRoles(ROLES.CHANNEL_AGENT), authController.logout);
router.post('/auth/refresh', authController.refresh);

router.get('/health', (req, res) => {
  res.status(200).json({
    success: true,
    message: 'Merit Real Solutions agent API is running.',
    data: { service: 'agent', status: 'ok' },
  });
});

router.use(authMiddleware, authorizeRoles(ROLES.CHANNEL_AGENT));

registerProfileRoutes(router, []);

router.get('/dashboard', agentPortalController.dashboard);
router.get('/customers', agentPortalController.listCustomers);
router.post('/customers', agentPortalController.createCustomer);
router.get('/customers/:customerId', agentPortalController.getCustomer);
router.get('/leads', agentPortalController.listLeads);
router.get('/reservations', agentPortalController.listReservations);
router.post('/reservations', agentPortalController.createReservation);
router.post('/reservations/:reservationId/extend', agentPortalController.extendReservation);
router.post('/reservations/:reservationId/continue-booking', agentPortalController.continueBooking);
router.get('/bookings', agentPortalController.listBookings);
router.get('/commissions', agentPortalController.commissions);
router.get('/documents', agentPortalController.documents);
router.get('/site-visits', agentPortalController.listSiteVisits);
router.post('/site-visits', agentPortalController.scheduleSiteVisit);
router.post('/site-visits/:meetingId/cancel', agentPortalController.cancelSiteVisit);
router.get('/notifications', agentPortalController.notifications);
router.patch('/notifications/:id/read', agentPortalController.markNotificationRead);
router.patch('/notifications/read-all', agentPortalController.markAllNotificationsRead);

const financeModuleController = require('../controllers/financeModuleController');
router.get('/finance/ledgers/:bookingId', financeModuleController.getLedger);
router.get('/finance/receipts/:paymentId', financeModuleController.getReceipt);
router.get('/finance/registrations', financeModuleController.listRegistrations);
router.get('/finance/registrations/:id', financeModuleController.getRegistration);

module.exports = router;
