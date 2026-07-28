'use strict';

/**
 * Reports Module API validation (M6).
 * Input shaping only — aggregation / dashboard / audit stay in engines + runtime.
 */

const {
  REPORT_CATEGORIES,
  REPORT_TYPES,
  EXECUTION_STATUSES,
  EXPORT_STATUSES,
  EXPORT_FORMATS,
  DASHBOARD_WIDGET_TYPES,
} = require('../../constants/reportsModule');

const DEFINITION_SORT_FIELDS = Object.freeze([
  'createdAt',
  'updatedAt',
  'reportName',
  'reportCode',
  'category',
  'reportType',
]);

const EXECUTION_SORT_FIELDS = Object.freeze([
  'createdAt',
  'startedAt',
  'completedAt',
  'durationMs',
  'executionStatus',
]);

const EXPORT_SORT_FIELDS = Object.freeze([
  'createdAt',
  'expiresAt',
  'exportStatus',
  'exportFormat',
]);

const DASHBOARD_SORT_FIELDS = Object.freeze([
  'createdAt',
  'updatedAt',
  'dashboardName',
  'dashboardRef',
]);

const LOGICAL_ROLES = Object.freeze(['ADMIN', 'MANAGER', 'FINANCE', 'SALES']);

const MAX_PAGE_SIZE = 100;
const DEFAULT_PAGE_SIZE = 20;

function validationError(errors, message = 'Validation failed.') {
  const error = new Error(message);
  error.name = 'ReportsApiValidationError';
  error.status = 400;
  error.code = 'VALIDATION_ERROR';
  error.errors = errors;
  return error;
}

function asOptionalNumber(value, field, errors) {
  if (value === undefined || value === null || value === '') return undefined;
  const n = Number(value);
  if (!Number.isFinite(n)) {
    errors.push({ field, message: `${field} must be a number` });
    return undefined;
  }
  return n;
}

function asOptionalBoolean(value, field, errors) {
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value === 'boolean') return value;
  if (value === 'true' || value === '1') return true;
  if (value === 'false' || value === '0') return false;
  errors.push({ field, message: `${field} must be a boolean` });
  return undefined;
}

function asOptionalEnum(value, allowed, field, errors) {
  if (value === undefined || value === null || value === '') return undefined;
  const upper = String(value).trim().toUpperCase().replace(/[\s-]+/g, '_');
  const match = allowed.find((item) => String(item).toUpperCase() === upper);
  if (!match) {
    errors.push({ field, message: `${field} must be one of: ${allowed.join(', ')}` });
    return undefined;
  }
  return match;
}

function asOptionalString(value, field, errors, { max = 500 } = {}) {
  if (value === undefined || value === null || value === '') return undefined;
  const text = String(value).trim();
  if (text.length > max) {
    errors.push({ field, message: `${field} must be at most ${max} characters` });
    return undefined;
  }
  return text;
}

function asRequiredString(value, field, errors, { min = 1, max = 500 } = {}) {
  const text = value == null ? '' : String(value).trim();
  if (!text || text.length < min) {
    errors.push({ field, message: `${field} is required` });
    return undefined;
  }
  if (text.length > max) {
    errors.push({ field, message: `${field} must be at most ${max} characters` });
    return undefined;
  }
  return text;
}

function asOptionalObject(value, field, errors) {
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value !== 'object' || Array.isArray(value)) {
    errors.push({ field, message: `${field} must be an object` });
    return undefined;
  }
  return value;
}

function asOptionalArray(value, field, errors) {
  if (value === undefined || value === null || value === '') return undefined;
  if (!Array.isArray(value)) {
    errors.push({ field, message: `${field} must be an array` });
    return undefined;
  }
  return value;
}

function asPagination(query, sortFields, errors) {
  const page = Math.max(1, Number(query.page) || 1);
  const limit = Math.min(MAX_PAGE_SIZE, Math.max(1, Number(query.limit) || DEFAULT_PAGE_SIZE));
  const sortRaw = String(query.sort || sortFields[0] || 'createdAt');
  const sort = sortFields.includes(sortRaw) ? sortRaw : (sortFields[0] || 'createdAt');
  const order = String(query.order || 'DESC').toUpperCase() === 'ASC' ? 'ASC' : 'DESC';
  return { page, limit, sort, order };
}

function asDate(value, field, errors) {
  if (value === undefined || value === null || value === '') return undefined;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) {
    errors.push({ field, message: `${field} must be a valid date` });
    return undefined;
  }
  return d.toISOString();
}

function validateDefinitionId(params = {}) {
  const errors = [];
  const id = asRequiredString(params.id ?? params.definitionId, 'id', errors, { max: 64 });
  if (errors.length) throw validationError(errors);
  return { id };
}

function validateReportRefParam(params = {}) {
  const errors = [];
  const reportRef = asRequiredString(params.reportRef, 'reportRef', errors, { max: 64 });
  if (errors.length) throw validationError(errors);
  return { reportRef };
}

function validateDashboardRefParam(params = {}) {
  const errors = [];
  const dashboardRef = asRequiredString(params.dashboardRef, 'dashboardRef', errors, { max: 64 });
  if (errors.length) throw validationError(errors);
  return { dashboardRef };
}

function validateExecutionRefParam(params = {}) {
  const errors = [];
  const executionRef = asRequiredString(params.executionRef, 'executionRef', errors, { max: 64 });
  if (errors.length) throw validationError(errors);
  return { executionRef };
}

function validateExportRefParam(params = {}) {
  const errors = [];
  const exportRef = asRequiredString(params.exportRef, 'exportRef', errors, { max: 64 });
  if (errors.length) throw validationError(errors);
  return { exportRef };
}

function validateDefinitionCreate(body = {}) {
  const errors = [];
  const data = {
    reportCode: asRequiredString(body.reportCode, 'reportCode', errors, { max: 64 }),
    reportName: asRequiredString(body.reportName, 'reportName', errors, { max: 255 }),
    category: asOptionalEnum(body.category, REPORT_CATEGORIES, 'category', errors) || 'CUSTOM',
    reportType: asOptionalEnum(body.reportType, REPORT_TYPES, 'reportType', errors) || 'TABULAR',
    description: asOptionalString(body.description, 'description', errors, { max: 4000 }),
    reportRef: asOptionalString(body.reportRef, 'reportRef', errors, { max: 64 }),
    supportedFilters: asOptionalArray(body.supportedFilters, 'supportedFilters', errors) || [],
    supportedColumns: asOptionalArray(body.supportedColumns, 'supportedColumns', errors) || [],
    defaultSort: asOptionalString(body.defaultSort, 'defaultSort', errors, { max: 128 }),
    cacheTtlSeconds: asOptionalNumber(body.cacheTtlSeconds, 'cacheTtlSeconds', errors) ?? 0,
    isExportable: asOptionalBoolean(body.isExportable, 'isExportable', errors),
    isSchedulable: asOptionalBoolean(body.isSchedulable, 'isSchedulable', errors),
    isActive: asOptionalBoolean(body.isActive, 'isActive', errors),
    metadata: asOptionalObject(body.metadata, 'metadata', errors) || {},
    attributes: asOptionalObject(body.attributes, 'attributes', errors) || {},
  };

  if (body.allowedRoles !== undefined) {
    const roles = asOptionalArray(body.allowedRoles, 'allowedRoles', errors);
    if (roles) {
      const normalized = [];
      for (const role of roles) {
        const match = asOptionalEnum(role, LOGICAL_ROLES, 'allowedRoles', errors);
        if (match) normalized.push(match);
      }
      data.metadata = { ...data.metadata, allowedRoles: normalized };
    }
  }

  if (errors.length) throw validationError(errors);
  if (data.isExportable === undefined) data.isExportable = true;
  if (data.isSchedulable === undefined) data.isSchedulable = false;
  if (data.isActive === undefined) data.isActive = true;
  return data;
}

/** Identity / audit fields — rejected on PUT (M7 mass-assignment protection). */
const DEFINITION_UPDATE_IMMUTABLE = Object.freeze([
  'id',
  'reportRef',
  'reportCode',
  'category',
  'version',
  'createdAt',
  'createdBy',
  'deletedAt',
  'updatedAt',
  'executionRef',
  'exportRef',
  'executionId',
]);

/** Allowlisted mutable definition fields (M7). */
const DEFINITION_UPDATE_ALLOWLIST = Object.freeze([
  'reportName',
  'description',
  'reportType',
  'supportedFilters',
  'supportedColumns',
  'defaultSort',
  'cacheTtlSeconds',
  'isExportable',
  'isSchedulable',
  'isActive',
  'metadata',
  'allowedRoles',
]);

function validateDefinitionUpdate(body = {}) {
  const errors = [];
  const incoming = body && typeof body === 'object' && !Array.isArray(body) ? body : {};

  for (const key of DEFINITION_UPDATE_IMMUTABLE) {
    if (Object.prototype.hasOwnProperty.call(incoming, key)) {
      errors.push({
        field: key,
        message: `${key} is immutable and cannot be updated via this endpoint`,
      });
    }
  }

  for (const key of Object.keys(incoming)) {
    if (DEFINITION_UPDATE_IMMUTABLE.includes(key)) continue;
    if (!DEFINITION_UPDATE_ALLOWLIST.includes(key)) {
      errors.push({
        field: key,
        message: `${key} is not an allowed update field`,
      });
    }
  }

  const data = {};
  if (incoming.reportName !== undefined) {
    data.reportName = asRequiredString(incoming.reportName, 'reportName', errors, { max: 255 });
  }
  if (incoming.reportType !== undefined) {
    data.reportType = asOptionalEnum(incoming.reportType, REPORT_TYPES, 'reportType', errors);
  }
  if (incoming.description !== undefined) {
    data.description = asOptionalString(incoming.description, 'description', errors, { max: 4000 }) || null;
  }
  if (incoming.supportedFilters !== undefined) {
    data.supportedFilters = asOptionalArray(incoming.supportedFilters, 'supportedFilters', errors);
  }
  if (incoming.supportedColumns !== undefined) {
    data.supportedColumns = asOptionalArray(incoming.supportedColumns, 'supportedColumns', errors);
  }
  if (incoming.defaultSort !== undefined) {
    data.defaultSort = asOptionalString(incoming.defaultSort, 'defaultSort', errors, { max: 128 }) || null;
  }
  if (incoming.cacheTtlSeconds !== undefined) {
    data.cacheTtlSeconds = asOptionalNumber(incoming.cacheTtlSeconds, 'cacheTtlSeconds', errors);
  }
  if (incoming.isExportable !== undefined) {
    data.isExportable = asOptionalBoolean(incoming.isExportable, 'isExportable', errors);
  }
  if (incoming.isSchedulable !== undefined) {
    data.isSchedulable = asOptionalBoolean(incoming.isSchedulable, 'isSchedulable', errors);
  }
  if (incoming.isActive !== undefined) {
    data.isActive = asOptionalBoolean(incoming.isActive, 'isActive', errors);
  }
  if (incoming.metadata !== undefined) {
    data.metadata = asOptionalObject(incoming.metadata, 'metadata', errors);
  }
  if (incoming.allowedRoles !== undefined) {
    const roles = asOptionalArray(incoming.allowedRoles, 'allowedRoles', errors) || [];
    const normalized = [];
    for (const role of roles) {
      const match = asOptionalEnum(role, LOGICAL_ROLES, 'allowedRoles', errors);
      if (match) normalized.push(match);
    }
    data.allowedRoles = normalized;
  }

  if (errors.length) throw validationError(errors);
  if (!Object.keys(data).length) {
    throw validationError([{ field: 'body', message: 'at least one updatable field is required' }]);
  }
  return data;
}

function validateDefinitionListQuery(query = {}) {
  const errors = [];
  const data = {
    reportRef: asOptionalString(query.reportRef, 'reportRef', errors, { max: 64 }),
    reportCode: asOptionalString(query.reportCode, 'reportCode', errors, { max: 64 }),
    category: asOptionalEnum(query.category, REPORT_CATEGORIES, 'category', errors),
    reportType: asOptionalEnum(query.reportType, REPORT_TYPES, 'reportType', errors),
    requestId: asOptionalString(query.requestId, 'requestId', errors, { max: 128 }),
    dateFrom: asDate(query.dateFrom, 'dateFrom', errors),
    dateTo: asDate(query.dateTo, 'dateTo', errors),
    isActive: asOptionalBoolean(query.isActive, 'isActive', errors),
    search: asOptionalString(query.search || query.q, 'search', errors, { max: 255 }),
    ...asPagination(query, DEFINITION_SORT_FIELDS, errors),
  };
  if (errors.length) throw validationError(errors);
  return data;
}

function validateExecuteBody(body = {}) {
  const errors = [];
  const data = {
    category: asOptionalEnum(body.category, REPORT_CATEGORIES, 'category', errors),
    reportRef: asOptionalString(body.reportRef, 'reportRef', errors, { max: 64 }),
    reportCode: asOptionalString(body.reportCode, 'reportCode', errors, { max: 64 }),
    filters: asOptionalObject(body.filters, 'filters', errors) || {},
    grain: asOptionalString(body.grain, 'grain', errors, { max: 32 }),
    measures: asOptionalArray(body.measures, 'measures', errors),
    groupBy: asOptionalArray(body.groupBy, 'groupBy', errors),
    page: asOptionalNumber(body.page, 'page', errors),
    limit: asOptionalNumber(body.limit, 'limit', errors),
    sort: asOptionalString(body.sort, 'sort', errors, { max: 64 }),
    order: asOptionalString(body.order, 'order', errors, { max: 8 }),
    source: asOptionalString(body.source, 'source', errors, { max: 64 }),
    exportFormat: asOptionalEnum(
      body.exportFormat === 'EXCEL' ? 'XLSX' : body.exportFormat || body.format,
      EXPORT_FORMATS,
      'exportFormat',
      errors
    ),
  };

  // Allow flat filter keys on body
  if (!Object.keys(data.filters).length && body.dateFrom) {
    data.filters = {
      dateFrom: body.dateFrom,
      dateTo: body.dateTo,
      ventureId: body.ventureId,
      layoutId: body.layoutId,
    };
  }

  if (!data.category && !data.reportRef && !data.reportCode) {
    errors.push({
      field: 'category',
      message: 'category, reportRef, or reportCode is required',
    });
  }

  if (errors.length) throw validationError(errors);
  return data;
}

function validateDashboardListQuery(query = {}) {
  const errors = [];
  const data = {
    dashboardRef: asOptionalString(query.dashboardRef, 'dashboardRef', errors, { max: 64 }),
    search: asOptionalString(query.search || query.q, 'search', errors, { max: 255 }),
    dateFrom: asDate(query.dateFrom, 'dateFrom', errors),
    dateTo: asDate(query.dateTo, 'dateTo', errors),
    requestId: asOptionalString(query.requestId, 'requestId', errors, { max: 128 }),
    ...asPagination(query, DASHBOARD_SORT_FIELDS, errors),
  };
  if (errors.length) throw validationError(errors);
  return data;
}

function validateDashboardExecuteBody(body = {}) {
  const errors = [];
  const data = {
    filters: asOptionalObject(body.filters, 'filters', errors) || {},
    grain: asOptionalString(body.grain, 'grain', errors, { max: 32 }),
    title: asOptionalString(body.title, 'title', errors, { max: 255 }),
    widgets: asOptionalArray(body.widgets, 'widgets', errors),
    layout: asOptionalObject(body.layout, 'layout', errors),
    fullDefault: asOptionalBoolean(body.fullDefault, 'fullDefault', errors) || false,
    exportFormat: asOptionalEnum(
      body.exportFormat === 'EXCEL' ? 'XLSX' : body.exportFormat || body.format,
      EXPORT_FORMATS,
      'exportFormat',
      errors
    ),
    kpiKeys: asOptionalArray(body.kpiKeys, 'kpiKeys', errors),
    kpiOnly: asOptionalBoolean(body.kpiOnly, 'kpiOnly', errors) || false,
  };

  if (data.widgets) {
    for (let i = 0; i < data.widgets.length; i += 1) {
      const widget = data.widgets[i];
      if (!widget || typeof widget !== 'object') {
        errors.push({ field: `widgets[${i}]`, message: 'widget must be an object' });
        continue;
      }
      if (widget.widgetType) {
        asOptionalEnum(widget.widgetType, DASHBOARD_WIDGET_TYPES, `widgets[${i}].widgetType`, errors);
      }
    }
  }

  if (errors.length) throw validationError(errors);
  return data;
}

function validateKpiBody(body = {}) {
  const errors = [];
  const data = {
    kpiKeys: asOptionalArray(body.kpiKeys || body.kpis, 'kpiKeys', errors),
    filters: asOptionalObject(body.filters, 'filters', errors) || {},
    dashboardKey: asOptionalString(body.dashboardKey || body.dashboardRef, 'dashboardKey', errors, { max: 64 }),
    exportFormat: asOptionalEnum(
      body.exportFormat === 'EXCEL' ? 'XLSX' : body.exportFormat || body.format,
      EXPORT_FORMATS,
      'exportFormat',
      errors
    ),
  };
  if (!data.kpiKeys || !data.kpiKeys.length) {
    errors.push({ field: 'kpiKeys', message: 'kpiKeys must be a non-empty array' });
  }
  if (errors.length) throw validationError(errors);
  return data;
}

function validateExecutionListQuery(query = {}) {
  const errors = [];
  const data = {
    reportRef: asOptionalString(query.reportRef, 'reportRef', errors, { max: 64 }),
    reportCode: asOptionalString(query.reportCode, 'reportCode', errors, { max: 64 }),
    category: asOptionalEnum(query.category, REPORT_CATEGORIES, 'category', errors),
    executionStatus: asOptionalEnum(query.executionStatus, EXECUTION_STATUSES, 'executionStatus', errors),
    requestedBy: asOptionalNumber(query.requestedBy, 'requestedBy', errors),
    requestId: asOptionalString(query.requestId, 'requestId', errors, { max: 128 }),
    dateFrom: asDate(query.dateFrom, 'dateFrom', errors),
    dateTo: asDate(query.dateTo, 'dateTo', errors),
    ...asPagination(query, EXECUTION_SORT_FIELDS, errors),
  };
  if (errors.length) throw validationError(errors);
  return data;
}

function validateExportCreate(body = {}) {
  const errors = [];
  const data = {
    executionId: asOptionalString(body.executionId, 'executionId', errors, { max: 64 }),
    executionRef: asOptionalString(body.executionRef, 'executionRef', errors, { max: 64 }),
    exportFormat: asOptionalEnum(
      body.exportFormat === 'EXCEL' ? 'XLSX' : body.exportFormat || body.format,
      EXPORT_FORMATS,
      'exportFormat',
      errors
    ) || 'CSV',
    fileName: asOptionalString(body.fileName, 'fileName', errors, { max: 255 }),
  };
  if (!data.executionId && !data.executionRef) {
    errors.push({
      field: 'executionRef',
      message: 'executionId or executionRef is required',
    });
  }
  if (errors.length) throw validationError(errors);
  return data;
}

function validateExportListQuery(query = {}) {
  const errors = [];
  const data = {
    exportStatus: asOptionalEnum(query.exportStatus, EXPORT_STATUSES, 'exportStatus', errors),
    exportFormat: asOptionalEnum(
      query.exportFormat === 'EXCEL' ? 'XLSX' : query.exportFormat,
      EXPORT_FORMATS,
      'exportFormat',
      errors
    ),
    requestedBy: asOptionalNumber(query.requestedBy, 'requestedBy', errors),
    requestId: asOptionalString(query.requestId, 'requestId', errors, { max: 128 }),
    executionRef: asOptionalString(query.executionRef, 'executionRef', errors, { max: 64 }),
    dateFrom: asDate(query.dateFrom, 'dateFrom', errors),
    dateTo: asDate(query.dateTo, 'dateTo', errors),
    ...asPagination(query, EXPORT_SORT_FIELDS, errors),
  };
  if (errors.length) throw validationError(errors);
  return data;
}

module.exports = {
  validationError,
  LOGICAL_ROLES,
  DEFINITION_SORT_FIELDS,
  EXECUTION_SORT_FIELDS,
  EXPORT_SORT_FIELDS,
  DASHBOARD_SORT_FIELDS,
  DEFINITION_UPDATE_IMMUTABLE,
  DEFINITION_UPDATE_ALLOWLIST,
  MAX_PAGE_SIZE,
  DEFAULT_PAGE_SIZE,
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
};
