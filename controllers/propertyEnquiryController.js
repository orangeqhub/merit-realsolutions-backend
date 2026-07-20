'use strict';
const propertyEnquiryService = require('../services/propertyEnquiryService');

class PropertyEnquiryController {
  async createWebsite(req, res, next) {
    try {
      const customerUser = req.user?.role === 'CUSTOMER' ? req.user : null;
      const enquiry = await propertyEnquiryService.createFromWebsite(req.params.uuid, req.body, customerUser);
      return res.status(201).json({
        success: true,
        message: enquiry.siteVisit
          ? 'Enquiry and site visit request submitted successfully.'
          : 'Enquiry submitted successfully.',
        data: enquiry
      });
    } catch (error) {
      if (error.message === 'PROPERTY_NOT_FOUND') {
        return res.status(404).json({ success: false, message: 'Property not found.', errors: [] });
      }
      next(error);
    }
  }

  async createAdmin(req, res, next) {
    try {
      const { propertyId, ...payload } = req.body;
      const enquiry = await propertyEnquiryService.createFromAdmin(propertyId, payload, req.user);
      return res.status(201).json({
        success: true,
        message: enquiry.siteVisit
          ? 'Enquiry and site visit request submitted successfully.'
          : 'Enquiry submitted successfully.',
        data: enquiry,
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
      const result = await propertyEnquiryService.list(req.query);
      return res.status(200).json({
        success: true,
        message: 'Property enquiries retrieved successfully.',
        data: result
      });
    } catch (error) {
      next(error);
    }
  }

  async getById(req, res, next) {
    try {
      const enquiry = await propertyEnquiryService.getById(req.params.id);
      return res.status(200).json({
        success: true,
        message: 'Property enquiry retrieved successfully.',
        data: enquiry
      });
    } catch (error) {
      if (error.message === 'ENQUIRY_NOT_FOUND') {
        return res.status(404).json({ success: false, message: 'Enquiry not found.', errors: [] });
      }
      next(error);
    }
  }

  async update(req, res, next) {
    try {
      const enquiry = await propertyEnquiryService.update(req.params.id, req.body);
      return res.status(200).json({
        success: true,
        message: 'Property enquiry updated successfully.',
        data: enquiry
      });
    } catch (error) {
      if (error.message === 'ENQUIRY_NOT_FOUND') {
        return res.status(404).json({ success: false, message: 'Enquiry not found.', errors: [] });
      }
      next(error);
    }
  }
}

module.exports = new PropertyEnquiryController();
