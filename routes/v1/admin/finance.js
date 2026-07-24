'use strict';

const express = require('express');
const router = express.Router();
const financeModuleController = require('../../../controllers/financeModuleController');
const authMiddleware = require('../../../middleware/auth');
const authorizeRoles = require('../../../middleware/authorize');
const { ROLES } = require('../../../constants/hierarchy');

const FINANCE_ROLES = [
  ROLES.ADMIN,
  ROLES.AREA_BUSINESS_PARTNER,
  ROLES.AREA_BUSINESS_COORDINATOR,
  ROLES.AREA_BUSINESS_EXECUTIVE,
];

router.use(authMiddleware);

router.get('/dashboard', authorizeRoles(...FINANCE_ROLES), financeModuleController.dashboard);
router.get('/tracker', authorizeRoles(...FINANCE_ROLES), financeModuleController.tracker);
router.get('/reports', authorizeRoles(...FINANCE_ROLES), financeModuleController.reports);
router.get('/reports/export', authorizeRoles(...FINANCE_ROLES), financeModuleController.exportReport);
router.post('/reminders/run', authorizeRoles(ROLES.ADMIN), financeModuleController.runReminders);

router.get('/registrations', authorizeRoles(...FINANCE_ROLES), financeModuleController.listRegistrations);
router.post('/registrations', authorizeRoles(...FINANCE_ROLES), financeModuleController.createRegistration);
router.get('/registrations/:id', authorizeRoles(...FINANCE_ROLES), financeModuleController.getRegistration);
router.post('/registrations/:id/schedule', authorizeRoles(...FINANCE_ROLES), financeModuleController.scheduleRegistration);
router.post('/registrations/:id/assign-executive', authorizeRoles(...FINANCE_ROLES), financeModuleController.assignExecutive);
router.patch('/registrations/:id/status', authorizeRoles(...FINANCE_ROLES), financeModuleController.updateRegistrationStatus);
router.post('/registrations/:id/mark-registered', authorizeRoles(...FINANCE_ROLES), financeModuleController.markRegistered);
router.post('/registrations/:id/mark-sold', authorizeRoles(...FINANCE_ROLES), financeModuleController.markSold);
router.post('/registrations/:id/documents', authorizeRoles(...FINANCE_ROLES), financeModuleController.uploadDocument);

router.get('/ledgers/:bookingId', authorizeRoles(...FINANCE_ROLES, ROLES.CUSTOMER, ROLES.CHANNEL_AGENT), financeModuleController.getLedger);
router.get('/installments', authorizeRoles(...FINANCE_ROLES), financeModuleController.listInstallments);
router.post('/installments/:id/pay', authorizeRoles(...FINANCE_ROLES), financeModuleController.recordInstallmentPayment);
router.patch('/installments/:id', authorizeRoles(...FINANCE_ROLES), financeModuleController.editInstallment);

router.get('/receipts/:paymentId', authorizeRoles(...FINANCE_ROLES, ROLES.CUSTOMER, ROLES.CHANNEL_AGENT), financeModuleController.getReceipt);
router.delete('/payments/:paymentId', authorizeRoles(ROLES.ADMIN), financeModuleController.softDeletePayment);
router.get('/documents/:bookingId/versions', authorizeRoles(...FINANCE_ROLES, ROLES.CUSTOMER, ROLES.CHANNEL_AGENT), financeModuleController.documentVersions);

module.exports = router;
