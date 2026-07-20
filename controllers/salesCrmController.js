'use strict';
const salesCrmService = require('../services/salesCrmService');
const salesTeamPerformanceService = require('../services/salesTeamPerformanceService');
const meetingManagementService = require('../services/meetingManagementService');

function handleError(error, res, next) {
  const map = {
    PROPERTY_NOT_FOUND: [404, 'Property not found.'],
    CUSTOMER_NOT_FOUND: [404, 'Customer not found.'],
    LEAD_NOT_FOUND: [404, 'Lead not found.'],
    MEETING_NOT_FOUND: [404, 'Meeting not found.'],
    NOTIFICATION_NOT_FOUND: [404, 'Notification not found.'],
    SALES_USER_NOT_FOUND: [404, 'Sales user profile not found.'],
    INVALID_ASSIGNEE: [400, 'Invalid assignee. Must be an active sales team member.'],
    INVALID_VENTURE_ASSIGNMENT: [400, 'Venture assignment requires ventureRef, ventureName, and assigneeUserId.'],
    INVALID_AREA_ASSIGNMENT: [400, 'Area assignment requires assigneeUserId and state.'],
    DUPLICATE_AREA_ASSIGNMENT: [409, 'This area is already assigned to the selected user.'],
    AREA_ASSIGNMENT_NOT_FOUND: [404, 'Area assignment not found.'],
    INVALID_COMMISSION_CONFIG: [400, 'Commission configuration requires userId, commissionType, and commissionValue.'],
    INVALID_COMMISSION_TYPE: [400, 'Invalid commission type.'],
    INVALID_SALES_USER: [400, 'Commission can only be configured for sales team members.'],
    INVALID_LEAD_STATUS: [400, 'Invalid lead status.'],
    INVALID_MEETING_OUTCOME: [400, 'Invalid meeting outcome.'],
    MEETING_OUTCOME_REQUIRED: [400, 'Meeting outcome is required to complete a meeting.'],
    CREATE_NOT_ALLOWED: [403, 'You cannot create this user.'],
  };
  if (map[error.message]) {
    const [status, message] = map[error.message];
    return res.status(status).json({ success: false, message, errors: [] });
  }
  return next(error);
}

class SalesCrmController {
  async dashboard(req, res, next) {
    try {
      const data = await salesCrmService.getAdminDashboardStats();
      return res.json({ success: true, message: 'Dashboard stats retrieved.', data });
    } catch (error) {
      next(error);
    }
  }

  async listPropertyAssignments(req, res, next) {
    try {
      const data = await salesCrmService.listPropertyAssignments(req.query);
      return res.json({ success: true, message: 'Property assignments retrieved.', data });
    } catch (error) {
      next(error);
    }
  }

  async assignProperty(req, res, next) {
    try {
      const data = await salesCrmService.assignProperty(
        req.params.propertyId,
        req.body,
        req.user.id
      );
      return res.json({ success: true, message: 'Property assigned successfully.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async propertyHistory(req, res, next) {
    try {
      const data = await salesCrmService.getPropertyAssignmentHistory(req.params.propertyId);
      return res.json({ success: true, message: 'Assignment history retrieved.', data });
    } catch (error) {
      next(error);
    }
  }

  async listVentureAssignments(req, res, next) {
    try {
      const data = await salesCrmService.listVentureAssignments(req.query);
      return res.json({ success: true, message: 'Venture assignments retrieved.', data });
    } catch (error) {
      next(error);
    }
  }

  async assignVenture(req, res, next) {
    try {
      const data = await salesCrmService.assignVenture(req.body, req.user.id);
      return res.json({ success: true, message: 'Venture assigned successfully.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async listVentureCatalog(req, res, next) {
    try {
      const ventureCatalogController = require('./ventureCatalogController');
      return ventureCatalogController.list(req, res, next);
    } catch (error) {
      return next(error);
    }
  }

  async listCustomers(req, res, next) {
    try {
      const data = await salesCrmService.listCustomers(req.query, req.user);
      return res.json({ success: true, message: 'Customers retrieved.', data });
    } catch (error) {
      next(error);
    }
  }

  async createCustomer(req, res, next) {
    try {
      const data = await salesCrmService.createCustomer(req.body, req.user);
      return res.status(201).json({ success: true, message: 'Customer created.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async listCustomerAssignments(req, res, next) {
    try {
      const data = await salesCrmService.listCustomerAssignments(req.query);
      return res.json({ success: true, message: 'Customer assignments retrieved.', data });
    } catch (error) {
      next(error);
    }
  }

  async assignCustomer(req, res, next) {
    try {
      const data = await salesCrmService.assignCustomer(
        req.params.customerId,
        req.body,
        req.user.id
      );
      return res.json({ success: true, message: 'Customer assigned successfully.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async listLeads(req, res, next) {
    try {
      const data = await salesCrmService.listLeads(req.query);
      return res.json({ success: true, message: 'Leads retrieved.', data });
    } catch (error) {
      next(error);
    }
  }

  async getLead(req, res, next) {
    try {
      const data = await salesCrmService.getLeadById(req.params.id);
      return res.json({ success: true, message: 'Lead retrieved.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async createLead(req, res, next) {
    try {
      const data = await salesCrmService.createLead(req.body, req.user.id);
      return res.status(201).json({ success: true, message: 'Lead created.', data });
    } catch (error) {
      next(error);
    }
  }

  async importLeads(req, res, next) {
    try {
      const data = await salesCrmService.importLeads(req.body.leads || [], req.user.id);
      return res.status(201).json({ success: true, message: 'Leads imported.', data });
    } catch (error) {
      next(error);
    }
  }

  async assignLead(req, res, next) {
    try {
      const data = await salesCrmService.assignLead(req.params.id, req.body, req.user.id);
      return res.json({ success: true, message: 'Lead assigned successfully.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async updateLead(req, res, next) {
    try {
      const data = await salesCrmService.updateLead(req.params.id, req.body, req.user?.id);
      return res.json({ success: true, message: 'Lead updated.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async listFollowups(req, res, next) {
    try {
      const data = await salesCrmService.listFollowups(req.query);
      return res.json({ success: true, message: 'Follow ups retrieved.', data });
    } catch (error) {
      next(error);
    }
  }

  async createFollowup(req, res, next) {
    try {
      const data = await salesCrmService.createFollowup(
        req.params.leadId,
        req.body,
        req.user.id
      );
      return res.status(201).json({ success: true, message: 'Follow up created.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async listMeetings(req, res, next) {
    try {
      const data = await salesCrmService.listMeetings(req.query);
      return res.json({ success: true, message: 'Meetings retrieved.', data });
    } catch (error) {
      next(error);
    }
  }

  async createMeeting(req, res, next) {
    try {
      const data = await salesCrmService.createMeeting(req.body, req.user.id);
      const message = data?.participantCount > 1
        ? `Meeting scheduled with ${data.participantCount} team members.`
        : 'Meeting scheduled.';
      return res.status(201).json({ success: true, message, data });
    } catch (error) {
      next(error);
    }
  }

  async updateMeeting(req, res, next) {
    try {
      const data = await salesCrmService.updateMeeting(req.params.id, req.body, req.user?.id);
      return res.json({ success: true, message: 'Meeting updated.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async completeMeeting(req, res, next) {
    try {
      const data = await meetingManagementService.completeMeeting(
        req.params.id,
        req.body,
        req.user
      );
      return res.json({ success: true, message: 'Meeting completed.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async rescheduleMeeting(req, res, next) {
    try {
      const data = await meetingManagementService.rescheduleMeeting(
        req.params.id,
        req.body,
        req.user?.id
      );
      return res.json({ success: true, message: 'Meeting rescheduled.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async cancelMeeting(req, res, next) {
    try {
      const data = await meetingManagementService.cancelMeeting(
        req.params.id,
        req.user?.id,
        req.body?.reason
      );
      return res.json({ success: true, message: 'Meeting cancelled.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async snoozeMeetingPopup(req, res, next) {
    try {
      const data = await meetingManagementService.snoozePopup(
        req.params.id,
        req.user,
        Number(req.body?.minutes) || 10
      );
      return res.json({ success: true, message: 'Meeting reminder snoozed.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async meetingPopups(req, res, next) {
    try {
      const items = await meetingManagementService.getActivePopups(req.user);
      return res.json({ success: true, message: 'Active meeting popups retrieved.', data: { items } });
    } catch (error) {
      return next(error);
    }
  }

  async listNotifications(req, res, next) {
    try {
      const data = await salesCrmService.listNotifications(req.query, req.user);
      return res.json({ success: true, message: 'Notifications retrieved.', data });
    } catch (error) {
      next(error);
    }
  }

  async markNotificationRead(req, res, next) {
    try {
      const data = await salesCrmService.markNotificationRead(req.params.id, req.user);
      return res.json({ success: true, message: 'Notification marked as read.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async markAllNotificationsRead(req, res, next) {
    try {
      const data = await salesCrmService.markAllNotificationsRead(null, null, req.user);
      return res.json({ success: true, message: 'All notifications marked as read.', data });
    } catch (error) {
      next(error);
    }
  }

  async performance(req, res, next) {
    try {
      const data = await salesTeamPerformanceService.listPerformance(req.user, req.query);
      return res.json({ success: true, message: 'Performance data retrieved.', data });
    } catch (error) {
      next(error);
    }
  }

  async performanceCustomers(req, res, next) {
    try {
      const data = await salesTeamPerformanceService.listCustomersForUser(req.params.userId);
      return res.json({ success: true, message: 'Sales team customers retrieved.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async performanceProfile(req, res, next) {
    try {
      const data = await salesTeamPerformanceService.getProfile(req.user, req.params.userId);
      return res.json({ success: true, message: 'Sales team profile retrieved.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async performanceTeam(req, res, next) {
    try {
      const data = await salesTeamPerformanceService.getTeamHierarchy(req.user, req.params.userId);
      return res.json({ success: true, message: 'Sales team hierarchy retrieved.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async performanceExport(req, res, next) {
    try {
      const payload = await salesTeamPerformanceService.exportPerformance(req.user, req.query);
      res.setHeader('Content-Type', payload.contentType);
      res.setHeader('Content-Disposition', `attachment; filename="${payload.filename}"`);
      return res.send(payload.body);
    } catch (error) {
      next(error);
    }
  }

  async partnerDashboard(req, res, next) {
    try {
      const data = await salesCrmService.getPartnerDashboard(req.user);
      return res.json({ success: true, message: 'Sales dashboard retrieved.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async partnerNotifications(req, res, next) {
    try {
      const data = await salesCrmService.listPartnerNotifications(req.user, req.query);
      return res.json({ success: true, message: 'Notifications retrieved.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async partnerProperties(req, res, next) {
    try {
      console.log('[SalesPortal] GET /properties', {
        userId: req.user?.id,
        role: req.user?.role,
        employeeCode: req.user?.employeeCode,
      });
      const data = await salesCrmService.listPartnerProperties(req.user);
      return res.json({ success: true, message: 'Assigned properties retrieved.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async partnerCapabilities(req, res, next) {
    try {
      const data = salesCrmService.getPartnerCapabilities(req.user);
      return res.json({ success: true, message: 'Sales portal capabilities retrieved.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async partnerBookings(req, res, next) {
    try {
      const data = await salesCrmService.listPartnerBookings(req.user, req.query);
      return res.json({ success: true, message: 'Bookings retrieved.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async partnerBookingDetail(req, res, next) {
    try {
      const data = await salesCrmService.getPartnerBookingDetail(req.user, req.params.bookingId);
      return res.json({ success: true, message: 'Booking details retrieved.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async partnerFollowUps(req, res, next) {
    try {
      const data = await salesCrmService.listPartnerFollowUps(req.user, req.query);
      return res.json({ success: true, message: 'Follow-ups retrieved.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async partnerPayments(req, res, next) {
    try {
      const data = await salesCrmService.listPartnerPayments(req.user);
      return res.json({ success: true, message: 'Payments retrieved.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async partnerVentures(req, res, next) {
    try {
      const data = await salesCrmService.listPartnerVentures(req.user);
      return res.json({ success: true, message: 'Assigned ventures retrieved.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async partnerCustomers(req, res, next) {
    try {
      const data = await salesCrmService.listPartnerCustomers(req.user);
      return res.json({ success: true, message: 'Assigned customers retrieved.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async partnerLeads(req, res, next) {
    try {
      const data = await salesCrmService.listPartnerLeads(req.user, req.query);
      return res.json({ success: true, message: 'Leads retrieved.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async partnerMeetings(req, res, next) {
    try {
      const data = await salesCrmService.listPartnerMeetings(req.user, req.query);
      return res.json({ success: true, message: 'Meetings retrieved.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async partnerCreateMeeting(req, res, next) {
    try {
      const data = await salesCrmService.createPartnerMeeting(req.user, req.body);
      return res.status(201).json({ success: true, message: 'Meeting scheduled.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async partnerTeam(req, res, next) {
    try {
      const teamView = req.query.teamView || req.query.view || null;
      const data = await salesCrmService.listPartnerTeam(req.user, teamView);
      return res.json({ success: true, message: 'Team members retrieved.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async partnerPerformance(req, res, next) {
    try {
      const data = await salesCrmService.getPartnerPerformanceSummary(req.user);
      return res.json({ success: true, message: 'Performance summary retrieved.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async partnerMarkNotificationRead(req, res, next) {
    try {
      const data = await salesCrmService.markPartnerNotificationRead(req.user, req.params.id);
      return res.json({ success: true, message: 'Notification marked as read.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async partnerMarkAllNotificationsRead(req, res, next) {
    try {
      const data = await salesCrmService.markAllPartnerNotificationsRead(req.user);
      return res.json({ success: true, message: 'All notifications marked as read.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async listAreaAssignments(req, res, next) {
    try {
      const data = await salesCrmService.listAreaAssignments(req.query);
      return res.json({ success: true, message: 'Area assignments retrieved.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async assignArea(req, res, next) {
    try {
      const data = await salesCrmService.assignArea(req.body, req.user.id);
      return res.json({ success: true, message: 'Area assigned successfully.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async unassignArea(req, res, next) {
    try {
      const data = await salesCrmService.unassignArea(req.params.id, req.user.id);
      return res.json({ success: true, message: 'Area assignment removed.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async assignedInventory(req, res, next) {
    try {
      const userId = req.params.userId || req.user.id;
      const data = await salesCrmService.getAssignedInventory(Number(userId));
      return res.json({ success: true, message: 'Assigned inventory retrieved.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async partnerInventory(req, res, next) {
    try {
      const data = await salesCrmService.getAssignedInventory(req.user.id);
      return res.json({ success: true, message: 'Assigned inventory retrieved.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async partnerAreas(req, res, next) {
    try {
      const data = await salesCrmService.listPartnerAreas(req.user);
      return res.json({ success: true, message: 'Assigned areas retrieved.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async listCommissionConfigs(req, res, next) {
    try {
      const salesCommissionService = require('../services/salesCommissionService');
      const data = await salesCommissionService.listConfigs(req.query);
      return res.json({ success: true, message: 'Commission configurations retrieved.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async upsertCommissionConfig(req, res, next) {
    try {
      const salesCommissionService = require('../services/salesCommissionService');
      const data = await salesCommissionService.upsertConfig(req.body, req.user.id);
      return res.json({ success: true, message: 'Commission configuration saved.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async commissionReport(req, res, next) {
    try {
      const salesCommissionService = require('../services/salesCommissionService');
      const data = await salesCommissionService.getCommissionReport(req.query);
      return res.json({ success: true, message: 'Commission report retrieved.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async revenueReport(req, res, next) {
    try {
      const salesCommissionService = require('../services/salesCommissionService');
      const data = await salesCommissionService.getRevenueReport(req.query);
      return res.json({ success: true, message: 'Revenue report retrieved.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async partnerCommissions(req, res, next) {
    try {
      const salesCommissionService = require('../services/salesCommissionService');
      const data = await salesCommissionService.listUserTransactions(req.user.id, req.query);
      return res.json({ success: true, message: 'Commission transactions retrieved.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }
}

module.exports = new SalesCrmController();
