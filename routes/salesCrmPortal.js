'use strict';

const express = require('express');
const router = express.Router();
const { ROLES } = require('../constants/hierarchy');

const salesCrmController = require('../controllers/salesCrmController');
const siteVisitWorkflowController = require('../controllers/siteVisitWorkflowController');
const salesLifecycleController = require('../controllers/salesLifecycleController');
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
router.get('/leads', salesCrmController.partnerLeads);
router.get('/bookings', salesCrmController.partnerBookings);
router.get('/bookings/:bookingId', salesCrmController.partnerBookingDetail);
router.get('/follow-ups', salesCrmController.partnerFollowUps);
router.get('/payments', salesCrmController.partnerPayments);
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

module.exports = router;
