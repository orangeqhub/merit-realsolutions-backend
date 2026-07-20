'use strict';
const express = require('express');
const router = express.Router();
const propertyController = require('../../../controllers/propertyController');
const authMiddleware = require('../../../middleware/auth');
const authorizeRoles = require('../../../middleware/authorize');
const propertyUpload = require('../../../utils/propertyUpload');
const {
  createPropertyRules,
  updatePropertyRules,
  assignmentRules,
  propertyIdRules,
  listPropertyRules
} = require('../../../validations/propertyValidation');

router.get('/', authMiddleware, authorizeRoles('ADMIN'), listPropertyRules, propertyController.listAdmin);
router.get('/:id', authMiddleware, authorizeRoles('ADMIN'), propertyIdRules, propertyController.getById);
router.post('/', authMiddleware, authorizeRoles('ADMIN'), propertyUpload, createPropertyRules, propertyController.create);
router.put('/:id', authMiddleware, authorizeRoles('ADMIN'), propertyUpload, updatePropertyRules, propertyController.update);
router.put('/:id/assignment', authMiddleware, authorizeRoles('ADMIN'), assignmentRules, propertyController.setAssignment);
router.delete('/:id/assignment', authMiddleware, authorizeRoles('ADMIN'), propertyIdRules, propertyController.removeAssignment);
router.delete('/:id', authMiddleware, authorizeRoles('ADMIN'), propertyIdRules, propertyController.remove);

module.exports = router;
