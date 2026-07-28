'use strict';

/**
 * Reports Module REST controller (admin).
 * Thin HTTP layer — validation + API service only (M6/M7).
 *
 * Structured logs never include tokens, KYC, customer PII, SQL, or raw filter payloads.
 */

const reportsApiService = require('../services/reports/reportsApiService');
const {
  validateDefinitionId,
  validateReportRefParam,
  validateDashboardRefParam,
  validateExecutionRefParam,
  validateExportRefParam,
  validateDefinitionCreate,
  validateDefinitionUpdate,
  validateDefinitionListQuery,
  validateExecuteBody,
  validateDashboardListQuery,
  validateDashboardExecuteBody,
  validateKpiBody,
  validateExecutionListQuery,
  validateExportCreate,
  validateExportListQuery,
} = require('../services/reports/reportsApiValidation');

function actor(req) {
  return req.user || null;
}

function requestContext(req) {
  return {
    requestId: req.requestId || req.headers['x-request-id'] || null,
  };
}

function resolveRequestId(req) {
  return req?.requestId || req?.headers?.['x-request-id'] || null;
}

function sendError(res, error, req = null) {
  const isDomain = error.name === 'ReportsApiValidationError'
    || error.name === 'ReportsApiError'
    || error.code === 'VALIDATION_ERROR'
    || error.code === 'REPORTS_ACCESS_DENIED'
    || error.code === 'REPORT_EXECUTION_RESTRICTED'
    || error.code === 'REPORT_CATEGORY_RESTRICTED'
    || error.code === 'REPORTS_DEFINITION_WRITE_DENIED'
    || error.code === 'REPORT_DEFINITION_NOT_FOUND'
    || error.code === 'REPORT_DEFINITION_EXISTS'
    || error.code === 'REPORT_DEFINITION_INACTIVE'
    || error.code === 'REPORT_EXECUTION_NOT_FOUND'
    || error.code === 'REPORT_EXPORT_NOT_FOUND'
    || error.code === 'DASHBOARD_NOT_FOUND'
    || error.code === 'DASHBOARD_ACCESS_RESTRICTED'
    || (error.status && error.code);

  if (isDomain) {
    const status = error.status || 400;
    const payload = {
      success: false,
      message: error.message,
      code: error.code || 'REPORTS_API_ERROR',
      requestId: resolveRequestId(req),
    };
    if (Array.isArray(error.errors) && error.errors.length) {
      payload.errors = error.errors;
    }
    return res.status(status).json(payload);
  }
  throw error;
}

/**
 * Structured API log. Never logs tokens, filters, KYC, or customer identifiers.
 */
function logRequest(req, meta = {}) {
  const startedAt = req._reportsApiStartedAt || Date.now();
  // eslint-disable-next-line no-console
  console.log(JSON.stringify({
    scope: 'reportsModuleApi',
    requestId: resolveRequestId(req),
    method: req.method,
    path: req.path,
    action: meta.action || null,
    requestedBy: actor(req)?.id || null,
    role: actor(req)?.role || null,
    executionRef: meta.executionRef || null,
    reportRef: meta.reportRef || null,
    reportCode: meta.reportCode || null,
    reportCategory: meta.reportCategory || null,
    dashboardRef: meta.dashboardRef || null,
    exportFormat: meta.exportFormat || null,
    status: meta.status || null,
    result: meta.result || null,
    durationMs: Date.now() - startedAt,
  }));
}

function extractLogMeta(body, req) {
  const data = body && body.data;
  return {
    executionRef: data?.executionRef
      || data?.execution?.executionRef
      || null,
    reportRef: data?.reportRef
      || data?.definition?.reportRef
      || req.params?.reportRef
      || null,
    reportCode: data?.reportCode || data?.definition?.reportCode || null,
    reportCategory: data?.category
      || data?.definition?.category
      || data?.execution?.metadata?.category
      || null,
    dashboardRef: data?.dashboardKey
      || data?.dashboardRef
      || req.params?.dashboardRef
      || null,
    exportFormat: data?.export?.exportFormat
      || data?.exportFormat
      || null,
  };
}

function withTiming(handler, action) {
  return async (req, res, next) => {
    req._reportsApiStartedAt = Date.now();
    let logged = false;
    const originalJson = res.json.bind(res);
    res.json = (body) => {
      if (!logged) {
        logged = true;
        logRequest(req, {
          action,
          status: res.statusCode >= 100 ? res.statusCode : 200,
          result: body && body.success === false ? 'error' : 'success',
          ...extractLogMeta(body, req),
        });
      }
      return originalJson(body);
    };
    try {
      await handler(req, res, next);
    } catch (error) {
      try {
        return sendError(res, error, req);
      } catch (err) {
        return next(err);
      }
    }
  };
}

class ReportsModuleController {
  listDefinitions = withTiming(async (req, res) => {
    const filters = validateDefinitionListQuery(req.query || {});
    const data = await reportsApiService.listDefinitions(filters);
    return res.json({
      success: true,
      message: 'Report definitions listed.',
      data: data.items,
      pagination: data.pagination,
    });
  }, 'listDefinitions');

  getDefinition = withTiming(async (req, res) => {
    const { id } = validateDefinitionId(req.params);
    const data = await reportsApiService.getDefinition(id);
    return res.json({ success: true, message: 'Report definition retrieved.', data });
  }, 'getDefinition');

  createDefinition = withTiming(async (req, res) => {
    const payload = validateDefinitionCreate(req.body || {});
    const data = await reportsApiService.createDefinition(payload, actor(req), requestContext(req));
    return res.status(201).json({ success: true, message: 'Report definition created.', data });
  }, 'createDefinition');

  updateDefinition = withTiming(async (req, res) => {
    const { id } = validateDefinitionId(req.params);
    const payload = validateDefinitionUpdate(req.body || {});
    const data = await reportsApiService.updateDefinition(id, payload, actor(req), requestContext(req));
    return res.json({ success: true, message: 'Report definition updated.', data });
  }, 'updateDefinition');

  deleteDefinition = withTiming(async (req, res) => {
    const { id } = validateDefinitionId(req.params);
    const data = await reportsApiService.deleteDefinition(id, actor(req), requestContext(req));
    return res.json({ success: true, message: 'Report definition deleted.', data });
  }, 'deleteDefinition');

  executeReport = withTiming(async (req, res) => {
    const payload = validateExecuteBody(req.body || {});
    const data = await reportsApiService.executeReport(payload, actor(req), requestContext(req));
    return res.json({ success: true, message: 'Report executed.', data });
  }, 'executeReport');

  executeReportByRef = withTiming(async (req, res) => {
    const { reportRef } = validateReportRefParam(req.params);
    const payload = validateExecuteBody({
      ...(req.body || {}),
      reportRef,
      category: (req.body || {}).category || undefined,
    });
    const data = await reportsApiService.executeReportByRef(
      reportRef,
      { ...payload, reportRef },
      actor(req),
      requestContext(req)
    );
    return res.json({ success: true, message: 'Report executed.', data });
  }, 'executeReportByRef');

  listDashboards = withTiming(async (req, res) => {
    const filters = validateDashboardListQuery(req.query || {});
    const data = await reportsApiService.listDashboards(filters);
    return res.json({
      success: true,
      message: 'Dashboards listed.',
      data: data.items,
      pagination: data.pagination,
    });
  }, 'listDashboards');

  getDashboard = withTiming(async (req, res) => {
    const { dashboardRef } = validateDashboardRefParam(req.params);
    const data = await reportsApiService.getDashboard(dashboardRef);
    return res.json({ success: true, message: 'Dashboard retrieved.', data });
  }, 'getDashboard');

  executeDefaultDashboard = withTiming(async (req, res) => {
    const payload = validateDashboardExecuteBody(req.body || {});
    const data = await reportsApiService.executeDefaultDashboard(
      payload,
      actor(req),
      requestContext(req)
    );
    return res.json({ success: true, message: 'Default dashboard executed.', data });
  }, 'executeDefaultDashboard');

  executeDashboard = withTiming(async (req, res) => {
    const { dashboardRef } = validateDashboardRefParam(req.params);
    const payload = validateDashboardExecuteBody(req.body || {});
    const data = await reportsApiService.executeDashboard(
      dashboardRef,
      payload,
      actor(req),
      requestContext(req)
    );
    return res.json({ success: true, message: 'Dashboard executed.', data });
  }, 'executeDashboard');

  executeDashboardWidgets = withTiming(async (req, res) => {
    const { dashboardRef } = validateDashboardRefParam(req.params);
    const payload = validateDashboardExecuteBody(req.body || {});
    const data = await reportsApiService.executeDashboardWidgets(
      dashboardRef,
      payload,
      actor(req),
      requestContext(req)
    );
    return res.json({ success: true, message: 'Dashboard widgets executed.', data });
  }, 'executeDashboardWidgets');

  executeKpis = withTiming(async (req, res) => {
    const payload = validateKpiBody(req.body || {});
    const data = await reportsApiService.executeKpis(payload, actor(req), requestContext(req));
    return res.json({ success: true, message: 'KPIs executed.', data });
  }, 'executeKpis');

  listExecutions = withTiming(async (req, res) => {
    const filters = validateExecutionListQuery(req.query || {});
    const data = await reportsApiService.listExecutions(filters);
    return res.json({
      success: true,
      message: 'Report executions listed.',
      data: data.items,
      pagination: data.pagination,
    });
  }, 'listExecutions');

  getExecution = withTiming(async (req, res) => {
    const { executionRef } = validateExecutionRefParam(req.params);
    const data = await reportsApiService.getExecution(executionRef);
    return res.json({ success: true, message: 'Report execution retrieved.', data });
  }, 'getExecution');

  createExport = withTiming(async (req, res) => {
    const payload = validateExportCreate(req.body || {});
    const data = await reportsApiService.registerExport(payload, actor(req), requestContext(req));
    return res.status(201).json({ success: true, message: 'Export registered.', data });
  }, 'createExport');

  listExports = withTiming(async (req, res) => {
    const filters = validateExportListQuery(req.query || {});
    const data = await reportsApiService.listExports(filters);
    return res.json({
      success: true,
      message: 'Report exports listed.',
      data: data.items,
      pagination: data.pagination,
    });
  }, 'listExports');

  getExport = withTiming(async (req, res) => {
    const { exportRef } = validateExportRefParam(req.params);
    const data = await reportsApiService.getExport(exportRef);
    return res.json({ success: true, message: 'Report export retrieved.', data });
  }, 'getExport');
}

module.exports = new ReportsModuleController();
