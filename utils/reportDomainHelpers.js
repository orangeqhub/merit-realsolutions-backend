'use strict';

/**
 * Reports Module domain helpers (normalize / sanitize / read-only).
 * No aggregation engine, dashboard calculations, persistence workflows, or APIs.
 */

const {
  REPORT_CATEGORIES,
  REPORT_TYPES,
  EXECUTION_STATUSES,
  TERMINAL_EXECUTION_STATUSES,
  EXPORT_STATUSES,
  COMPLETE_EXPORT_STATUSES,
  EXPORT_FORMATS,
  DASHBOARD_WIDGET_TYPES,
  CACHE_POLICIES,
  CACHE_POLICY_TTL_SECONDS,
  DEFAULT_REPORT_CATEGORY,
  DEFAULT_REPORT_TYPE,
  DEFAULT_EXECUTION_STATUS,
  DEFAULT_EXPORT_STATUS,
  DEFAULT_EXPORT_FORMAT,
  DEFAULT_CACHE_POLICY,
  DEFAULT_DASHBOARD_WIDGET_TYPE,
  ALLOWED_REPORT_FILTER_KEYS,
} = require('../constants/reportsModule');

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function toPlain(row) {
  if (!row) return null;
  if (typeof row.get === 'function') return row.get({ plain: true });
  return row;
}

function normalizeEnum(value, allowed, fallback) {
  if (value == null || value === '') return fallback;
  const raw = String(value).trim();
  if (allowed.includes(raw)) return raw;
  const upper = raw.toUpperCase().replace(/[\s-]+/g, '_');
  const match = allowed.find((item) => String(item).toUpperCase() === upper);
  return match || fallback;
}

function normalizeReportCategory(value) {
  return normalizeEnum(value, REPORT_CATEGORIES, DEFAULT_REPORT_CATEGORY);
}

function normalizeReportType(value) {
  return normalizeEnum(value, REPORT_TYPES, DEFAULT_REPORT_TYPE);
}

function normalizeExecutionStatus(value) {
  return normalizeEnum(value, EXECUTION_STATUSES, DEFAULT_EXECUTION_STATUS);
}

function normalizeExportStatus(value) {
  return normalizeEnum(value, EXPORT_STATUSES, DEFAULT_EXPORT_STATUS);
}

function normalizeExportFormat(value) {
  return normalizeEnum(value, EXPORT_FORMATS, DEFAULT_EXPORT_FORMAT);
}

function normalizeDashboardWidgetType(value) {
  return normalizeEnum(value, DASHBOARD_WIDGET_TYPES, DEFAULT_DASHBOARD_WIDGET_TYPE);
}

function normalizeCachePolicy(value) {
  return normalizeEnum(value, CACHE_POLICIES, DEFAULT_CACHE_POLICY);
}

function resolveCacheTtlSeconds(policyOrTtl, customTtl = null) {
  if (typeof policyOrTtl === 'number' && Number.isFinite(policyOrTtl)) {
    return Math.max(0, Math.floor(policyOrTtl));
  }
  const policy = normalizeCachePolicy(policyOrTtl);
  if (policy === 'CUSTOM_TTL') {
    const n = Number(customTtl);
    return Number.isFinite(n) && n >= 0 ? Math.floor(n) : 0;
  }
  const mapped = CACHE_POLICY_TTL_SECONDS[policy];
  return mapped == null ? 0 : mapped;
}

/**
 * Report codes: SALES_SUMMARY style — uppercase, underscores, alphanumerics.
 */
function normalizeReportCode(value, { max = 64 } = {}) {
  if (value == null || value === '') return null;
  const raw = String(value).trim().toUpperCase().replace(/[\s-]+/g, '_').replace(/[^A-Z0-9_]/g, '');
  if (!raw) return null;
  return raw.slice(0, max);
}

/**
 * Report refs: RPT-REF-###### or passthrough when already RPT-prefixed.
 */
function normalizeReportRef(value, { pad = 6, prefix = 'RPT-REF-' } = {}) {
  if (value == null || value === '') return null;
  const raw = String(value).trim();
  if (/^RPT[-_]/i.test(raw)) return raw.toUpperCase();
  const digits = raw.replace(/\D/g, '');
  if (digits) return `${prefix}${digits.padStart(pad, '0')}`;
  return raw.toUpperCase().slice(0, 64);
}

function normalizeExecutionRef(value, { pad = 6, prefix = 'RPT-EXE-' } = {}) {
  if (value == null || value === '') return null;
  const raw = String(value).trim();
  if (/^RPT-EXE[-_]/i.test(raw) || /^RPT[-_]EXE/i.test(raw)) return raw.toUpperCase();
  const digits = raw.replace(/\D/g, '');
  if (digits) return `${prefix}${digits.padStart(pad, '0')}`;
  return raw.toUpperCase().slice(0, 64);
}

function normalizeExportRef(value, { pad = 6, prefix = 'RPT-EXP-' } = {}) {
  if (value == null || value === '') return null;
  const raw = String(value).trim();
  if (/^RPT-EXP[-_]/i.test(raw) || /^RPT[-_]EXP/i.test(raw)) return raw.toUpperCase();
  const digits = raw.replace(/\D/g, '');
  if (digits) return `${prefix}${digits.padStart(pad, '0')}`;
  return raw.toUpperCase().slice(0, 64);
}

function normalizeDashboardRef(value, { pad = 6, prefix = 'RPT-DASH-' } = {}) {
  if (value == null || value === '') return null;
  const raw = String(value).trim();
  if (/^RPT-DASH[-_]/i.test(raw) || /^RPT[-_]DASH/i.test(raw)) return raw.toUpperCase();
  const digits = raw.replace(/\D/g, '');
  if (digits) return `${prefix}${digits.padStart(pad, '0')}`;
  return raw.toUpperCase().slice(0, 64);
}

function normalizeFilterRef(value, { pad = 6, prefix = 'RPT-FLT-' } = {}) {
  if (value == null || value === '') return null;
  const raw = String(value).trim();
  if (/^RPT-FLT[-_]/i.test(raw) || /^RPT[-_]FLT/i.test(raw)) return raw.toUpperCase();
  const digits = raw.replace(/\D/g, '');
  if (digits) return `${prefix}${digits.padStart(pad, '0')}`;
  return raw.toUpperCase().slice(0, 64);
}

/**
 * Keep only allowlisted filter keys; strip sensitive / unknown keys.
 * Never retains aadhaar/pan/passport/token/password.
 */
function sanitizeReportFilters(filters = {}) {
  const source = isPlainObject(filters) ? filters : {};
  const out = {};
  for (const key of ALLOWED_REPORT_FILTER_KEYS) {
    if (!Object.prototype.hasOwnProperty.call(source, key)) continue;
    const value = source[key];
    if (value === undefined) continue;
    if (typeof value === 'string') {
      const trimmed = value.trim();
      if (trimmed === '') continue;
      out[key] = trimmed;
      continue;
    }
    out[key] = value;
  }
  return out;
}

function calculateDuration(startedAt, completedAt = new Date()) {
  if (!startedAt) return null;
  const start = startedAt instanceof Date ? startedAt : new Date(startedAt);
  const end = completedAt instanceof Date ? completedAt : new Date(completedAt);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return null;
  const ms = end.getTime() - start.getTime();
  return ms < 0 ? 0 : ms;
}

function isTerminalExecutionStatus(value) {
  return TERMINAL_EXECUTION_STATUSES.includes(normalizeExecutionStatus(value));
}

function isExportComplete(valueOrRow) {
  if (valueOrRow == null) return false;
  if (typeof valueOrRow === 'string') {
    return COMPLETE_EXPORT_STATUSES.includes(normalizeExportStatus(valueOrRow));
  }
  const plain = toPlain(valueOrRow) || {};
  return COMPLETE_EXPORT_STATUSES.includes(normalizeExportStatus(plain.exportStatus));
}

/**
 * Compact execution summary for audit resultSummary JSONB (no PII dumps).
 */
function buildExecutionSummary({
  status = null,
  rowCount = null,
  total = null,
  page = null,
  limit = null,
  measures = null,
  errorCode = null,
  message = null,
  cached = false,
  extra = null,
} = {}) {
  const summary = {
    status: status ? normalizeExecutionStatus(status) : null,
    rowCount: rowCount == null ? null : Number(rowCount),
    total: total == null ? null : Number(total),
    page: page == null ? null : Number(page),
    limit: limit == null ? null : Number(limit),
    cached: Boolean(cached),
    errorCode: errorCode == null ? null : String(errorCode).slice(0, 128),
    message: message == null ? null : String(message).slice(0, 500),
  };
  if (Array.isArray(measures)) {
    summary.measures = measures.map((m) => String(m).slice(0, 64)).slice(0, 50);
  } else if (isPlainObject(measures)) {
    summary.measures = measures;
  }
  if (isPlainObject(extra)) {
    summary.extra = extra;
  }
  return summary;
}

function mergeMetadata(prior, incoming) {
  const base = isPlainObject(prior) ? { ...prior } : {};
  if (!isPlainObject(incoming)) return base;
  for (const [key, value] of Object.entries(incoming)) {
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
    if (/aadhaar|pan|passport|token|password|secret/i.test(key)) continue;
    base[key] = value;
  }
  return base;
}

function softDeleteFilter({ includeDeleted = false } = {}) {
  if (includeDeleted) return {};
  return { deletedAt: null };
}

module.exports = {
  toPlain,
  isPlainObject,
  normalizeEnum,
  normalizeReportCategory,
  normalizeReportType,
  normalizeExecutionStatus,
  normalizeExportStatus,
  normalizeExportFormat,
  normalizeDashboardWidgetType,
  normalizeCachePolicy,
  resolveCacheTtlSeconds,
  normalizeReportCode,
  normalizeReportRef,
  normalizeExecutionRef,
  normalizeExportRef,
  normalizeDashboardRef,
  normalizeFilterRef,
  sanitizeReportFilters,
  calculateDuration,
  isTerminalExecutionStatus,
  isExportComplete,
  buildExecutionSummary,
  mergeMetadata,
  softDeleteFilter,
};
