'use strict';
const propertyBookingService = require('../services/propertyBookingService');

class PropertyBookingController {
  async createWebsite(req, res, next) {
    try {
      const booking = await propertyBookingService.createFromWebsite(req.params.uuid, req.body);
      return res.status(201).json({
        success: true,
        message: 'Booking request submitted successfully.',
        data: booking
      });
    } catch (error) {
      if (error.message === 'PROPERTY_NOT_FOUND') {
        return res.status(404).json({ success: false, message: 'Property not found.', errors: [] });
      }
      next(error);
    }
  }

  async listAdmin(req, res, next) {
    try {
      const result = await propertyBookingService.list(req.query);
      return res.status(200).json({
        success: true,
        message: 'Property booking requests retrieved successfully.',
        data: result
      });
    } catch (error) {
      next(error);
    }
  }

  async getById(req, res, next) {
    try {
      const booking = await propertyBookingService.getById(req.params.id);
      return res.status(200).json({
        success: true,
        message: 'Property booking request retrieved successfully.',
        data: booking
      });
    } catch (error) {
      if (error.message === 'BOOKING_NOT_FOUND') {
        return res.status(404).json({ success: false, message: 'Booking request not found.', errors: [] });
      }
      next(error);
    }
  }

  async update(req, res, next) {
    try {
      const booking = await propertyBookingService.update(req.params.id, req.body);
      return res.status(200).json({
        success: true,
        message: 'Property booking request updated successfully.',
        data: booking
      });
    } catch (error) {
      if (error.message === 'BOOKING_NOT_FOUND') {
        return res.status(404).json({ success: false, message: 'Booking request not found.', errors: [] });
      }
      next(error);
    }
  }
}

module.exports = new PropertyBookingController();
