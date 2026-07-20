'use strict';

const siteVisitService = require('../services/siteVisitService');

class SiteVisitController {
  async createWebsite(req, res, next) {
    try {
      const result = await siteVisitService.createFromWebsite(req.body);
      return res.status(201).json({
        success: true,
        message: 'Site visit scheduled successfully. Our team will contact you shortly.',
        data: result,
      });
    } catch (error) {
      next(error);
    }
  }
}

module.exports = new SiteVisitController();
