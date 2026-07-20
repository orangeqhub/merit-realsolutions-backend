'use strict';

const express = require('express');
const router = express.Router();
const websiteContentController = require('../../../controllers/websiteContentController');
const authMiddleware = require('../../../middleware/auth');
const authorizeRoles = require('../../../middleware/authorize');
const { aboutUpload, testimonialUpload } = require('../../../utils/contentUpload');
const {
  highlightCreateRules,
  highlightUpdateRules,
  statisticCreateRules,
  statisticUpdateRules,
  testimonialCreateRules,
  testimonialUpdateRules,
  listRules,
  idRules,
  statusRules,
} = require('../../../validations/websiteContentValidation');

const adminOnly = [authMiddleware, authorizeRoles('ADMIN')];

router.get('/about', ...adminOnly, websiteContentController.getAboutAdmin);
router.put('/about', ...adminOnly, aboutUpload, websiteContentController.updateAbout);

router.get('/highlights', ...adminOnly, listRules, websiteContentController.listHighlights);
router.post('/highlights', ...adminOnly, highlightCreateRules, websiteContentController.createHighlight);
router.put('/highlights/reorder', ...adminOnly, websiteContentController.reorderHighlights);
router.put('/highlights/:id', ...adminOnly, highlightUpdateRules, websiteContentController.updateHighlight);
router.patch('/highlights/:id/status', ...adminOnly, statusRules, websiteContentController.setHighlightStatus);
router.delete('/highlights/:id', ...adminOnly, idRules, websiteContentController.deleteHighlight);

router.get('/statistics', ...adminOnly, listRules, websiteContentController.listStatistics);
router.get('/statistics/:id', ...adminOnly, idRules, websiteContentController.getStatistic);
router.post('/statistics', ...adminOnly, statisticCreateRules, websiteContentController.createStatistic);
router.put('/statistics/:id', ...adminOnly, statisticUpdateRules, websiteContentController.updateStatistic);
router.patch('/statistics/:id/status', ...adminOnly, statusRules, websiteContentController.setStatisticStatus);
router.delete('/statistics/:id', ...adminOnly, idRules, websiteContentController.deleteStatistic);

router.get('/testimonials', ...adminOnly, listRules, websiteContentController.listTestimonials);
router.get('/testimonials/:id', ...adminOnly, idRules, websiteContentController.getTestimonial);
router.post('/testimonials', ...adminOnly, testimonialUpload, testimonialCreateRules, websiteContentController.createTestimonial);
router.put('/testimonials/:id', ...adminOnly, testimonialUpload, testimonialUpdateRules, websiteContentController.updateTestimonial);
router.patch('/testimonials/:id/status', ...adminOnly, statusRules, websiteContentController.setTestimonialStatus);
router.delete('/testimonials/:id', ...adminOnly, idRules, websiteContentController.deleteTestimonial);

module.exports = router;
