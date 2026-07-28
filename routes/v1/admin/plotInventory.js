'use strict';

const express = require('express');
const router = express.Router();
const authMiddleware = require('../../../middleware/auth');
const authorizeRoles = require('../../../middleware/authorize');
const plotInventoryController = require('../../../controllers/plotInventoryController');

router.post(
  '/bulk-import',
  authMiddleware,
  authorizeRoles('ADMIN'),
  plotInventoryController.bulkImport
);

router.post(
  '/layouts/:layoutId/save-generated',
  authMiddleware,
  authorizeRoles('ADMIN'),
  plotInventoryController.saveGeneratedLayout
);

router.get(
  '/layouts/:layoutId/generated',
  authMiddleware,
  authorizeRoles('ADMIN'),
  plotInventoryController.getGeneratedLayout
);

router.get(
  '/layouts/:layoutId/plots',
  authMiddleware,
  authorizeRoles('ADMIN'),
  plotInventoryController.getLayoutPlots
);

router.put(
  '/layouts/:layoutId/profile',
  authMiddleware,
  authorizeRoles('ADMIN'),
  plotInventoryController.upsertLayoutProfile
);

module.exports = router;
