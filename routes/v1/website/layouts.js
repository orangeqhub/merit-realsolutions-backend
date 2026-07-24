'use strict';

const express = require('express');
const router = express.Router();
const plotInventoryPublicController = require('../../../controllers/plotInventoryPublicController');

router.get('/:layoutId', plotInventoryPublicController.getLayout);

module.exports = router;
