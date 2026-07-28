'use strict';

/**
 * Booking Engine policies (amounts, sources, convert defaults).
 */

const {
  DEFAULT_BOOKING_SOURCE,
  DEFAULT_CURRENCY,
  DEFAULT_PROJECTION_SOURCE,
  DEFAULT_BOOKING_ENGINE_STATUS,
} = require('../../constants/bookingModule');

function roundMoney(value) {
  return Number(Number(value || 0).toFixed(2));
}

function normalizeSource(source) {
  const raw = String(source || DEFAULT_BOOKING_SOURCE).trim().toUpperCase();
  if (['WEBSITE', 'ADMIN', 'SALES_CRM', 'AGENT', 'API'].includes(raw)) {
    if (raw === 'AGENT' || raw === 'API') return 'SALES_CRM';
    return raw;
  }
  return DEFAULT_BOOKING_SOURCE;
}

function resolveAgreementValue({ agreementValue, propertyPrice, plot } = {}) {
  if (agreementValue != null && agreementValue !== '') {
    return roundMoney(agreementValue);
  }
  if (propertyPrice != null && propertyPrice !== '') {
    return roundMoney(propertyPrice);
  }
  if (plot?.totalPrice != null) return roundMoney(plot.totalPrice);
  if (plot?.currentPrice != null) return roundMoney(plot.currentPrice);
  return 0;
}

function buildProjectionAmounts({
  agreedSaleValue,
  advancePaid = 0,
} = {}) {
  const expected = roundMoney(agreedSaleValue);
  const paid = roundMoney(Math.max(0, advancePaid));
  const remaining = roundMoney(Math.max(0, expected - paid));
  const progressPercent = expected <= 0
    ? 0
    : roundMoney(Math.min(100, (paid / expected) * 100));
  return {
    currency: DEFAULT_CURRENCY,
    agreedSaleValue: expected,
    expectedTotal: expected,
    totalPaidProjected: paid,
    remainingBalance: remaining,
    progressPercent,
    projectionSource: DEFAULT_PROJECTION_SOURCE,
  };
}

function initialConvertStatus({
  draft = false,
  advancePaid = 0,
  agreedSaleValue = 0,
} = {}) {
  if (draft) return 'DRAFT';
  const paid = Number(advancePaid) || 0;
  const expected = Number(agreedSaleValue) || 0;
  if (expected > 0 && paid >= expected) return 'FULLY_PAID';
  if (paid > 0) return 'PARTIALLY_PAID';
  return DEFAULT_BOOKING_ENGINE_STATUS;
}

module.exports = {
  roundMoney,
  normalizeSource,
  resolveAgreementValue,
  buildProjectionAmounts,
  initialConvertStatus,
  DEFAULT_BOOKING_SOURCE,
  DEFAULT_CURRENCY,
  DEFAULT_PROJECTION_SOURCE,
};
