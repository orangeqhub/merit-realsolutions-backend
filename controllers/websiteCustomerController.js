'use strict';

const websiteCustomerService = require('../services/websiteCustomerService');

class WebsiteCustomerController {
  async register(req, res, next) {
    try {
      const data = await websiteCustomerService.registerFromWebsite(req.body);
      return res.status(201).json({
        success: true,
        message: 'Customer account created successfully. Please log in with the credentials below.',
        data,
      });
    } catch (error) {
      if (error.message === 'CUSTOMER_ALREADY_EXISTS') {
        return res.status(409).json({
          success: false,
          message: 'An account with this mobile number already exists. Please log in to continue.',
          errors: [],
        });
      }
      if (error.message === 'SYSTEM_ADMIN_NOT_FOUND') {
        return res.status(503).json({
          success: false,
          message: 'Registration is temporarily unavailable. Please contact support.',
          errors: [],
        });
      }
      next(error);
    }
  }
}

module.exports = new WebsiteCustomerController();
