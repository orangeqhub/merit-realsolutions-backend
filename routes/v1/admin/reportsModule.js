'use strict';

/**
 * Reports Module admin routes (M6).
 *
 * Base: /api/v1/admin/reports-module
 *
 * Legacy finance/admin dashboard reporting remains available via existing routes
 * and legacyReportsFacade.
 */

const express = require('express');
const router = express.Router();
const authMiddleware = require('../../../middleware/auth');
const authorizeRoles = require('../../../middleware/authorize');
const { ROLES, SALES_ROLES } = require('../../../constants/hierarchy');
const reportsModuleController = require('../../../controllers/reportsModuleController');

/** Admin + Manager(ABP) + Sales(ABC/ABE) — fine-grained category gates in API service */
const REPORTS_ROLES = [ROLES.ADMIN, ...SALES_ROLES];

const reportsAccess = [authMiddleware, authorizeRoles(...REPORTS_ROLES)];
const definitionWrite = [authMiddleware, authorizeRoles(ROLES.ADMIN, ROLES.AREA_BUSINESS_PARTNER)];

// Report Definitions
router.get('/definitions', ...reportsAccess, reportsModuleController.listDefinitions);
router.post('/definitions', ...definitionWrite, reportsModuleController.createDefinition);
router.get('/definitions/:id', ...reportsAccess, reportsModuleController.getDefinition);
router.put('/definitions/:id', ...definitionWrite, reportsModuleController.updateDefinition);
router.delete('/definitions/:id', ...definitionWrite, reportsModuleController.deleteDefinition);

// Execute Reports
router.post('/execute', ...reportsAccess, reportsModuleController.executeReport);
router.post('/execute/:reportRef', ...reportsAccess, reportsModuleController.executeReportByRef);

// Dashboards (static paths before :dashboardRef)
router.get('/dashboards', ...reportsAccess, reportsModuleController.listDashboards);
router.post('/dashboards/default', ...reportsAccess, reportsModuleController.executeDefaultDashboard);
router.get('/dashboards/:dashboardRef', ...reportsAccess, reportsModuleController.getDashboard);
router.post(
  '/dashboards/:dashboardRef/widgets',
  ...reportsAccess,
  reportsModuleController.executeDashboardWidgets
);
router.post('/dashboards/:dashboardRef', ...reportsAccess, reportsModuleController.executeDashboard);

// KPIs
router.post('/kpis', ...reportsAccess, reportsModuleController.executeKpis);

// Executions
router.get('/executions', ...reportsAccess, reportsModuleController.listExecutions);
router.get('/executions/:executionRef', ...reportsAccess, reportsModuleController.getExecution);

// Exports (metadata only)
router.post('/exports', ...reportsAccess, reportsModuleController.createExport);
router.get('/exports', ...reportsAccess, reportsModuleController.listExports);
router.get('/exports/:exportRef', ...reportsAccess, reportsModuleController.getExport);

module.exports = router;
