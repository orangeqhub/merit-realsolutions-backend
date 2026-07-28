'use strict';

/**
 * Booking Module admin routes (M6).
 *
 * Base: /api/v1/admin/bookings-module
 *
 * Legacy /api/v1/admin/bookings remains untouched for BC.
 */

const express = require('express');
const router = express.Router();
const authMiddleware = require('../../../middleware/auth');
const authorizeRoles = require('../../../middleware/authorize');
const bookingModuleController = require('../../../controllers/bookingModuleController');

const adminOnly = [authMiddleware, authorizeRoles('ADMIN')];

// Reservations
router.post('/reservations', ...adminOnly, bookingModuleController.createReservation);
router.post('/reservations/:id/approve', ...adminOnly, bookingModuleController.approveReservation);
router.post('/reservations/:id/extend', ...adminOnly, bookingModuleController.extendReservation);
router.post('/reservations/:id/cancel', ...adminOnly, bookingModuleController.cancelReservation);
router.post('/reservations/:id/release', ...adminOnly, bookingModuleController.releaseReservation);
router.post('/reservations/:id/expire', ...adminOnly, bookingModuleController.expireReservation);

// Conversion + booking collection
router.post('/convert', ...adminOnly, bookingModuleController.convertReservation);
router.get('/', ...adminOnly, bookingModuleController.listBookings);

// Related resources (before bare :bookingId where needed)
router.get('/:bookingId/timeline', ...adminOnly, bookingModuleController.getTimeline);
router.get('/:bookingId/status-history', ...adminOnly, bookingModuleController.getStatusHistory);
router.get('/:bookingId/parties', ...adminOnly, bookingModuleController.getParties);
router.post('/:bookingId/parties', ...adminOnly, bookingModuleController.addParty);
router.get('/:bookingId/documents', ...adminOnly, bookingModuleController.getDocuments);
router.post('/:bookingId/documents', ...adminOnly, bookingModuleController.addDocument);
router.get('/:bookingId/notes', ...adminOnly, bookingModuleController.getNotes);
router.post('/:bookingId/notes', ...adminOnly, bookingModuleController.addNote);
router.get('/:bookingId/payment-projection', ...adminOnly, bookingModuleController.getPaymentProjection);

// Booking item + lifecycle
router.get('/:bookingId', ...adminOnly, bookingModuleController.getBooking);
router.put('/:bookingId', ...adminOnly, bookingModuleController.updateBooking);
router.post('/:bookingId/status', ...adminOnly, bookingModuleController.changeStatus);
router.post('/:bookingId/cancel', ...adminOnly, bookingModuleController.cancelBooking);
router.post('/:bookingId/transfer', ...adminOnly, bookingModuleController.transferBooking);
router.post('/:bookingId/reopen', ...adminOnly, bookingModuleController.reopenBooking);

module.exports = router;
