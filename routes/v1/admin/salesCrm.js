'use strict';
const express = require('express');
const router = express.Router();
const salesCrmController = require('../../../controllers/salesCrmController');
const siteVisitWorkflowController = require('../../../controllers/siteVisitWorkflowController');
const salesLifecycleController = require('../../../controllers/salesLifecycleController');
const authMiddleware = require('../../../middleware/auth');
const authorizeRoles = require('../../../middleware/authorize');

router.use(authMiddleware, authorizeRoles('ADMIN'));

router.get('/dashboard', salesCrmController.dashboard);
router.get('/performance/export', salesCrmController.performanceExport);
router.get('/performance/:userId/customers', salesCrmController.performanceCustomers);
router.get('/performance/:userId/team', salesCrmController.performanceTeam);
router.get('/performance/:userId', salesCrmController.performanceProfile);
router.get('/performance', salesCrmController.performance);

router.get('/property-assignments', salesCrmController.listPropertyAssignments);
router.put('/properties/:propertyId/assign', salesCrmController.assignProperty);
router.get('/properties/:propertyId/history', salesCrmController.propertyHistory);

router.get('/area-assignments', salesCrmController.listAreaAssignments);
router.post('/area-assignments', salesCrmController.assignArea);
router.delete('/area-assignments/:id', salesCrmController.unassignArea);
router.get('/assigned-inventory/:userId', salesCrmController.assignedInventory);

router.get('/venture-assignments', salesCrmController.listVentureAssignments);
router.post('/venture-assignments', salesCrmController.assignVenture);
router.get('/ventures-catalog', salesCrmController.listVentureCatalog);

router.get('/commission-config', salesCrmController.listCommissionConfigs);
router.post('/commission-config', salesCrmController.upsertCommissionConfig);
router.get('/commission-report', salesCrmController.commissionReport);
router.get('/revenue-report', salesCrmController.revenueReport);

router.get('/customers', salesCrmController.listCustomers);
router.post('/customers', salesCrmController.createCustomer);
router.get('/customer-assignments', salesCrmController.listCustomerAssignments);
router.put('/customers/:customerId/assign', salesCrmController.assignCustomer);

router.get('/leads', salesCrmController.listLeads);
router.get('/leads/:id', salesCrmController.getLead);
router.post('/leads', salesCrmController.createLead);
router.post('/leads/import', salesCrmController.importLeads);
router.put('/leads/:id/assign', salesCrmController.assignLead);
router.patch('/leads/:id', salesCrmController.updateLead);

router.get('/followups', salesCrmController.listFollowups);
router.post('/leads/:leadId/followups', salesCrmController.createFollowup);

router.get('/meetings', salesCrmController.listMeetings);
router.get('/meetings/active-popups', salesCrmController.meetingPopups);
router.post('/meetings', salesCrmController.createMeeting);
router.patch('/meetings/:id', salesCrmController.updateMeeting);
router.post('/meetings/:id/complete', salesCrmController.completeMeeting);
router.post('/meetings/:id/reschedule', salesCrmController.rescheduleMeeting);
router.post('/meetings/:id/cancel', salesCrmController.cancelMeeting);
router.post('/meetings/:id/snooze', salesCrmController.snoozeMeetingPopup);

router.get('/site-visits', siteVisitWorkflowController.list);
router.get('/site-visits/calendar', siteVisitWorkflowController.calendar);
router.get('/site-visits/vehicle-requests', siteVisitWorkflowController.listVehicleRequests);
router.get('/site-visits/:id', siteVisitWorkflowController.get);
router.post('/site-visits/vehicle-requests/:id/approve', siteVisitWorkflowController.approveVehicle);
router.post('/site-visits/vehicle-requests/:id/reject', siteVisitWorkflowController.rejectVehicle);
router.post('/site-visits/:id/assign-vehicle', siteVisitWorkflowController.assignVehicle);
router.patch('/site-visits/:id/assignment', siteVisitWorkflowController.updateAssignment);
router.patch('/site-visits/:id/status', siteVisitWorkflowController.updateStatus);

router.get('/lifecycle/reports', salesLifecycleController.reports);
router.get('/lifecycle/lead', salesLifecycleController.getLeadLifecycle);
router.get('/lifecycle/site-visits/:siteVisitId/timeline', salesLifecycleController.timeline);

router.get('/lifecycle/follow-ups', salesLifecycleController.listFollowUps);
router.post('/lifecycle/follow-ups', salesLifecycleController.createFollowUp);
router.patch('/lifecycle/follow-ups/:id', salesLifecycleController.updateFollowUp);
router.post('/lifecycle/follow-ups/:id/complete', salesLifecycleController.completeFollowUp);
router.post('/lifecycle/follow-ups/:id/reschedule', salesLifecycleController.rescheduleFollowUp);
router.post('/lifecycle/follow-ups/:id/cancel', salesLifecycleController.cancelFollowUp);

router.get('/lifecycle/negotiations', salesLifecycleController.listNegotiations);
router.post('/lifecycle/negotiations', salesLifecycleController.createNegotiation);
router.patch('/lifecycle/negotiations/:id', salesLifecycleController.updateNegotiation);

router.get('/lifecycle/documents', salesLifecycleController.listDocuments);
router.post('/lifecycle/documents', salesLifecycleController.createDocument);
router.post('/lifecycle/registration/complete', salesLifecycleController.completeRegistration);

router.get('/notifications', salesCrmController.listNotifications);
router.patch('/notifications/:id/read', salesCrmController.markNotificationRead);
router.patch('/notifications/read-all', salesCrmController.markAllNotificationsRead);

module.exports = router;
