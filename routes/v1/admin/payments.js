'use strict';

const express = require('express');
const router = express.Router();
const installmentPaymentController = require('../../../controllers/installmentPaymentController');
const authMiddleware = require('../../../middleware/auth');
const authorizeRoles = require('../../../middleware/authorize');
const { ROLES } = require('../../../constants/hierarchy');

router.get('/', authMiddleware, authorizeRoles(ROLES.ADMIN), installmentPaymentController.listAll);
router.get(
  '/receipts',
  authMiddleware,
  authorizeRoles(ROLES.ADMIN),
  installmentPaymentController.listReceipts
);
router.get(
  '/pending',
  authMiddleware,
  authorizeRoles(ROLES.ADMIN),
  installmentPaymentController.listPending
);
router.get(
  '/:id',
  authMiddleware,
  authorizeRoles(ROLES.ADMIN),
  installmentPaymentController.getPayment
);
router.post(
  '/:id/approve',
  authMiddleware,
  authorizeRoles(ROLES.ADMIN),
  installmentPaymentController.approve
);
router.post(
  '/:id/reject',
  authMiddleware,
  authorizeRoles(ROLES.ADMIN),
  installmentPaymentController.reject
);
router.get(
  '/:id/receipt',
  authMiddleware,
  authorizeRoles(ROLES.ADMIN),
  installmentPaymentController.downloadReceipt
);

module.exports = router;
