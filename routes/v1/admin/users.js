'use strict';
const express = require('express');
const router = express.Router();
const userController = require('../../../controllers/userController');
const authMiddleware = require('../../../middleware/auth');
const authorizeRoles = require('../../../middleware/authorize');
const {
  createUserRules,
  updateUserRules,
  listUsersRules,
  changePasswordRules,
} = require('../../../validations/userValidation');
const { ROLES } = require('../../../constants/hierarchy');

const ALL_STAFF = [
  ROLES.ADMIN,
  ROLES.AREA_BUSINESS_PARTNER,
  ROLES.AREA_BUSINESS_COORDINATOR,
  ROLES.AREA_BUSINESS_EXECUTIVE,
];

router.use(authMiddleware);

router.get('/', authorizeRoles(...ALL_STAFF), listUsersRules, userController.list);
router.get('/sales-options', authorizeRoles(ROLES.ADMIN), userController.listSalesOptions);
router.get('/:id', authorizeRoles(...ALL_STAFF), userController.getById);
router.post('/', authorizeRoles(...ALL_STAFF), createUserRules, userController.create);
router.put('/:id', authorizeRoles(...ALL_STAFF), updateUserRules, userController.update);
router.patch('/:id/status', authorizeRoles(ROLES.ADMIN), userController.setStatus);
router.post('/:id/reset-password', authorizeRoles(ROLES.ADMIN), userController.resetPassword);
router.post('/:id/whatsapp-credentials', authorizeRoles(ROLES.ADMIN), userController.whatsAppCredentials);
router.delete('/:id', authorizeRoles(ROLES.ADMIN), userController.remove);
router.post('/me/change-password', changePasswordRules, userController.changePassword);

module.exports = router;
