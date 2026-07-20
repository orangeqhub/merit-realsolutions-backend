'use strict';
const paymentService = require('../services/paymentService');

class PaymentController {
  async initiate(req, res, next) {
    try {
      const result = await paymentService.initiate(req.body);
      return res.status(200).json({
        success: true,
        message: 'Payment initiated successfully.',
        data: result
      });
    } catch (error) {
      if (error.message === 'BOOKING_NOT_FOUND') {
        return res.status(404).json({ success: false, message: 'Booking not found.', errors: [] });
      }
      if (error.message === 'BOOKING_NOT_PAYABLE') {
        return res.status(400).json({ success: false, message: 'Booking is not awaiting payment.', errors: [] });
      }
      next(error);
    }
  }

  async confirm(req, res, next) {
    try {
      const result = await paymentService.confirm(req.body);
      return res.status(200).json({
        success: result.success !== false,
        message: result.success === false
          ? 'Payment failed.'
          : 'Payment confirmed successfully.',
        data: result
      });
    } catch (error) {
      if (error.message === 'BOOKING_NOT_FOUND') {
        return res.status(404).json({ success: false, message: 'Booking not found.', errors: [] });
      }
      if (error.message === 'BOOKING_NOT_PAYABLE') {
        return res.status(400).json({ success: false, message: 'Booking is not awaiting payment.', errors: [] });
      }
      next(error);
    }
  }
}

module.exports = new PaymentController();
