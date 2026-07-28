'use strict';

/**
 * Customer CRM policies (notes, tags, preferences, communication).
 * No persistence workflows / timeline writes.
 */

const {
  TERMINAL_CUSTOMER_LIFECYCLE_STATUSES,
} = require('../../constants/customerModule');
const {
  resolveCurrentLifecycleStatus,
} = require('./customerLifecycleTransitions');
const {
  crmUpdateNotAllowed,
  tagLimitExceeded,
  preferenceUpdateNotAllowed,
} = require('./customerCrmErrors');

const DEFAULT_MAX_TAGS = 20;
const DEFAULT_MAX_NOTE_BODY = 20000;

function toPlain(row) {
  if (!row) return null;
  return typeof row.get === 'function' ? row.get({ plain: true }) : row;
}

function assertCrmCustomerWritable(customer, { allowArchived = false } = {}) {
  const plain = toPlain(customer) || {};
  const status = resolveCurrentLifecycleStatus(plain);
  const number = plain.customerNumber || plain.id;

  if (status === 'MERGED') {
    throw crmUpdateNotAllowed('customer is MERGED', { customerNumber: number, status });
  }
  if (status === 'BLACKLISTED') {
    throw crmUpdateNotAllowed('customer is BLACKLISTED', { customerNumber: number, status });
  }
  if (status === 'ARCHIVED' && !allowArchived) {
    throw crmUpdateNotAllowed('customer is ARCHIVED', { customerNumber: number, status });
  }
  if (TERMINAL_CUSTOMER_LIFECYCLE_STATUSES.includes(status) && status !== 'ARCHIVED') {
    throw crmUpdateNotAllowed(`customer status ${status} blocks CRM updates`, {
      customerNumber: number,
      status,
    });
  }
  return status;
}

function assertTagLimit(existingCount, {
  adding = 1,
  maxTags = DEFAULT_MAX_TAGS,
  customerId = null,
} = {}) {
  const next = Number(existingCount || 0) + Number(adding || 0);
  if (next > maxTags) {
    throw tagLimitExceeded(maxTags, customerId);
  }
  return { ok: true, next, maxTags };
}

function assertPreferenceUpdatePolicy(customer, payload = {}) {
  assertCrmCustomerWritable(customer);

  if (payload.budgetMin != null && payload.budgetMax != null) {
    const min = Number(payload.budgetMin);
    const max = Number(payload.budgetMax);
    if (Number.isFinite(min) && Number.isFinite(max) && min > max) {
      throw preferenceUpdateNotAllowed('budgetMin cannot exceed budgetMax', {
        budgetMin: min,
        budgetMax: max,
      });
    }
  }

  if (payload.preferredPlotSizeMin != null && payload.preferredPlotSizeMax != null) {
    const min = Number(payload.preferredPlotSizeMin);
    const max = Number(payload.preferredPlotSizeMax);
    if (Number.isFinite(min) && Number.isFinite(max) && min > max) {
      throw preferenceUpdateNotAllowed('preferredPlotSizeMin cannot exceed preferredPlotSizeMax', {
        preferredPlotSizeMin: min,
        preferredPlotSizeMax: max,
      });
    }
  }

  return { ok: true };
}

function assertCommunicationPreferencePolicy(customer, payload = {}) {
  assertCrmCustomerWritable(customer);
  if (payload.doNotContact === true && payload.preferredCommunicationMethod
    && payload.preferredCommunicationMethod !== 'NONE') {
    // Allowed — DNC overrides outbound; method retained for record
  }
  return { ok: true };
}

function assertNoteUpdatePolicy(customer, note) {
  assertCrmCustomerWritable(customer);
  const plain = toPlain(note) || {};
  if (plain.deletedAt) {
    throw crmUpdateNotAllowed('note is archived', { noteId: plain.id });
  }
  return { ok: true };
}

module.exports = {
  DEFAULT_MAX_TAGS,
  DEFAULT_MAX_NOTE_BODY,
  toPlain,
  assertCrmCustomerWritable,
  assertTagLimit,
  assertPreferenceUpdatePolicy,
  assertCommunicationPreferencePolicy,
  assertNoteUpdatePolicy,
};
