'use strict';

const express = require('express');
const router = express.Router();
const ventureCatalogController = require('../../../controllers/ventureCatalogController');

router.get('/', ventureCatalogController.list);

module.exports = router;
