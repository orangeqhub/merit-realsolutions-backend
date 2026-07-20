'use strict';

const financialSummaryService = require('../services/financialSummaryService');

class FinancialReportsController {
  async reports(req, res, next) {
    try {
      const data = await financialSummaryService.getReports(req.query);
      return res.json({ success: true, message: 'Financial reports retrieved.', data });
    } catch (error) {
      return next(error);
    }
  }

  async bookingSummary(req, res, next) {
    try {
      const data = await financialSummaryService.forBooking(req.params.bookingId);
      return res.json({ success: true, message: 'Booking financial summary retrieved.', data });
    } catch (error) {
      if (error.message === 'BOOKING_NOT_FOUND') {
        return res.status(404).json({ success: false, message: 'Booking not found.', errors: [] });
      }
      return next(error);
    }
  }
}

module.exports = new FinancialReportsController();
