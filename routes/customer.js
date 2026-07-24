'use strict';

const express = require('express');
const router = express.Router();
const { ROLES } = require('../constants/hierarchy');

const authController = require('../controllers/authController');
const customerPortalController = require('../controllers/customerPortalController');
const siteVisitWorkflowController = require('../controllers/siteVisitWorkflowController');
const salesLifecycleController = require('../controllers/salesLifecycleController');
const authMiddleware = require('../middleware/auth');
const authorizeRoles = require('../middleware/authorize');
const { loginRules, setPermanentPasswordRules, changePasswordRules } = require('../validations/authValidation');
const skipPasswordSetupCheck = require('../middleware/skipPasswordSetupCheck');
const { registerProfileRoutes } = require('./profileRoutes');

const setAllowedRoles = (roles) => (req, res, next) => {
  req.allowedRoles = roles;
  next();
};

router.post('/auth/login', setAllowedRoles([ROLES.CUSTOMER]), loginRules, authController.login);
router.post('/auth/forgot-password', customerPortalController.forgotPassword);
router.get('/auth/me', skipPasswordSetupCheck, authMiddleware, authorizeRoles(ROLES.CUSTOMER), authController.getMe);
router.post('/auth/set-permanent-password', skipPasswordSetupCheck, authMiddleware, authorizeRoles(ROLES.CUSTOMER), setPermanentPasswordRules, authController.setPermanentPassword);
router.post('/auth/change-password', skipPasswordSetupCheck, authMiddleware, authorizeRoles(ROLES.CUSTOMER), changePasswordRules, authController.changePassword);
router.post('/auth/logout', skipPasswordSetupCheck, authMiddleware, authorizeRoles(ROLES.CUSTOMER), authController.logout);
router.post('/auth/refresh', authController.refresh);

router.get('/health', (req, res) => {
  res.status(200).json({
    success: true,
    message: 'Merit Real Solutions customer API is running.',
    data: { service: 'customer', status: 'ok' },
  });
});

router.use(authMiddleware, authorizeRoles(ROLES.CUSTOMER));

registerProfileRoutes(router, []);

router.get('/dashboard', customerPortalController.dashboard);
router.get('/bookings', customerPortalController.listBookings);
router.get('/bookings/:bookingId', customerPortalController.getBooking);
router.put('/bookings/:bookingId', customerPortalController.updateBooking);
router.post('/bookings/:bookingId/cancel', customerPortalController.cancelBooking);
router.delete('/bookings/:bookingId', customerPortalController.cancelBooking);
router.get('/payments', customerPortalController.listPayments);
router.get('/payments/:id', customerPortalController.getPayment);
router.get('/payments/:id/receipt', customerPortalController.getPaymentReceipt);
router.get('/wishlist', customerPortalController.listWishlist);
router.post('/wishlist/sync', customerPortalController.syncWishlist);
router.post('/wishlist', customerPortalController.addWishlistItem);
router.get('/wishlist/:id', customerPortalController.getWishlistItem);
router.put('/wishlist/:id', customerPortalController.updateWishlistItem);
router.delete('/wishlist/:id', customerPortalController.deleteWishlistItem);
router.get('/enquiries', customerPortalController.listEnquiries);
router.get('/enquiries/:id', customerPortalController.getEnquiry);
router.put('/enquiries/:id', customerPortalController.updateEnquiry);
router.delete('/enquiries/:id', customerPortalController.deleteEnquiry);
router.get('/site-visits', customerPortalController.listSiteVisits);
router.get('/site-visits/:id', customerPortalController.getSiteVisit);
router.put('/site-visits/:id', customerPortalController.updateSiteVisit);
router.delete('/site-visits/:id', customerPortalController.deleteSiteVisit);
router.get('/site-visits/:id/workflow', siteVisitWorkflowController.get);
router.get('/documents', salesLifecycleController.listDocuments);
router.get('/lead-lifecycle', salesLifecycleController.getLeadLifecycle);
router.get('/notifications', customerPortalController.listNotifications);
router.patch('/notifications/:id/read', customerPortalController.markNotificationRead);
router.patch('/notifications/read-all', customerPortalController.markAllNotificationsRead);

router.get('/plot-reservations', customerPortalController.listPlotReservations);
router.get('/plot-reservations/:reservationId', customerPortalController.getPlotReservation);
router.get('/plot-bookings', customerPortalController.listPlotBookings);
router.get('/plot-bookings/:bookingId', customerPortalController.getPlotBooking);
router.get('/my-plot-map', customerPortalController.getMyPlotMap);

const financeModuleController = require('../controllers/financeModuleController');
router.get('/finance/ledgers/:bookingId', financeModuleController.getLedger);
router.get('/finance/receipts/:paymentId', financeModuleController.getReceipt);
router.get('/finance/registrations', financeModuleController.listRegistrations);
router.get('/finance/registrations/:id', financeModuleController.getRegistration);
router.get('/finance/documents/:bookingId/versions', financeModuleController.documentVersions);

module.exports = router;
