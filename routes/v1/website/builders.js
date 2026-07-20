'use strict';
const express = require('express');
const router = express.Router();
const builderController = require('../../../controllers/builderController');
const {
  builderIdRules,
  listBuilderRules,
} = require('../../../validations/builderValidation');

router.get('/search', listBuilderRules, builderController.searchWebsite);
router.get('/cities', builderController.listCities);
router.get('/', listBuilderRules, builderController.listWebsite);
router.get('/:id/properties', builderIdRules, builderController.getWebsiteProperties);
router.get('/:id', builderIdRules, builderController.getWebsiteById);

module.exports = router;
