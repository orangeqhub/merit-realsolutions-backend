'use strict';

/**
 * Customer Module admin routes (M6).
 *
 * Base: /api/v1/admin/customers-module
 *
 * Legacy buyer/seller/user customer APIs remain untouched for BC.
 */

const express = require('express');
const router = express.Router();
const authMiddleware = require('../../../middleware/auth');
const authorizeRoles = require('../../../middleware/authorize');
const customerModuleController = require('../../../controllers/customerModuleController');

const adminOnly = [authMiddleware, authorizeRoles('ADMIN')];

// Collection
router.post('/customers', ...adminOnly, customerModuleController.createCustomer);
router.get('/customers', ...adminOnly, customerModuleController.listCustomers);

// Nested resources (before bare :id mutations that could conflict)
router.get('/customers/:id/timeline', ...adminOnly, customerModuleController.getTimeline);
router.get('/customers/:id/status-history', ...adminOnly, customerModuleController.getStatusHistory);

router.post('/customers/:id/notes', ...adminOnly, customerModuleController.addNote);
router.put('/customers/:id/notes/:noteId', ...adminOnly, customerModuleController.updateNote);
router.delete('/customers/:id/notes/:noteId', ...adminOnly, customerModuleController.deleteNote);

router.post('/customers/:id/tags', ...adminOnly, customerModuleController.addTag);
router.delete('/customers/:id/tags/:tagId', ...adminOnly, customerModuleController.deleteTag);

router.put('/customers/:id/preferences', ...adminOnly, customerModuleController.updatePreferences);
router.put(
  '/customers/:id/communication-preferences',
  ...adminOnly,
  customerModuleController.updateCommunicationPreferences
);

router.post('/customers/:id/relationships', ...adminOnly, customerModuleController.addRelationship);
router.put(
  '/customers/:id/relationships/:relationshipId',
  ...adminOnly,
  customerModuleController.updateRelationship
);
router.delete(
  '/customers/:id/relationships/:relationshipId',
  ...adminOnly,
  customerModuleController.deleteRelationship
);

// Lifecycle
router.post('/customers/:id/profile-pending', ...adminOnly, customerModuleController.markProfilePending);
router.post('/customers/:id/kyc-pending', ...adminOnly, customerModuleController.markKycPending);
router.post('/customers/:id/submit-kyc', ...adminOnly, customerModuleController.submitKyc);
router.post('/customers/:id/start-review', ...adminOnly, customerModuleController.startReview);
router.post('/customers/:id/verify', ...adminOnly, customerModuleController.verify);
router.post('/customers/:id/activate', ...adminOnly, customerModuleController.activate);
router.post('/customers/:id/reject', ...adminOnly, customerModuleController.reject);
router.post('/customers/:id/suspend', ...adminOnly, customerModuleController.suspend);
router.post('/customers/:id/unsuspend', ...adminOnly, customerModuleController.unsuspend);
router.post('/customers/:id/blacklist', ...adminOnly, customerModuleController.blacklist);
router.post('/customers/:id/archive', ...adminOnly, customerModuleController.archive);
router.post('/customers/:id/merge', ...adminOnly, customerModuleController.merge);

// Item
router.get('/customers/:id', ...adminOnly, customerModuleController.getCustomer);
router.put('/customers/:id', ...adminOnly, customerModuleController.updateCustomer);
router.patch('/customers/:id/status', ...adminOnly, customerModuleController.patchStatus);
router.delete('/customers/:id', ...adminOnly, customerModuleController.deleteCustomer);

module.exports = router;
