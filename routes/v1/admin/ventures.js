'use strict';

const express = require('express');
const router = express.Router();
const authMiddleware = require('../../../middleware/auth');
const authorizeRoles = require('../../../middleware/authorize');
const ventureCatalogController = require('../../../controllers/ventureCatalogController');
const { ventureMediaUpload, toPublicPath, formatUploadError } = require('../../../utils/ventureUpload');

router.get(
  '/',
  authMiddleware,
  authorizeRoles('ADMIN'),
  ventureCatalogController.list
);

router.post(
  '/media',
  authMiddleware,
  authorizeRoles('ADMIN'),
  (req, res) => {
    ventureMediaUpload(req, res, (error) => {
      if (error) {
        return res.status(400).json({
          success: false,
          message: formatUploadError(error),
          errors: [{ field: 'file', message: formatUploadError(error) }],
        });
      }
      if (!req.file) {
        return res.status(400).json({ success: false, message: 'No file uploaded.' });
      }
      return res.status(201).json({
        success: true,
        message: 'Media uploaded.',
        data: {
          url: toPublicPath(req.file.filename),
          filename: req.file.filename,
          originalName: req.file.originalname,
          mimeType: req.file.mimetype,
          size: req.file.size,
        },
      });
    });
  }
);

router.post(
  '/reconcile',
  authMiddleware,
  authorizeRoles('ADMIN'),
  ventureCatalogController.reconcileAdmin
);

router.post(
  '/',
  authMiddleware,
  authorizeRoles('ADMIN'),
  ventureCatalogController.upsertAdmin
);

router.put(
  '/:ventureId',
  authMiddleware,
  authorizeRoles('ADMIN'),
  (req, res, next) => {
    req.body = { ...(req.body || {}), id: req.params.ventureId, refId: req.params.ventureId };
    return ventureCatalogController.upsertAdmin(req, res, next);
  }
);

router.delete(
  '/:ventureId',
  authMiddleware,
  authorizeRoles('ADMIN'),
  ventureCatalogController.removeAdmin
);

module.exports = router;
