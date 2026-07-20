'use strict';
const express = require('express');
const router = express.Router();
const { ROLES } = require('../constants/hierarchy');

const authController = require('../controllers/authController');
const authMiddleware = require('../middleware/auth');
const authorizeRoles = require('../middleware/authorize');
const { loginRules, setPermanentPasswordRules, changePasswordRules } = require('../validations/authValidation');
const skipPasswordSetupCheck = require('../middleware/skipPasswordSetupCheck');
const { registerProfileRoutes } = require('./profileRoutes');

const setAllowedRoles = (roles) => (req, res, next) => {
  req.allowedRoles = roles;
  next();
};

router.post('/auth/login', setAllowedRoles([ROLES.ADMIN]), loginRules, authController.login);
router.get('/auth/me', skipPasswordSetupCheck, authMiddleware, authorizeRoles(ROLES.ADMIN), authController.getMe);
router.post('/auth/set-permanent-password', skipPasswordSetupCheck, authMiddleware, authorizeRoles(ROLES.ADMIN), setPermanentPasswordRules, authController.setPermanentPassword);
router.post('/auth/change-password', skipPasswordSetupCheck, authMiddleware, authorizeRoles(ROLES.ADMIN), changePasswordRules, authController.changePassword);
router.post('/auth/logout', skipPasswordSetupCheck, authMiddleware, authorizeRoles(ROLES.ADMIN), authController.logout);
router.post('/auth/refresh', authController.refresh);

registerProfileRoutes(router, [
  skipPasswordSetupCheck,
  authMiddleware,
  authorizeRoles(ROLES.ADMIN),
]);

module.exports = router;
