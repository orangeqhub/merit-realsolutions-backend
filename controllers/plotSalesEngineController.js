'use strict';

const plotSalesEngine = require('../services/plotSalesEngine');

class PlotSalesEngineController {
  async createWebsiteReservation(req, res, next) {
    try {
      const reservation = await plotSalesEngine.reservationService.createReservation(
        {
          ...req.body,
          source: 'WEBSITE',
          customerUserId: req.user?.role === 'CUSTOMER' ? req.user.id : null,
        },
        req.user || null
      );

      return res.status(201).json({
        success: true,
        message: 'Plot reservation created successfully.',
        data: reservation,
      });
    } catch (error) {
      return next(error);
    }
  }

  async createAdminReservation(req, res, next) {
    try {
      const reservation = await plotSalesEngine.reservationService.createReservation(
        {
          ...req.body,
          source: req.body.source || 'ADMIN',
          autoApprove: Boolean(req.body.autoApprove),
        },
        req.user
      );

      return res.status(201).json({
        success: true,
        message: 'Plot reservation created.',
        data: reservation,
      });
    } catch (error) {
      return next(error);
    }
  }

  async approveReservation(req, res, next) {
    try {
      const reservation = await plotSalesEngine.reservationService.approveReservation(
        req.params.reservationId,
        req.user
      );
      return res.json({
        success: true,
        message: 'Reservation approved.',
        data: reservation,
      });
    } catch (error) {
      return next(error);
    }
  }

  async cancelReservation(req, res, next) {
    try {
      const reservation = await plotSalesEngine.reservationService.cancelReservation(
        req.params.reservationId,
        req.user,
        req.body.reason
      );
      return res.json({
        success: true,
        message: 'Reservation cancelled.',
        data: reservation,
      });
    } catch (error) {
      return next(error);
    }
  }

  async listReservations(req, res, next) {
    try {
      const reservations = await plotSalesEngine.reservationService.list({
        ...req.query,
        assigneeUserId: req.query.mine === 'true' ? req.user.id : req.query.assigneeUserId,
      });
      return res.json({
        success: true,
        message: 'Reservations retrieved.',
        data: reservations,
      });
    } catch (error) {
      return next(error);
    }
  }

  async getReservation(req, res, next) {
    try {
      const reservation = await plotSalesEngine.reservationService.getById(req.params.reservationId);
      return res.json({
        success: true,
        message: 'Reservation retrieved.',
        data: reservation,
      });
    } catch (error) {
      return next(error);
    }
  }

  async convertToBooking(req, res, next) {
    try {
      const booking = await plotSalesEngine.bookingService.convertReservationToBooking(
        req.params.reservationId,
        req.body,
        req.user
      );
      return res.status(201).json({
        success: true,
        message: 'Booking created from reservation.',
        data: booking,
      });
    } catch (error) {
      return next(error);
    }
  }

  async getPlotBooking(req, res, next) {
    try {
      const data = await plotSalesEngine.bookingService.getPlotBooking(req.params.bookingId);
      return res.json({
        success: true,
        message: 'Plot booking retrieved.',
        data,
      });
    } catch (error) {
      return next(error);
    }
  }

  async listPlotBookings(req, res, next) {
    try {
      const data = await plotSalesEngine.bookingService.listPlotBookings(req.query);
      return res.json({
        success: true,
        message: 'Plot bookings retrieved.',
        data,
      });
    } catch (error) {
      return next(error);
    }
  }

  async updateBookingStatus(req, res, next) {
    try {
      const booking = await plotSalesEngine.bookingService.updatePlotBookingStatus(
        req.params.bookingId,
        req.body.status,
        req.user
      );
      return res.json({
        success: true,
        message: 'Booking status updated.',
        data: booking,
      });
    } catch (error) {
      return next(error);
    }
  }

  async getPlotTimeline(req, res, next) {
    try {
      const plotLifecycleService = plotSalesEngine.plotLifecycleService;
      const plot = await plotLifecycleService.findPlotByRef(req.params.plotRef);
      const timeline = await plotSalesEngine.timelineService.listByPlot(plot.id, {
        customerVisibleOnly: req.query.customer === 'true',
      });
      return res.json({
        success: true,
        message: 'Plot timeline retrieved.',
        data: timeline,
      });
    } catch (error) {
      return next(error);
    }
  }

  async uploadDocument(req, res, next) {
    try {
      const document = await plotSalesEngine.documentService.uploadDocument(req.body, req.user);
      return res.status(201).json({
        success: true,
        message: 'Document uploaded.',
        data: document,
      });
    } catch (error) {
      return next(error);
    }
  }

  async getDashboard(req, res, next) {
    try {
      const data = await plotSalesEngine.dashboardService.getOverview();
      return res.json({
        success: true,
        message: 'Plot sales dashboard retrieved.',
        data,
      });
    } catch (error) {
      return next(error);
    }
  }

  async processExpiry(req, res, next) {
    try {
      const result = await plotSalesEngine.reservationService.processExpiredReservations();
      return res.json({
        success: true,
        message: 'Reservation expiry processed.',
        data: result,
      });
    } catch (error) {
      return next(error);
    }
  }
}

module.exports = new PlotSalesEngineController();
