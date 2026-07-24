'use strict';

const express = require('express');
const router = express.Router();
const plotSalesEngineController = require('../../../controllers/plotSalesEngineController');
const authMiddleware = require('../../../middleware/auth');
const authorizeRoles = require('../../../middleware/authorize');

router.get('/dashboard', authMiddleware, authorizeRoles('ADMIN'), plotSalesEngineController.getDashboard);
router.post('/reservations/process-expiry', authMiddleware, authorizeRoles('ADMIN'), plotSalesEngineController.processExpiry);

router.get('/reservations', authMiddleware, authorizeRoles('ADMIN'), plotSalesEngineController.listReservations);
router.post('/reservations', authMiddleware, authorizeRoles('ADMIN'), plotSalesEngineController.createAdminReservation);
router.get('/reservations/:reservationId', authMiddleware, authorizeRoles('ADMIN'), plotSalesEngineController.getReservation);
router.post('/reservations/:reservationId/approve', authMiddleware, authorizeRoles('ADMIN'), plotSalesEngineController.approveReservation);
router.post('/reservations/:reservationId/cancel', authMiddleware, authorizeRoles('ADMIN'), plotSalesEngineController.cancelReservation);
router.post('/reservations/:reservationId/convert-booking', authMiddleware, authorizeRoles('ADMIN'), plotSalesEngineController.convertToBooking);

router.get('/bookings', authMiddleware, authorizeRoles('ADMIN'), plotSalesEngineController.listPlotBookings);
router.get('/bookings/:bookingId', authMiddleware, authorizeRoles('ADMIN'), plotSalesEngineController.getPlotBooking);
router.patch('/bookings/:bookingId/status', authMiddleware, authorizeRoles('ADMIN'), plotSalesEngineController.updateBookingStatus);

router.get('/plots/:plotRef/timeline', authMiddleware, authorizeRoles('ADMIN'), plotSalesEngineController.getPlotTimeline);
router.post('/documents', authMiddleware, authorizeRoles('ADMIN'), plotSalesEngineController.uploadDocument);

module.exports = router;
