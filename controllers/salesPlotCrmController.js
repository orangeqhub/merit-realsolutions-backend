'use strict';

const salesPlotCrmService = require('../services/salesPlotCrmService');
const salesCrmService = require('../services/salesCrmService');
const salesCustomerService = require('../services/salesCustomerService');

function handleError(error, res, next) {
  if (error.status === 400 || error.message?.includes('required') || error.message?.includes('must')) {
    return res.status(400).json({ success: false, message: error.message, errors: [] });
  }
  if (error.message === 'LEAD_NOT_FOUND' || error.message === 'RESERVATION_NOT_FOUND' || error.message === 'BOOKING_NOT_FOUND' || error.message === 'FOLLOWUP_NOT_FOUND' || error.message === 'CUSTOMER_NOT_FOUND') {
    return res.status(404).json({ success: false, message: error.message.replace(/_/g, ' ').toLowerCase(), errors: [] });
  }
  if (error.message === 'FORBIDDEN' || error.message === 'SALES_USER_NOT_FOUND') {
    return res.status(403).json({ success: false, message: 'Access denied.', errors: [] });
  }
  if (error.status) {
    return res.status(error.status).json({ success: false, message: error.message, errors: [] });
  }
  return next(error);
}

class SalesPlotCrmController {
  async reports(req, res, next) {
    try {
      const data = await salesPlotCrmService.getReports(req.user);
      return res.json({ success: true, message: 'Sales reports retrieved.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async listLeads(req, res, next) {
    try {
      const data = await salesPlotCrmService.listLeads(req.user, req.query);
      return res.json({ success: true, message: 'Leads retrieved.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async getLead(req, res, next) {
    try {
      const data = await salesPlotCrmService.getLead(req.user, req.params.leadId);
      return res.json({ success: true, message: 'Lead retrieved.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async updateLead(req, res, next) {
    try {
      const data = await salesPlotCrmService.updateLead(req.user, req.params.leadId, req.body || {});
      return res.json({ success: true, message: 'Lead updated.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async addLeadNote(req, res, next) {
    try {
      const data = await salesPlotCrmService.addLeadNote(req.user, req.params.leadId, req.body || {});
      return res.status(201).json({ success: true, message: 'Note added.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async scheduleFollowUp(req, res, next) {
    try {
      const data = await salesPlotCrmService.scheduleFollowUp(req.user, req.params.leadId, req.body || {});
      return res.status(201).json({ success: true, message: 'Follow-up scheduled.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async completeFollowUp(req, res, next) {
    try {
      const data = await salesPlotCrmService.completeFollowUp(req.user, req.params.followUpId, req.body || {});
      return res.json({ success: true, message: 'Follow-up completed.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async createFollowUp(req, res, next) {
    try {
      const leadId = req.body.leadId || req.params.leadId;
      const data = await salesPlotCrmService.scheduleFollowUp(req.user, leadId, req.body || {});
      return res.status(201).json({ success: true, message: 'Follow-up created.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async transferLead(req, res, next) {
    try {
      const data = await salesPlotCrmService.transferLead(req.user, req.params.leadId, req.body || {});
      return res.json({ success: true, message: 'Lead transferred.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async convertLeadToReservation(req, res, next) {
    try {
      const data = await salesPlotCrmService.convertLeadToReservation(req.user, req.params.leadId, req.body || {});
      return res.status(201).json({ success: true, message: 'Reservation created from lead.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async listReservations(req, res, next) {
    try {
      const data = await salesPlotCrmService.listReservations(req.user, req.query);
      return res.json({ success: true, message: 'Plot reservations retrieved.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async approveReservation(req, res, next) {
    try {
      const data = await salesPlotCrmService.approveReservation(req.user, req.params.reservationId);
      return res.json({ success: true, message: 'Reservation approved.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async rejectReservation(req, res, next) {
    try {
      const data = await salesPlotCrmService.rejectReservation(
        req.user,
        req.params.reservationId,
        req.body?.reason
      );
      return res.json({ success: true, message: 'Reservation rejected.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async extendReservation(req, res, next) {
    try {
      const data = await salesPlotCrmService.extendReservation(
        req.user,
        req.params.reservationId,
        req.body || {}
      );
      return res.json({ success: true, message: 'Reservation extended.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async convertReservation(req, res, next) {
    try {
      const data = await salesPlotCrmService.convertReservationToBooking(
        req.user,
        req.params.reservationId,
        req.body || {}
      );
      return res.status(201).json({ success: true, message: 'Booking created from reservation.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async listPlotBookings(req, res, next) {
    try {
      const data = await salesPlotCrmService.listPlotBookings(req.user, req.query);
      return res.json({ success: true, message: 'Plot bookings retrieved.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async getPlotBooking(req, res, next) {
    try {
      const data = await salesPlotCrmService.getPlotBooking(req.user, req.params.bookingId);
      return res.json({ success: true, message: 'Plot booking retrieved.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async updateBookingStatus(req, res, next) {
    try {
      const data = await salesPlotCrmService.updateBookingStatus(
        req.user,
        req.params.bookingId,
        req.body?.status
      );
      return res.json({ success: true, message: 'Booking status updated.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async collectPayment(req, res, next) {
    try {
      const data = await salesPlotCrmService.collectPayment(
        req.user,
        req.params.bookingId,
        req.body || {}
      );
      return res.status(201).json({ success: true, message: 'Payment recorded.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async paymentFollowUps(req, res, next) {
    try {
      const items = await salesPlotCrmService.listPaymentFollowUps(req.user);
      const commission = await salesCrmService.listPartnerPayments(req.user);
      return res.json({
        success: true,
        message: 'Payment follow-ups retrieved.',
        data: {
          items,
          summary: commission.summary,
        },
      });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async customerPlotProfile(req, res, next) {
    try {
      const data = await salesPlotCrmService.getCustomerPlotProfile(req.user, req.params.customerId);
      return res.json({ success: true, message: 'Customer plot profile retrieved.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async enrichedCustomerProfile(req, res, next) {
    try {
      const profile = await salesCustomerService.getCustomerProfile(req.user, req.params.customerId);
      const plot = await salesPlotCrmService.getCustomerPlotProfile(req.user, req.params.customerId).catch(() => null);
      return res.json({
        success: true,
        message: 'Customer profile retrieved.',
        data: {
          ...profile,
          plotReservations: plot?.reservations || [],
          plotBookings: plot?.bookings || [],
          plotPayments: plot?.payments || [],
          plotTimeline: plot?.timeline || [],
        },
      });
    } catch (error) {
      return handleError(error, res, next);
    }
  }
}

module.exports = new SalesPlotCrmController();
