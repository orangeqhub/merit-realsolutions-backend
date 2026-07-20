'use strict';

const express = require('express');
const router = express.Router();
const websiteContentController = require('../../../controllers/websiteContentController');

router.get('/about', websiteContentController.getPublicAbout);
router.get('/highlights', websiteContentController.getPublicHighlights);
router.get('/statistics', websiteContentController.getPublicStatistics);
router.get('/testimonials', websiteContentController.getPublicTestimonials);

module.exports = router;
