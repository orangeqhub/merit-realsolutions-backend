'use strict';

const express = require('express');
const router = express.Router();
const agentPortalController = require('../../../controllers/agentPortalController');
const authMiddleware = require('../../../middleware/auth');
const authorizeRoles = require('../../../middleware/authorize');
const { ROLES } = require('../../../constants/hierarchy');

router.use(authMiddleware, authorizeRoles(ROLES.ADMIN));

router.get('/pending', agentPortalController.listPending);
router.post('/:agentId/approve', agentPortalController.approve);

module.exports = router;
