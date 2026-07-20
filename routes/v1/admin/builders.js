'use strict';
const express = require('express');
const router = express.Router();
const builderController = require('../../../controllers/builderController');
const authMiddleware = require('../../../middleware/auth');
const authorizeRoles = require('../../../middleware/authorize');
const builderUpload = require('../../../utils/builderUpload');
const {
  createBuilderRules,
  updateBuilderRules,
  builderIdRules,
  statusRules,
  listBuilderRules,
} = require('../../../validations/builderValidation');

router.get('/options', authMiddleware, authorizeRoles('ADMIN'), builderController.listOptions);
router.get('/', authMiddleware, authorizeRoles('ADMIN'), listBuilderRules, builderController.listAdmin);
router.get('/:id', authMiddleware, authorizeRoles('ADMIN'), builderIdRules, builderController.getById);
router.post('/', authMiddleware, authorizeRoles('ADMIN'), builderUpload, createBuilderRules, builderController.create);
router.put('/:id', authMiddleware, authorizeRoles('ADMIN'), builderUpload, updateBuilderRules, builderController.update);
router.patch('/:id/status', authMiddleware, authorizeRoles('ADMIN'), statusRules, builderController.setStatus);
router.delete('/:id', authMiddleware, authorizeRoles('ADMIN'), builderIdRules, builderController.remove);

module.exports = router;
