'use strict';
const builderService = require('../services/builderService');

function handleError(error, res, next) {
  if (error.message === 'BUILDER_NOT_FOUND') {
    return res.status(404).json({
      success: false,
      message: 'Builder not found.',
      errors: [],
    });
  }
  return next(error);
}

class BuilderController {
  async listAdmin(req, res, next) {
    try {
      const baseUrl = `${req.protocol}://${req.get('host')}`;
      const data = await builderService.listAdmin(req.query, baseUrl);
      return res.json({ success: true, message: 'Builders retrieved successfully.', data });
    } catch (error) {
      next(error);
    }
  }

  async getById(req, res, next) {
    try {
      const baseUrl = `${req.protocol}://${req.get('host')}`;
      const data = await builderService.getById(req.params.id, baseUrl);
      return res.json({ success: true, message: 'Builder retrieved successfully.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async create(req, res, next) {
    try {
      const data = await builderService.createBuilder(req);
      return res.status(201).json({ success: true, message: 'Builder created successfully.', data });
    } catch (error) {
      next(error);
    }
  }

  async update(req, res, next) {
    try {
      const data = await builderService.updateBuilder(req.params.id, req);
      return res.json({ success: true, message: 'Builder updated successfully.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async remove(req, res, next) {
    try {
      const data = await builderService.deleteBuilder(req.params.id);
      return res.json({ success: true, message: 'Builder deleted successfully.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async setStatus(req, res, next) {
    try {
      const baseUrl = `${req.protocol}://${req.get('host')}`;
      const data = await builderService.setStatus(
        req.params.id,
        req.body.status,
        req.user.id,
        baseUrl
      );
      return res.json({ success: true, message: 'Builder status updated successfully.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async listOptions(req, res, next) {
    try {
      const data = await builderService.listActiveOptions();
      return res.json({ success: true, message: 'Builders retrieved successfully.', data });
    } catch (error) {
      next(error);
    }
  }

  async listWebsite(req, res, next) {
    try {
      const baseUrl = `${req.protocol}://${req.get('host')}`;
      const data = await builderService.listWebsite(req.query, baseUrl);
      return res.json({ success: true, message: 'Builders retrieved successfully.', data });
    } catch (error) {
      next(error);
    }
  }

  async searchWebsite(req, res, next) {
    try {
      const baseUrl = `${req.protocol}://${req.get('host')}`;
      const data = await builderService.search(req.query, baseUrl);
      return res.json({ success: true, message: 'Builders retrieved successfully.', data });
    } catch (error) {
      next(error);
    }
  }

  async getWebsiteById(req, res, next) {
    try {
      const baseUrl = `${req.protocol}://${req.get('host')}`;
      const data = await builderService.getWebsiteById(req.params.id, baseUrl);
      return res.json({ success: true, message: 'Builder retrieved successfully.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async getWebsiteProperties(req, res, next) {
    try {
      const baseUrl = `${req.protocol}://${req.get('host')}`;
      const data = await builderService.getBuilderProperties(req.params.id, req.query, baseUrl);
      return res.json({ success: true, message: 'Builder properties retrieved successfully.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async listCities(req, res, next) {
    try {
      const data = await builderService.listOperatingCities();
      return res.json({ success: true, message: 'Operating cities retrieved successfully.', data });
    } catch (error) {
      next(error);
    }
  }
}

module.exports = new BuilderController();
