'use strict';

/**
 * Plot Module admin routes.
 * Base: /api/v1/admin/plots
 */

const express = require('express');
const router = express.Router();
const authMiddleware = require('../../../middleware/auth');
const authorizeRoles = require('../../../middleware/authorize');
const plotModuleController = require('../../../controllers/plotModuleController');

const adminOnly = [authMiddleware, authorizeRoles('ADMIN')];

// Collection
router.get('/', ...adminOnly, (req, res, next) => plotModuleController.list(req, res, next));
router.post('/', ...adminOnly, (req, res, next) => plotModuleController.create(req, res, next));

// Related collections (before :plotId bare routes that could conflict — use explicit suffixes)
router.get('/:plotId/timeline', ...adminOnly, (req, res, next) => plotModuleController.getTimeline(req, res, next));
router.get('/:plotId/status-history', ...adminOnly, (req, res, next) => plotModuleController.getStatusHistory(req, res, next));
router.get('/:plotId/price-history', ...adminOnly, (req, res, next) => plotModuleController.getPriceHistory(req, res, next));
router.post('/:plotId/price-history', ...adminOnly, (req, res, next) => plotModuleController.addPriceHistory(req, res, next));
router.get('/:plotId/ownership', ...adminOnly, (req, res, next) => plotModuleController.getOwnership(req, res, next));
router.post('/:plotId/ownership', ...adminOnly, (req, res, next) => plotModuleController.addOwnership(req, res, next));
router.get('/:plotId/documents', ...adminOnly, (req, res, next) => plotModuleController.getDocuments(req, res, next));
router.post('/:plotId/documents', ...adminOnly, (req, res, next) => plotModuleController.addDocument(req, res, next));
router.get('/:plotId/notes', ...adminOnly, (req, res, next) => plotModuleController.getNotes(req, res, next));
router.post('/:plotId/notes', ...adminOnly, (req, res, next) => plotModuleController.addNote(req, res, next));
router.post('/:plotId/lifecycle', ...adminOnly, (req, res, next) => plotModuleController.changeLifecycle(req, res, next));

// Item
router.get('/:plotId', ...adminOnly, (req, res, next) => plotModuleController.getById(req, res, next));
router.put('/:plotId', ...adminOnly, (req, res, next) => plotModuleController.update(req, res, next));
router.delete('/:plotId', ...adminOnly, (req, res, next) => plotModuleController.remove(req, res, next));

module.exports = router;
