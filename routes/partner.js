'use strict';
const express = require('express');
const router = express.Router();
const { ROLES } = require('../constants/hierarchy');

const authController = require('../controllers/authController');
const authMiddleware = require('../middleware/auth');
const authorizeRoles = require('../middleware/authorize');
const { loginRules } = require('../validations/authValidation');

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
router.get('/auth/me', authMiddleware, authorizeRoles(...SALES_ROLES), authController.getMe);
router.post('/auth/logout', authMiddleware, authorizeRoles(...SALES_ROLES), authController.logout);
router.post('/auth/refresh', authController.refresh);

router.get('/health', (req, res) => {
  res.status(200).json({
    success: true,
    message: 'Merit Real Solutions sales portal API is running.',
    data: { service: 'sales-portal', status: 'ok' },
  });
});

module.exports = router;
