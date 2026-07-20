'use strict';
const galleryService = require('../services/galleryService');

function handleError(error, res, next) {
  const map = {
    GALLERY_NOT_FOUND: 404,
    GALLERY_CATEGORY_NOT_FOUND: 400,
    GALLERY_CATEGORY_REQUIRED: 400,
    GALLERY_CATEGORY_NAME_REQUIRED: 400,
  };
  if (map[error.message]) {
    return res.status(map[error.message]).json({
      success: false,
      message: error.message.replace(/_/g, ' ').toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase()),
      errors: [],
    });
  }
  return next(error);
}

class GalleryController {
  async list(req, res, next) {
    try {
      const baseUrl = `${req.protocol}://${req.get('host')}`;
      const data = await galleryService.listAdmin(req.query, baseUrl);
      return res.json({ success: true, message: 'Galleries retrieved successfully.', data });
    } catch (error) {
      next(error);
    }
  }

  async getById(req, res, next) {
    try {
      const baseUrl = `${req.protocol}://${req.get('host')}`;
      const data = await galleryService.getById(req.params.id, baseUrl);
      return res.json({ success: true, message: 'Gallery retrieved successfully.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async create(req, res, next) {
    try {
      const data = await galleryService.createGallery(req);
      return res.status(201).json({ success: true, message: 'Gallery created successfully.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async update(req, res, next) {
    try {
      const data = await galleryService.updateGallery(req.params.id, req);
      return res.json({ success: true, message: 'Gallery updated successfully.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async remove(req, res, next) {
    try {
      const data = await galleryService.deleteGallery(req.params.id);
      return res.json({ success: true, message: 'Gallery deleted successfully.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async listCategories(req, res, next) {
    try {
      const data = await galleryService.listCategories();
      return res.json({ success: true, message: 'Gallery categories retrieved successfully.', data });
    } catch (error) {
      next(error);
    }
  }

  async createCategory(req, res, next) {
    try {
      const data = await galleryService.createCategory(req.body.name);
      return res.status(201).json({ success: true, message: 'Category created successfully.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async listWebsite(req, res, next) {
    try {
      const baseUrl = `${req.protocol}://${req.get('host')}`;
      const data = await galleryService.listWebsite(req.query, baseUrl);
      return res.json({ success: true, message: 'Gallery albums retrieved successfully.', data });
    } catch (error) {
      next(error);
    }
  }

  async listWebsiteByCategory(req, res, next) {
    try {
      const baseUrl = `${req.protocol}://${req.get('host')}`;
      const data = await galleryService.listWebsiteByCategory(req.params.category, baseUrl);
      return res.json({ success: true, message: 'Gallery albums retrieved successfully.', data });
    } catch (error) {
      next(error);
    }
  }

  async getWebsiteById(req, res, next) {
    try {
      const baseUrl = `${req.protocol}://${req.get('host')}`;
      const data = await galleryService.getWebsiteById(req.params.id, baseUrl);
      return res.json({ success: true, message: 'Gallery album retrieved successfully.', data });
    } catch (error) {
      return handleError(error, res, next);
    }
  }

  async getPreview(req, res, next) {
    try {
      const baseUrl = `${req.protocol}://${req.get('host')}`;
      const data = await galleryService.getPreviewImages(req.query.limit, baseUrl);
      return res.json({ success: true, message: 'Gallery preview retrieved successfully.', data });
    } catch (error) {
      next(error);
    }
  }
}

module.exports = new GalleryController();
