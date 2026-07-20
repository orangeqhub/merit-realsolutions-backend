'use strict';
const express = require('express');
const router = express.Router();
const galleryController = require('../../../controllers/galleryController');
const {
  galleryIdRules,
  listGalleryRules,
  categoryParamRules,
} = require('../../../validations/galleryValidation');

router.get('/preview', galleryController.getPreview);
router.get('/category/:category', categoryParamRules, galleryController.listWebsiteByCategory);
router.get('/', listGalleryRules, galleryController.listWebsite);
router.get('/:id', galleryIdRules, galleryController.getWebsiteById);

module.exports = router;
