'use strict';
const bookingService = require('../services/bookingService');
const paymentEligibilityService = require('../services/paymentEligibilityService');

class BookingController {
  async createWebsite(req, res, next) {
    try {
      const booking = await bookingService.createWebsiteBooking(req.body, req.user);
      return res.status(201).json({
        success: true,
        message: 'Booking created successfully. Proceed to payment.',
        data: {
          success: true,
          bookingId: booking.bookingNumber,
          bookingNumber: booking.bookingNumber,
          paymentAmount: booking.paymentAmount,
          redirectUrl: booking.redirectUrl,
          booking
        }
      });
    } catch (error) {
      if (error.message === 'AUTH_REQUIRED') {
        return res.status(401).json({ success: false, message: 'Please log in to continue booking.', errors: [] });
      }
      if (error.message === 'MOBILE_MISMATCH') {
        return res.status(400).json({ success: false, message: 'Booking mobile must match your account mobile number.', errors: [] });
      }
      if (error.message === 'ENTITY_NOT_FOUND') {
        return res.status(404).json({ success: false, message: 'Property not found.', errors: [] });
      }
      if (error.message === 'ENTITY_NOT_AVAILABLE') {
        return res.status(400).json({ success: false, message: 'Property is not available for booking.', errors: [] });
      }
      if (error.message === 'DUPLICATE_BOOKING') {
        return res.status(409).json({
          success: false,
          message: 'An active booking already exists for this mobile number and property.',
          errors: []
        });
      }
      next(error);
    }
  }

  async getPaymentEligibility(req, res, next) {
    try {
      const data = await paymentEligibilityService.evaluateByBookingKey(
        req.params.bookingId,
        req.user || null
      );
      return res.status(200).json({
        success: true,
        message: 'Payment eligibility retrieved.',
        data: {
          canPay: data.canPay,
          reason: data.reason,
          remainingAmount: data.remainingAmount,
          bookingStatus: data.bookingStatus,
          reservationStatus: data.reservationStatus,
          paymentStatus: data.paymentStatus,
        },
      });
    } catch (error) {
      if (error.message === 'BOOKING_NOT_FOUND') {
        return res.status(404).json({ success: false, message: 'Booking not found.', errors: [] });
      }
      if (error.message === 'FORBIDDEN') {
        return res.status(403).json({ success: false, message: 'You are not allowed to view this booking.', errors: [] });
      }
      next(error);
    }
  }

  async getWebsite(req, res, next) {
    try {
      const booking = await bookingService.getWebsiteBooking(req.params.bookingId);
      return res.status(200).json({
        success: true,
        message: 'Booking retrieved successfully.',
        data: booking
      });
    } catch (error) {
      if (error.message === 'BOOKING_NOT_FOUND') {
        return res.status(404).json({ success: false, message: 'Booking not found.', errors: [] });
      }
      next(error);
    }
  }

  async listAdmin(req, res, next) {
    try {
      const result = await bookingService.listAdmin(req.query);
      return res.status(200).json({
        success: true,
        message: 'Bookings retrieved successfully.',
        data: result
      });
    } catch (error) {
      next(error);
    }
  }

  async getAdminDetail(req, res, next) {
    try {
      const data = await bookingService.getAdminDetail(req.params.id);
      return res.status(200).json({
        success: true,
        message: 'Booking detail retrieved successfully.',
        data,
      });
    } catch (error) {
      if (error.message === 'BOOKING_NOT_FOUND') {
        return res.status(404).json({ success: false, message: 'Booking not found.', errors: [] });
      }
      return next(error);
    }
  }

  async updateAdminStatus(req, res, next) {
    try {
      const booking = await bookingService.updateAdminStatus(req.params.id, req.body.status);
      return res.status(200).json({
        success: true,
        message: 'Booking status updated successfully.',
        data: booking
      });
    } catch (error) {
      if (error.message === 'BOOKING_NOT_FOUND') {
        return res.status(404).json({ success: false, message: 'Booking not found.', errors: [] });
      }
      if (error.message === 'INVALID_STATUS') {
        return res.status(400).json({ success: false, message: 'Invalid booking status.', errors: [] });
      }
      next(error);
    }
  }

  async processExpiry(req, res, next) {
    try {
      const result = await bookingService.processExpiry();
      return res.status(200).json({
        success: true,
        message: 'Booking expiry processed.',
        data: result
      });
    } catch (error) {
      next(error);
    }
  }

  async getSettings(req, res, next) {
    try {
      const settings = await bookingService.getSettings();
      return res.status(200).json({
        success: true,
        message: 'Booking settings retrieved successfully.',
        data: settings
      });
    } catch (error) {
      next(error);
    }
  }

  async updateSettings(req, res, next) {
    try {
      const settings = await bookingService.updateSettings(req.body);
      return res.status(200).json({
        success: true,
        message: 'Booking settings updated successfully.',
        data: settings
      });
    } catch (error) {
      next(error);
    }
  }
}

module.exports = new BookingController();
