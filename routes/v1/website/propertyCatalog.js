'use strict';
const express = require('express');
const router = express.Router();
const propertyCatalogController = require('../../../controllers/propertyCatalogController');
const { param } = require('express-validator');
const validateRequest = require('../../../utils/validateRequest');

const typeIdRules = [
  param('typeId').isInt({ min: 1 }).withMessage('Property type id must be a valid integer.'),
  validateRequest,
];

router.get('/types', propertyCatalogController.listTypes);
router.get('/types/:typeId', typeIdRules, propertyCatalogController.getCatalog);
router.get('/types/:typeId/specifications', typeIdRules, propertyCatalogController.listSpecifications);
router.get('/types/:typeId/amenities', typeIdRules, propertyCatalogController.listAmenities);

module.exports = router;
