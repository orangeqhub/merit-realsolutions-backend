'use strict';
const express = require('express');
const router = express.Router();
const propertyCatalogController = require('../../../controllers/propertyCatalogController');
const authMiddleware = require('../../../middleware/auth');
const authorizeRoles = require('../../../middleware/authorize');
const { param } = require('express-validator');
const validateRequest = require('../../../utils/validateRequest');

const typeIdRules = [
  param('typeId').isInt({ min: 1 }).withMessage('Property type id must be a valid integer.'),
  validateRequest,
];

router.get('/types', authMiddleware, authorizeRoles('ADMIN'), propertyCatalogController.listTypes);
router.get('/types/:typeId', authMiddleware, authorizeRoles('ADMIN'), typeIdRules, propertyCatalogController.getCatalog);
router.get('/types/:typeId/specifications', authMiddleware, authorizeRoles('ADMIN'), typeIdRules, propertyCatalogController.listSpecifications);
router.get('/types/:typeId/amenities', authMiddleware, authorizeRoles('ADMIN'), typeIdRules, propertyCatalogController.listAmenities);

module.exports = router;
