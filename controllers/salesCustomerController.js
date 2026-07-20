'use strict';

const salesCustomerService = require('../services/salesCustomerService');
const userService = require('../services/userService');

function mapError(error, res, next) {
  const map = {
    CUSTOMER_NOT_FOUND: [404, 'Customer not found.'],
    USER_NOT_FOUND: [404, 'Customer not found.'],
    ACCESS_DENIED: [403, 'Access denied.'],
    CREATE_NOT_ALLOWED: [403, 'You cannot create customers.'],
    MOBILE_ALREADY_EXISTS: [409, 'A user with this mobile number already exists.'],
    USERNAME_ALREADY_EXISTS: [409, 'This username is already taken.'],
    INVALID_STATUS: [400, 'Invalid status.'],
  };

  if (map[error.message]) {
    const [status, message] = map[error.message];
    return res.status(status).json({ success: false, message, errors: [] });
  }

  return next(error);
}

class SalesCustomerController {
  async list(req, res, next) {
    try {
      const data = await salesCustomerService.listCustomers(req.user, req.query);
      return res.json({ success: true, message: 'Customers retrieved successfully.', data });
    } catch (error) {
      return mapError(error, res, next);
    }
  }

  async getById(req, res, next) {
    try {
      const profile = req.query.profile === 'true';
      const data = profile
        ? await salesCustomerService.getCustomerProfile(req.user, req.params.id)
        : await salesCustomerService.getCustomerById(req.user, req.params.id);
      return res.json({ success: true, message: 'Customer retrieved successfully.', data });
    } catch (error) {
      return mapError(error, res, next);
    }
  }

  async create(req, res, next) {
    try {
      const data = await salesCustomerService.createCustomer(req.user, req.body);
      return res.status(201).json({ success: true, message: 'Customer created successfully.', data });
    } catch (error) {
      return mapError(error, res, next);
    }
  }

  async update(req, res, next) {
    try {
      const data = await salesCustomerService.updateCustomer(req.user, req.params.id, req.body);
      return res.json({ success: true, message: 'Customer updated successfully.', data });
    } catch (error) {
      return mapError(error, res, next);
    }
  }

  async setStatus(req, res, next) {
    try {
      const data = await salesCustomerService.setCustomerStatus(req.user, req.params.id, req.body.status);
      return res.json({ success: true, message: 'Customer status updated successfully.', data });
    } catch (error) {
      return mapError(error, res, next);
    }
  }

  async resetPassword(req, res, next) {
    try {
      const data = await salesCustomerService.resetCustomerPassword(req.user, req.params.id, req.body);
      return res.json({ success: true, message: 'Customer password updated successfully.', data });
    } catch (error) {
      return mapError(error, res, next);
    }
  }

  async whatsAppShare(req, res, next) {
    try {
      const data = userService.prepareWhatsAppPayload(req.params.id, req.user);
      return res.json({ success: true, message: 'WhatsApp share prepared.', data });
    } catch (error) {
      return next(error);
    }
  }
}

module.exports = new SalesCustomerController();
