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

const SALES_ROLES = [
  ROLES.AREA_BUSINESS_PARTNER,
  ROLES.AREA_BUSINESS_COORDINATOR,
  ROLES.AREA_BUSINESS_EXECUTIVE,
];

const setAllowedRoles = (roles) => (req, res, next) => {
  req.allowedRoles = roles;
  next();
};

router.post('/auth/login', setAllowedRoles(SALES_ROLES), loginRules, authController.login);
router.get('/auth/me', skipPasswordSetupCheck, authMiddleware, authorizeRoles(...SALES_ROLES), authController.getMe);
router.post('/auth/set-permanent-password', skipPasswordSetupCheck, authMiddleware, authorizeRoles(...SALES_ROLES), setPermanentPasswordRules, authController.setPermanentPassword);
router.post('/auth/change-password', skipPasswordSetupCheck, authMiddleware, authorizeRoles(...SALES_ROLES), changePasswordRules, authController.changePassword);
router.post('/auth/logout', skipPasswordSetupCheck, authMiddleware, authorizeRoles(...SALES_ROLES), authController.logout);
router.post('/auth/refresh', authController.refresh);

registerProfileRoutes(router, [
  skipPasswordSetupCheck,
  authMiddleware,
  authorizeRoles(...SALES_ROLES),
]);

router.get('/health', (req, res) => {
  res.status(200).json({
    success: true,
    message: 'Merit Real Solutions sales portal API is running.',
    data: { service: 'sales-portal', status: 'ok' },
  });
});

module.exports = router;
