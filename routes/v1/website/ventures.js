'use strict';

const express = require('express');
const router = express.Router();
const ventureCatalogController = require('../../../controllers/ventureCatalogController');
const plotInventoryPublicController = require('../../../controllers/plotInventoryPublicController');

router.get('/', ventureCatalogController.listWebsite);
router.get('/:ventureId/layouts', plotInventoryPublicController.listVentureLayouts);
router.get('/:ventureId', ventureCatalogController.getWebsite);

module.exports = router;
