'use strict';
const propertyService = require('../services/propertyService');

class PropertyController {
  async create(req, res, next) {
    try {
      const property = await propertyService.createProperty(req);
      return res.status(201).json({
        success: true,
        message: 'Property created successfully.',
        data: property
      });
    } catch (error) {
      if (error.message === 'PROPERTY_TYPE_NOT_FOUND') {
        return res.status(400).json({
          success: false,
          message: 'Invalid property type selected.',
          errors: [],
        });
      }
      next(error);
    }
  }

  async update(req, res, next) {
    try {
      const property = await propertyService.updateProperty(req.params.id, req);
      return res.status(200).json({
        success: true,
        message: 'Property updated successfully.',
        data: property
      });
    } catch (error) {
      if (error.message === 'PROPERTY_NOT_FOUND') {
        return res.status(404).json({
          success: false,
          message: 'Property not found.',
          errors: []
        });
      }
      if (error.message === 'PROPERTY_TYPE_NOT_FOUND') {
        return res.status(400).json({
          success: false,
          message: 'Invalid property type selected.',
          errors: [],
        });
      }
      next(error);
    }
  }

  async remove(req, res, next) {
    try {
      const result = await propertyService.deleteProperty(req.params.id);
      return res.status(200).json({
        success: true,
        message: 'Property deleted successfully.',
        data: result
      });
    } catch (error) {
      if (error.message === 'PROPERTY_NOT_FOUND') {
        return res.status(404).json({
          success: false,
          message: 'Property not found.',
          errors: []
        });
      }
      next(error);
    }
  }

  async listAdmin(req, res, next) {
    try {
      const baseUrl = `${req.protocol}://${req.get('host')}`;
      const result = await propertyService.listAdminProperties(req.query, baseUrl);
      return res.status(200).json({
        success: true,
        message: 'Properties retrieved successfully.',
        data: result
      });
    } catch (error) {
      next(error);
    }
  }

  async getById(req, res, next) {
    try {
      const baseUrl = `${req.protocol}://${req.get('host')}`;
      const property = await propertyService.getPropertyById(req.params.id, baseUrl);
      return res.status(200).json({
        success: true,
        message: 'Property retrieved successfully.',
        data: property
      });
    } catch (error) {
      if (error.message === 'PROPERTY_NOT_FOUND') {
        return res.status(404).json({
          success: false,
          message: 'Property not found.',
          errors: []
        });
      }
      next(error);
    }
  }

  async listWebsite(req, res, next) {
    try {
      const baseUrl = `${req.protocol}://${req.get('host')}`;
      const result = await propertyService.listWebsiteProperties(req.query, baseUrl);
      return res.status(200).json({
        success: true,
        message: 'Published properties retrieved successfully.',
        data: result
      });
    } catch (error) {
      next(error);
    }
  }

  async getWebsiteFilters(req, res, next) {
    try {
      const filters = await propertyService.getWebsiteFilterOptions();
      return res.status(200).json({
        success: true,
        message: 'Property filters retrieved successfully.',
        data: filters,
      });
    } catch (error) {
      next(error);
    }
  }

  async getWebsiteByUuid(req, res, next) {
    try {
      const baseUrl = `${req.protocol}://${req.get('host')}`;
      const property = await propertyService.getWebsitePropertyByUuid(req.params.uuid, baseUrl);
      return res.status(200).json({
        success: true,
        message: 'Property details retrieved successfully.',
        data: property
      });
    } catch (error) {
      if (error.message === 'PROPERTY_NOT_FOUND') {
        return res.status(404).json({
          success: false,
          message: 'Property not found.',
          errors: []
        });
      }
      next(error);
    }
  }

  async setAssignment(req, res, next) {
    try {
      const baseUrl = `${req.protocol}://${req.get('host')}`;
      const property = await propertyService.setAssignment(req.params.id, req.body, req.user.id, baseUrl);
      return res.status(200).json({
        success: true,
        message: 'Property assignment updated successfully.',
        data: property
      });
    } catch (error) {
      if (error.message === 'PROPERTY_NOT_FOUND') {
        return res.status(404).json({ success: false, message: 'Property not found.', errors: [] });
      }
      if (error.message === 'ASSIGNEE_NOT_FOUND') {
        return res.status(404).json({ success: false, message: 'Assignee user not found.', errors: [] });
      }
      if (error.message === 'INVALID_ASSIGNEE') {
        return res.status(400).json({
          success: false,
          message: 'Invalid assignee. Must be an active sales team member.',
          errors: []
        });
      }
      next(error);
    }
  }

  async removeAssignment(req, res, next) {
    try {
      const baseUrl = `${req.protocol}://${req.get('host')}`;
      const property = await propertyService.removeAssignment(req.params.id, baseUrl);
      return res.status(200).json({
        success: true,
        message: 'Property assignment removed successfully.',
        data: property
      });
    } catch (error) {
      if (error.message === 'PROPERTY_NOT_FOUND') {
        return res.status(404).json({ success: false, message: 'Property not found.', errors: [] });
      }
      next(error);
    }
  }
}

module.exports = new PropertyController();
