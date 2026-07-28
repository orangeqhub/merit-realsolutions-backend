'use strict';

const express = require('express');
const router = express.Router();
const auth = require('../../../middleware/auth');
const authorizeRoles = require('../../../middleware/authorize');
const controller = require('../../../controllers/commissionRuleController');

// The existing permission system is role based; all four commission permissions are ADMIN-only in Phase 1.
router.use(auth, authorizeRoles('ADMIN'));
router.get('/', controller.list);
router.get('/stats', controller.stats);
router.post('/', controller.create);
router.put('/:id', controller.update);
router.patch('/:id/status', controller.setStatus);
router.delete('/:id', controller.remove);

module.exports = router;
