'use strict';

/**
 * Reports Module Milestone 3 — Report Aggregation Engine verification.
 * Prints REPORTS_M3_VERIFY_OK on success.
 */
require('dotenv').config();

const fs = require('fs');
const path = require('path');
const db = require('../models');
const { migrateReportsModuleV1 } = require('../bootstrap/schemaPatches');
const engine = require('../services/reports/reportAggregationEngine');
const validators = require('../services/reports/reportAggregationValidators');
const policies = require('../services/reports/reportAggregationPolicies');
const errors = require('../services/reports/reportAggregationErrors');
const { REPORT_CATEGORIES } = require('../constants/reportsModule');

const ROOT = path.join(__dirname, '..');

function assert(failures, condition, label) {
  if (!condition) failures.push(label);
}

function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

function isPlainDto(value) {
  if (value == null) return true;
  if (typeof value !== 'object') return true;
  if (typeof value.get === 'function') return false;
  if (value.constructor && value.constructor.name === 'model') return false;
  return true;
}

async function main() {
  const failures = [];

  await db.sequelize.authenticate();
  await migrateReportsModuleV1();

  // Files present
  for (const rel of [
    'services/reports/reportAggregationEngine.js',
    'services/reports/reportAggregationValidators.js',
    'services/reports/reportAggregationPolicies.js',
    'services/reports/reportAggregationErrors.js',
  ]) {
    assert(failures, fs.existsSync(path.join(ROOT, rel)), `file:${rel}`);
  }

  // Error classes
  assert(failures, typeof errors.ReportAggregationError === 'function', 'err_base');
  assert(failures, typeof errors.InvalidReportFilterError === 'function', 'err_filter');
  assert(failures, typeof errors.UnsupportedReportError === 'function', 'err_unsupported');
  assert(failures, typeof errors.AggregationLimitExceededError === 'function', 'err_limit');

  // Policies / validators surfaces
  assert(failures, policies.AGGREGATION_MEASURES.includes('COUNT'), 'policy_measures');
  assert(failures, policies.REPORT_GRAINS.includes('MONTHLY'), 'policy_grains');
  assert(failures, typeof validators.validateAggregationRequest === 'function', 'validator_request');

  // Engine surface
  assert(failures, typeof engine.runReport === 'function', 'engine_run');
  assert(failures, typeof engine.listSupportedCategories === 'function', 'engine_list');
  const supported = engine.listSupportedCategories();
  assert(failures, Array.isArray(supported) && supported.length >= 18, `engine_categories:${supported.length}`);

  for (const cat of [
    'SALES', 'BOOKING', 'PAYMENT', 'COLLECTION', 'OUTSTANDING', 'CUSTOMER',
    'CUSTOMER_GROWTH', 'PLOT_AVAILABILITY', 'PLOT_INVENTORY', 'VENTURE_PERFORMANCE',
    'LAYOUT_OCCUPANCY', 'REVENUE', 'CASH_FLOW', 'PAYMENT_METHOD', 'BOOKING_CONVERSION',
    'CANCELLATION', 'REGISTRATION', 'CUSTOM',
  ]) {
    assert(failures, supported.includes(cat), `supported:${cat}`);
    assert(failures, REPORT_CATEGORIES.includes(cat), `constant_category:${cat}`);
  }

  // Filter validation
  let threw = false;
  try {
    validators.validateAggregationRequest({ category: 'NOT_A_REAL_CATEGORY' });
  } catch (error) {
    threw = true;
    assert(failures, error instanceof errors.UnsupportedReportError
      || error.name === 'UnsupportedReportError', 'validate_unsupported_type');
  }
  assert(failures, threw, 'validate_unsupported_thrown');

  threw = false;
  try {
    validators.validateAggregationRequest({
      category: 'SALES',
      dateFrom: '2026-12-01',
      dateTo: '2026-01-01',
    });
  } catch (error) {
    threw = true;
    assert(failures, error instanceof errors.InvalidReportFilterError
      || error.name === 'InvalidReportFilterError', 'validate_date_order_type');
  }
  assert(failures, threw, 'validate_date_order_thrown');

  threw = false;
  try {
    policies.assertDateRangeAllowed({
      dateFrom: new Date('2020-01-01'),
      dateTo: new Date('2026-01-01'),
    });
  } catch (error) {
    threw = true;
    assert(failures, error instanceof errors.AggregationLimitExceededError
      || error.name === 'AggregationLimitExceededError', 'policy_date_limit_type');
  }
  assert(failures, threw, 'policy_date_limit_thrown');

  // Run a subset of categories (fast + representative)
  const sampleCategories = [
    'BOOKING',
    'PAYMENT',
    'COLLECTION',
    'CUSTOMER',
    'PLOT_AVAILABILITY',
    'REGISTRATION',
    'CUSTOM',
    'MONTHLY',
  ];

  for (const category of sampleCategories) {
    const dto = await engine.runReport({
      category,
      grain: category === 'MONTHLY' ? undefined : 'MONTHLY',
      filters: {
        dateFrom: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000),
        dateTo: new Date(),
      },
      page: 1,
      limit: 20,
      source: category === 'CUSTOM' ? 'bookings' : undefined,
    });

    assert(failures, dto && dto.category, `dto_category:${category}`);
    assert(failures, dto.meta && dto.meta.readOnly === true, `dto_readonly:${category}`);
    assert(failures, dto.measures && typeof dto.measures.count === 'number', `dto_measures:${category}`);
    assert(failures, Array.isArray(dto.groups), `dto_groups:${category}`);
    assert(failures, Array.isArray(dto.series), `dto_series:${category}`);
    assert(failures, dto.summary && dto.summary.status === 'SUCCEEDED', `dto_summary:${category}`);
    assert(failures, isPlainDto(dto), `dto_plain:${category}`);
    assert(failures, !dto.rows || Array.isArray(dto.rows), `dto_rows:${category}`);

    if (category === 'REGISTRATION') {
      assert(failures, dto.stub === true, 'registration_stub');
    }
  }

  // Read-only source scan — engine must not mutate upstream models
  const engineSrc = read('services/reports/reportAggregationEngine.js');
  assert(failures, !/\.create\s*\(/.test(engineSrc), 'readonly_no_create');
  assert(failures, !/\.update\s*\(/.test(engineSrc), 'readonly_no_update');
  assert(failures, !/\.destroy\s*\(/.test(engineSrc), 'readonly_no_destroy');
  assert(failures, !/\.bulkCreate\s*\(/.test(engineSrc), 'readonly_no_bulkCreate');
  assert(failures, !/\.save\s*\(/.test(engineSrc), 'readonly_no_save');
  assert(
    failures,
    /CompanyVenture|PlotInventoryPlot|Booking|Payment|Customer/.test(engineSrc),
    'reads_upstream_models'
  );

  // Upstream modules unaffected
  assert(failures, Boolean(db.Booking) && typeof db.Booking.findOne === 'function', 'upstream_booking');
  assert(failures, Boolean(db.Payment) && typeof db.Payment.findOne === 'function', 'upstream_payment');
  assert(failures, Boolean(db.Customer) && typeof db.Customer.findOne === 'function', 'upstream_customer');
  assert(failures, Boolean(db.PlotInventoryPlot), 'upstream_plot');
  assert(failures, Boolean(db.CompanyVenture), 'upstream_venture');
  assert(
    failures,
    Boolean(db.Booking.associations?.payments) || Boolean(db.Payment.associations?.booking),
    'upstream_assoc_intact'
  );

  // Aggregation milestone: controller/routes may exist from later milestones,
  // but must remain thin (no direct aggregation / model writes).
  const controllerPath = path.join(ROOT, 'controllers/reportsModuleController.js');
  if (fs.existsSync(controllerPath)) {
    const controllerSrc = fs.readFileSync(controllerPath, 'utf8');
    assert(failures, /reportsApiService/.test(controllerSrc), 'controller_thin_api');
    assert(failures, !/reportAggregationEngine\.runReport/.test(controllerSrc), 'controller_no_agg');
    assert(failures, !/ReportDefinition\.create\b/.test(controllerSrc), 'controller_no_def_create');
  }
  const routesPath = path.join(ROOT, 'routes/v1/admin/reportsModule.js');
  if (fs.existsSync(routesPath)) {
    const routesSrc = fs.readFileSync(routesPath, 'utf8');
    assert(failures, /reportsModuleController/.test(routesSrc), 'routes_use_controller');
    assert(failures, !/reportAggregationEngine/.test(routesSrc), 'routes_no_agg');
  }

  if (failures.length) {
    console.error('REPORTS_M3_VERIFY_FAILED', failures);
    process.exitCode = 1;
  } else {
    console.log('REPORTS_M3_VERIFY_OK');
  }

  await db.sequelize.close();
}

main().catch(async (error) => {
  console.error('REPORTS_M3_VERIFY_ERROR', error);
  process.exitCode = 1;
  try { await db.sequelize.close(); } catch { /* ignore */ }
});
