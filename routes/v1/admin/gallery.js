'use strict';
const express = require('express');
const router = express.Router();
const galleryController = require('../../../controllers/galleryController');
const authMiddleware = require('../../../middleware/auth');
const authorizeRoles = require('../../../middleware/authorize');
const galleryUpload = require('../../../utils/galleryUpload');
const {
  galleryIdRules,
  createGalleryRules,
  updateGalleryRules,
  listGalleryRules,
  createCategoryRules,
} = require('../../../validations/galleryValidation');

router.get('/categories', authMiddleware, authorizeRoles('ADMIN'), galleryController.listCategories);
router.post('/categories', authMiddleware, authorizeRoles('ADMIN'), createCategoryRules, galleryController.createCategory);
router.get('/', authMiddleware, authorizeRoles('ADMIN'), listGalleryRules, galleryController.list);
router.get('/:id', authMiddleware, authorizeRoles('ADMIN'), galleryIdRules, galleryController.getById);
router.post('/', authMiddleware, authorizeRoles('ADMIN'), galleryUpload, createGalleryRules, galleryController.create);
router.put('/:id', authMiddleware, authorizeRoles('ADMIN'), galleryUpload, updateGalleryRules, galleryController.update);
router.delete('/:id', authMiddleware, authorizeRoles('ADMIN'), galleryIdRules, galleryController.remove);

module.exports = router;
