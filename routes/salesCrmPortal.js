'use strict';

const express = require('express');
const router = express.Router();
const { ROLES } = require('../constants/hierarchy');

const salesCrmController = require('../controllers/salesCrmController');
const salesPlotCrmController = require('../controllers/salesPlotCrmController');
const siteVisitWorkflowController = require('../controllers/siteVisitWorkflowController');
const salesLifecycleController = require('../controllers/salesLifecycleController');
const plotSalesEngineController = require('../controllers/plotSalesEngineController');
const authMiddleware = require('../middleware/auth');
const authorizeRoles = require('../middleware/authorize');

const SALES_ROLES = [
  ROLES.AREA_BUSINESS_PARTNER,
  ROLES.AREA_BUSINESS_COORDINATOR,
  ROLES.AREA_BUSINESS_EXECUTIVE,
];

router.use(authMiddleware, authorizeRoles(...SALES_ROLES));

router.get('/dashboard', salesCrmController.partnerDashboard);
router.get('/capabilities', salesCrmController.partnerCapabilities);
router.get('/inventory', salesCrmController.partnerInventory);
router.get('/areas', salesCrmController.partnerAreas);
router.get('/properties', salesCrmController.partnerProperties);
router.get('/ventures', salesCrmController.partnerVentures);
router.get('/commissions', salesCrmController.partnerCommissions);
router.get('/customers', salesCrmController.partnerCustomers);
router.get('/customers/:customerId/plot-profile', salesPlotCrmController.customerPlotProfile);
router.get('/reports', salesPlotCrmController.reports);

router.get('/leads', salesPlotCrmController.listLeads);
router.get('/leads/:leadId', salesPlotCrmController.getLead);
router.patch('/leads/:leadId', salesPlotCrmController.updateLead);
router.post('/leads/:leadId/notes', salesPlotCrmController.addLeadNote);
router.post('/leads/:leadId/follow-ups', salesPlotCrmController.scheduleFollowUp);
router.post('/leads/:leadId/transfer', salesPlotCrmController.transferLead);
router.post('/leads/:leadId/convert-reservation', salesPlotCrmController.convertLeadToReservation);

router.get('/bookings', salesCrmController.partnerBookings);
router.get('/bookings/:bookingId', salesCrmController.partnerBookingDetail);
router.get('/follow-ups', salesCrmController.partnerFollowUps);
router.post('/follow-ups', salesPlotCrmController.createFollowUp);
router.patch('/follow-ups/:followUpId/complete', salesPlotCrmController.completeFollowUp);
router.get('/payments', salesPlotCrmController.paymentFollowUps);
router.get('/meetings', salesCrmController.partnerMeetings);
router.post('/meetings', salesCrmController.partnerCreateMeeting);
router.get('/site-visits', siteVisitWorkflowController.list);
router.get('/site-visits/calendar', siteVisitWorkflowController.calendar);
router.get('/site-visits/vehicle-requests', siteVisitWorkflowController.listVehicleRequests);
router.get('/site-visits/:id', siteVisitWorkflowController.get);
router.post('/site-visits/vehicle-requests/:id/approve', siteVisitWorkflowController.approveVehicle);
router.post('/site-visits/vehicle-requests/:id/reject', siteVisitWorkflowController.rejectVehicle);
router.post('/site-visits/:id/contact', siteVisitWorkflowController.contactCustomer);
router.post('/site-visits/:id/confirm-customer', siteVisitWorkflowController.confirmCustomer);
router.post('/site-visits/:id/request-vehicle', siteVisitWorkflowController.requestVehicle);
router.post('/site-visits/:id/assign-vehicle', siteVisitWorkflowController.assignVehicle);
router.patch('/site-visits/:id/assignment', siteVisitWorkflowController.updateAssignment);
router.patch('/site-visits/:id/status', siteVisitWorkflowController.updateStatus);
router.patch('/site-visits/:id/outcome', siteVisitWorkflowController.updateOutcome);
router.patch('/site-visits/:id/reschedule', siteVisitWorkflowController.reschedule);
router.post('/site-visits/:id/notes', siteVisitWorkflowController.addNote);
router.get('/lead-lifecycle', salesLifecycleController.getLeadLifecycle);
router.get('/team', salesCrmController.partnerTeam);
router.get('/performance', salesCrmController.partnerPerformance);
router.get('/notifications', salesCrmController.partnerNotifications);
router.patch('/notifications/:id/read', salesCrmController.partnerMarkNotificationRead);
router.patch('/notifications/read-all', salesCrmController.partnerMarkAllNotificationsRead);

router.get('/plot-reservations', salesPlotCrmController.listReservations);
router.get('/plot-reservations/:reservationId', plotSalesEngineController.getReservation);
router.post('/plot-reservations', (req, res, next) => {
  req.body.source = 'SALES_CRM';
  if (req.body.autoApprove == null) req.body.autoApprove = true;
  req.body.assigneeUserId = req.body.assigneeUserId || req.user.id;
  return plotSalesEngineController.createAdminReservation(req, res, next);
});
router.post('/plot-reservations/:reservationId/approve', salesPlotCrmController.approveReservation);
router.post('/plot-reservations/:reservationId/reject', salesPlotCrmController.rejectReservation);
router.post('/plot-reservations/:reservationId/extend', salesPlotCrmController.extendReservation);
router.post('/plot-reservations/:reservationId/convert-booking', salesPlotCrmController.convertReservation);

router.get('/plot-bookings', salesPlotCrmController.listPlotBookings);
router.get('/plot-bookings/:bookingId', salesPlotCrmController.getPlotBooking);
router.patch('/plot-bookings/:bookingId/status', salesPlotCrmController.updateBookingStatus);
router.post('/plot-bookings/:bookingId/payments', salesPlotCrmController.collectPayment);

const financeModuleController = require('../controllers/financeModuleController');
router.get('/finance/dashboard', financeModuleController.dashboard);
router.get('/finance/tracker', financeModuleController.tracker);
router.get('/finance/reports', financeModuleController.reports);
router.get('/finance/registrations', financeModuleController.listRegistrations);
router.get('/finance/registrations/:id', financeModuleController.getRegistration);
router.post('/finance/registrations/:id/schedule', financeModuleController.scheduleRegistration);
router.patch('/finance/registrations/:id/status', financeModuleController.updateRegistrationStatus);
router.post('/finance/registrations/:id/mark-registered', financeModuleController.markRegistered);
router.get('/finance/ledgers/:bookingId', financeModuleController.getLedger);
router.get('/finance/installments', financeModuleController.listInstallments);
router.post('/finance/installments/:id/pay', financeModuleController.recordInstallmentPayment);
router.get('/finance/receipts/:paymentId', financeModuleController.getReceipt);

module.exports = router;
