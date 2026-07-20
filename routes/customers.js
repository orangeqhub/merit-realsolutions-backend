'use strict';

const express = require('express');
const router = express.Router();
const { ROLES } = require('../constants/hierarchy');
const salesCustomerController = require('../controllers/salesCustomerController');
const authMiddleware = require('../middleware/auth');
const authorizeRoles = require('../middleware/authorize');
const {
  listCustomersRules,
  createCustomerRules,
  updateCustomerRules,
  customerIdRules,
  setStatusRules,
  resetPasswordRules,
} = require('../validations/salesCustomerValidation');

const CUSTOMER_MANAGERS = [
  ROLES.ADMIN,
  ROLES.AREA_BUSINESS_PARTNER,
  ROLES.AREA_BUSINESS_COORDINATOR,
  ROLES.AREA_BUSINESS_EXECUTIVE,
];

router.use(authMiddleware, authorizeRoles(...CUSTOMER_MANAGERS));

router.get('/', listCustomersRules, salesCustomerController.list);
router.post('/', createCustomerRules, salesCustomerController.create);
router.get('/:id', customerIdRules, salesCustomerController.getById);
router.put('/:id', updateCustomerRules, salesCustomerController.update);
router.patch('/:id/status', setStatusRules, salesCustomerController.setStatus);
router.patch('/:id/password', resetPasswordRules, salesCustomerController.resetPassword);
router.post('/:id/whatsapp-share', customerIdRules, salesCustomerController.whatsAppShare);

module.exports = router;
