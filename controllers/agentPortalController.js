'use strict';

const agentPortalService = require('../services/agentPortalService');

function handleError(error, res, next) {
  const map = {
    AGENT_ALREADY_EXISTS: [409, 'An agent account with this mobile or email already exists.'],
    SYSTEM_ADMIN_NOT_FOUND: [503, 'Registration is temporarily unavailable.'],
    AGENT_NOT_FOUND: [404, 'Agent account not found.'],
    ACCOUNT_PENDING_APPROVAL: [403, 'Your agent account is pending admin approval.'],
    FORBIDDEN: [403, 'Access denied.'],
    CUSTOMER_NOT_FOUND: [404, 'Customer not found.'],
    ACCESS_DENIED: [403, 'Access denied.'],
    CREATE_NOT_ALLOWED: [403, 'You are not allowed to create this record.'],
  };

  if (map[error.message]) {
    const [status, message] = map[error.message];
    return res.status(status).json({ success: false, message, errors: [] });
  }
  if (error.status) {
    return res.status(error.status).json({ success: false, message: error.message, errors: [] });
  }
  return next(error);
}

class AgentPortalController {
  async register(req, res, next) {
    try {
      const data = await agentPortalService.register(req.body || {});
      return res.status(201).json({
        success: true,
        message: data.message,
        data,
      });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async forgotPassword(req, res, next) {
    try {
      const data = await agentPortalService.forgotPassword(req.body || {});
      return res.json({ success: true, message: data.message, data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async dashboard(req, res, next) {
    try {
      const data = await agentPortalService.getDashboard(req.user);
      return res.json({ success: true, message: 'Agent dashboard retrieved.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async listCustomers(req, res, next) {
    try {
      const data = await agentPortalService.listCustomers(req.user, req.query);
      return res.json({ success: true, message: 'Customers retrieved.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async createCustomer(req, res, next) {
    try {
      const data = await agentPortalService.createCustomer(req.user, req.body || {});
      return res.status(201).json({ success: true, message: 'Customer created.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async getCustomer(req, res, next) {
    try {
      const data = await agentPortalService.getCustomer(req.user, req.params.customerId);
      return res.json({ success: true, message: 'Customer profile retrieved.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async listLeads(req, res, next) {
    try {
      const data = await agentPortalService.listLeads(req.user, req.query);
      return res.json({ success: true, message: 'Leads retrieved.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async listReservations(req, res, next) {
    try {
      const data = await agentPortalService.listReservations(req.user, req.query);
      return res.json({ success: true, message: 'Reservations retrieved.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async createReservation(req, res, next) {
    try {
      const data = await agentPortalService.createReservation(req.user, req.body || {});
      return res.status(201).json({ success: true, message: 'Reservation created.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async extendReservation(req, res, next) {
    try {
      const data = await agentPortalService.requestReservationExtension(
        req.user,
        req.params.reservationId,
        req.body || {}
      );
      return res.json({ success: true, message: 'Extension requested.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async continueBooking(req, res, next) {
    try {
      const data = await agentPortalService.continueBooking(
        req.user,
        req.params.reservationId,
        req.body || {}
      );
      return res.json({ success: true, message: 'Booking created from reservation.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async listBookings(req, res, next) {
    try {
      const data = await agentPortalService.listBookings(req.user, req.query);
      return res.json({ success: true, message: 'Bookings retrieved.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async commissions(req, res, next) {
    try {
      const data = await agentPortalService.getCommissions(req.user);
      return res.json({ success: true, message: 'Commissions retrieved.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async documents(req, res, next) {
    try {
      const data = await agentPortalService.listDocuments(req.user);
      return res.json({ success: true, message: 'Documents retrieved.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async listSiteVisits(req, res, next) {
    try {
      const data = await agentPortalService.listSiteVisits(req.user, req.query);
      return res.json({ success: true, message: 'Site visits retrieved.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async scheduleSiteVisit(req, res, next) {
    try {
      const data = await agentPortalService.scheduleSiteVisit(req.user, req.body || {});
      return res.status(201).json({ success: true, message: 'Site visit scheduled.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async cancelSiteVisit(req, res, next) {
    try {
      const data = await agentPortalService.cancelSiteVisit(
        req.user,
        req.params.meetingId,
        req.body?.reason
      );
      return res.json({ success: true, message: 'Site visit cancelled.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async notifications(req, res, next) {
    try {
      const data = await agentPortalService.listNotifications(req.user, req.query);
      return res.json({ success: true, message: 'Notifications retrieved.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async markNotificationRead(req, res, next) {
    try {
      const data = await agentPortalService.markNotificationRead(req.user, req.params.id);
      return res.json({ success: true, message: 'Notification marked read.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async markAllNotificationsRead(req, res, next) {
    try {
      const data = await agentPortalService.markAllNotificationsRead(req.user);
      return res.json({ success: true, message: 'All notifications marked read.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async listPending(req, res, next) {
    try {
      const data = await agentPortalService.listPendingAgents();
      return res.json({ success: true, message: 'Pending agents retrieved.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async approve(req, res, next) {
    try {
      const data = await agentPortalService.approveAgent(req.params.agentId, req.user);
      return res.json({ success: true, message: 'Agent approved.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }
}

module.exports = new AgentPortalController();
