'use strict';

const adminDashboardService = require('../services/adminDashboardService');

class AdminDashboardController {
  async overview(req, res, next) {
    try {
      const data = await adminDashboardService.getOverview();
      return res.json({ success: true, message: 'Admin dashboard retrieved.', data });
    } catch (error) {
      return next(error);
    }
  }
}

module.exports = new AdminDashboardController();
