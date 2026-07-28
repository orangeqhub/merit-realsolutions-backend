'use strict';

/**
 * Plot Module Milestone 2 — model registration, attributes, associations, helpers.
 */
require('dotenv').config();

const db = require('../models');
const plotConstants = require('../constants/plot');
const helpers = require('../utils/plotDomainHelpers');

const REQUIRED_MODELS = [
  'PlotInventoryPlot',
  'PlotPriceHistory',
  'PlotOwnershipRecord',
  'PlotDocument',
  'PlotNote',
  'PlotStatusHistory',
  'PlotTimelineEvent',
];

const REQUIRED_PLOT_ATTRS = [
  'unitCode', 'displayName', 'propertyType', 'propertySubtype', 'customTypeLabel',
  'length', 'width', 'front', 'back', 'left', 'right',
  'area', 'areaUnit', 'roadWidth',
  'basePrice', 'launchPrice', 'currentPrice', 'offerPrice',
  'negotiatedPrice', 'finalSalePrice',
  'estimatedTaxes', 'estimatedRegistrationCharges',
  'lifecycleStatus', 'bookingState',
  'ownershipType', 'currentOwnerRef',
  'isCorner', 'isPremium', 'isBlocked', 'isLitigation',
  'isMortgaged', 'isVerified', 'isFeatured', 'isDeleted',
  'approvedBy', 'blockedBy', 'transferredBy',
  'attributes',
  // Legacy BC
  'plotRef', 'plotNumber', 'layoutRef', 'status',
  'areaSqYards', 'ratePerSqYard', 'totalPrice',
  'activeReservationId', 'activeBookingId',
];

const REQUIRED_ASSOCIATIONS = {
  PlotInventoryPlot: [
    'priceHistory', 'ownershipRecords', 'documents', 'notes',
    'statusHistory', 'timelineEvents', 'creator', 'updater',
  ],
  PlotPriceHistory: ['plot'],
  PlotOwnershipRecord: ['plot'],
  PlotDocument: ['plot'],
  PlotNote: ['plot'],
};

function main() {
  const failures = [];

  for (const name of REQUIRED_MODELS) {
    if (!db[name]) failures.push(`missing_model:${name}`);
  }

  const Plot = db.PlotInventoryPlot;
  if (Plot) {
    const attrs = Plot.rawAttributes || {};
    for (const key of REQUIRED_PLOT_ATTRS) {
      if (!attrs[key]) failures.push(`missing_attr:${key}`);
    }
    if (attrs.status?.type?.constructor?.key !== 'ENUM'
      && String(attrs.status?.type) !== 'ENUM') {
      // Sequelize stores ENUM differently across versions — ensure default Available
      if (attrs.status?.defaultValue !== 'Available') {
        failures.push(`legacy_status_default:${attrs.status?.defaultValue}`);
      }
    } else if (attrs.status?.defaultValue !== 'Available') {
      failures.push(`legacy_status_default:${attrs.status?.defaultValue}`);
    }

    const defaults = {
      propertyType: plotConstants.DEFAULT_PROPERTY_TYPE,
      areaUnit: plotConstants.DEFAULT_AREA_UNIT,
      lifecycleStatus: plotConstants.DEFAULT_LIFECYCLE_STATUS,
      bookingState: plotConstants.DEFAULT_BOOKING_STATE,
      ownershipType: plotConstants.DEFAULT_OWNERSHIP_TYPE,
    };
    for (const [key, expected] of Object.entries(defaults)) {
      if (attrs[key]?.defaultValue !== expected) {
        failures.push(`default_mismatch:${key}:${attrs[key]?.defaultValue}`);
      }
    }
  }

  for (const [modelName, aliases] of Object.entries(REQUIRED_ASSOCIATIONS)) {
    const model = db[modelName];
    if (!model) continue;
    const assocs = model.associations || {};
    for (const alias of aliases) {
      if (!assocs[alias]) failures.push(`missing_assoc:${modelName}.${alias}`);
    }
  }

  // Helper smoke checks (no DB writes)
  if (helpers.normalizePropertyType('villa') !== 'VILLA') {
    failures.push('helper_propertyType');
  }
  if (helpers.mapLegacyStatusToLifecycle('Booked') !== 'BOOKED') {
    failures.push('helper_legacy_to_lifecycle');
  }
  if (helpers.mapLifecycleToLegacyStatus('PARTIALLY_PAID') !== 'Booked') {
    failures.push('helper_lifecycle_to_legacy');
  }
  if (helpers.normalizeBookingState('payment_completed') !== 'PAYMENT_COMPLETED') {
    failures.push('helper_bookingState');
  }
  if (!helpers.isValidLifecycleStatus('AVAILABLE')) {
    failures.push('helper_isValidLifecycle');
  }
  if (helpers.isValidLifecycleStatus('NOT_A_STATUS')) {
    failures.push('helper_invalid_lifecycle_accepted');
  }

  const defaults = helpers.defaultPlotModuleFields();
  if (defaults.propertyType !== 'RESIDENTIAL_PLOT' || defaults.bookingState !== 'NONE') {
    failures.push('helper_defaults');
  }

  const view = helpers.readPlotModuleFields({
    plotRef: 'PLT-1',
    plotNumber: 'A-1',
    status: 'Reserved',
    areaSqYards: 200,
    totalPrice: 1000000,
  });
  if (view.lifecycleStatus !== 'RESERVED' || view.bookingState !== 'RESERVED') {
    failures.push('helper_read_view');
  }
  if (view.area !== 200 || view.currentPrice !== 1000000) {
    failures.push('helper_read_fallback_price_area');
  }

  console.log('models', REQUIRED_MODELS.map((n) => [n, Boolean(db[n])]));
  console.log('plot_attr_count', Object.keys(Plot?.rawAttributes || {}).length);
  console.log('assoc_plot', Object.keys(Plot?.associations || {}));

  if (failures.length) {
    console.error('PLOT_M2_VERIFY_FAILED', failures);
    process.exitCode = 1;
  } else {
    console.log('PLOT_M2_VERIFY_OK');
  }

  // Close pool if opened
  if (db.sequelize) {
    return db.sequelize.close().catch(() => undefined);
  }
  return undefined;
}

Promise.resolve()
  .then(main)
  .catch((error) => {
    console.error('PLOT_M2_VERIFY_ERROR', error);
    process.exitCode = 1;
  });
