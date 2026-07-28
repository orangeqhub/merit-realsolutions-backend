'use strict';

/**
 * Legacy reporting facade → Reports Runtime (optional enrichment).
 *
 * Preserves existing financial / admin dashboard contracts while exposing
 * the Reports Module runtime for additive module KPIs / audits.
 */

const financialSummaryService = require('../financialSummaryService');
const reportsRuntime = require('./reportsRuntime');

const CALLER = 'reports.legacyReportsFacade';

function toPlain(row) {
  if (!row) return null;
  return typeof row.get === 'function' ? row.get({ plain: true }) : row;
}

/**
 * Legacy finance reports (unchanged shape) + optional module KPI pack.
 */
async function getFinancialReports(query = {}, {
  actorUserId = null,
  requestId = null,
  includeModuleKpis = true,
} = {}) {
  const legacy = await financialSummaryService.getReports(query);

  let modulePack = null;
  if (includeModuleKpis) {
    try {
      const result = await reportsRuntime.executeKpis({
        kpiKeys: [
          'TOTAL_REVENUE',
          'TODAYS_COLLECTIONS',
          'MONTHLY_COLLECTIONS',
          'OUTSTANDING_AMOUNT',
          'COLLECTION_PERCENTAGE',
        ],
        filters: {},
        actorUserId,
        requestId,
        dashboardKey: 'LEGACY_FINANCE',
      });
      modulePack = {
        kpis: result.data?.kpis || [],
        executionRef: result.executionRef,
        requestId: result.requestId,
        source: CALLER,
      };
    } catch (error) {
      modulePack = {
        ok: false,
        error: error.message,
        code: error.code || 'MODULE_KPI_ENRICH_FAILED',
        source: CALLER,
      };
    }
  }

  return {
    ...legacy,
    moduleReports: modulePack,
    meta: {
      ...(legacy.meta || {}),
      legacySource: 'financialSummaryService.getReports',
      facade: CALLER,
    },
  };
}

/**
 * Admin overview enrichment — does not replace adminDashboardService.
 * Callers may compose: legacy overview + this enrichment.
 */
async function getModuleDashboardSummary({
  actorUserId = null,
  requestId = null,
  filters = {},
} = {}) {
  try {
    const result = await reportsRuntime.executeDashboard({
      dashboardKey: 'ADMIN_HOME',
      filters,
      actorUserId,
      requestId,
      kpiOnly: false,
      // compact summary mode (not full widget default)
    });
    return {
      ok: true,
      data: result.data,
      execution: result.execution,
      executionRef: result.executionRef,
      requestId: result.requestId,
      source: CALLER,
    };
  } catch (error) {
    return {
      ok: false,
      error: error.message,
      code: error.code || 'MODULE_DASHBOARD_FAILED',
      source: CALLER,
    };
  }
}

/**
 * Run a module report category and return DTO + audit refs.
 */
async function runModuleReport(category, options = {}) {
  return reportsRuntime.executeReport({
    category,
    ...options,
  });
}

module.exports = {
  CALLER,
  toPlain,
  getFinancialReports,
  getModuleDashboardSummary,
  runModuleReport,
  reportsRuntime,
  financialSummaryService,
};
