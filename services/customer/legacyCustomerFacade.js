'use strict';

/**
 * Legacy Buyer/Seller (Users role=CUSTOMER) facade → Customer Runtime.
 *
 * Preserves existing User-centric response contracts while syncing the
 * canonical Customer aggregate via customerRuntime.
 */

const customerRuntime = require('./customerRuntime');

const CALLER = 'customer.legacyCustomerFacade';

function toPlain(row) {
  if (!row) return null;
  return typeof row.get === 'function' ? row.get({ plain: true }) : row;
}

/**
 * After legacy User create — ensure Customer row + timeline.
 * Never throws to caller (logs/returns error) unless { throwOnError: true }.
 */
async function afterLegacyCustomerCreated(user, {
  actorUserId = null,
  customerType = 'BUYER',
  notes = null,
  throwOnError = false,
} = {}) {
  try {
    const result = await customerRuntime.ensureCustomerForLegacyUser(user, {
      actorUserId,
      customerType,
      notes,
    });
    return { ok: true, ...result, source: CALLER };
  } catch (error) {
    if (throwOnError) throw error;
    return {
      ok: false,
      error: error.message,
      code: error.code || 'LEGACY_CUSTOMER_SYNC_FAILED',
      source: CALLER,
    };
  }
}

async function afterLegacyCustomerUpdated(user, payload = {}, {
  actorUserId = null,
  throwOnError = false,
} = {}) {
  try {
    const result = await customerRuntime.syncLegacyUserProfile(user, payload, {
      actorUserId,
    });
    return { ok: true, ...result, source: CALLER };
  } catch (error) {
    if (throwOnError) throw error;
    return {
      ok: false,
      error: error.message,
      code: error.code || 'LEGACY_CUSTOMER_PROFILE_SYNC_FAILED',
      source: CALLER,
    };
  }
}

async function afterLegacyCustomerStatusChanged(userId, status, {
  actorUserId = null,
  throwOnError = false,
} = {}) {
  try {
    const result = await customerRuntime.syncLegacyUserStatus(userId, status, {
      actorUserId,
    });
    return { ok: true, ...result, source: CALLER };
  } catch (error) {
    if (throwOnError) throw error;
    return {
      ok: false,
      error: error.message,
      code: error.code || 'LEGACY_CUSTOMER_STATUS_SYNC_FAILED',
      source: CALLER,
    };
  }
}

module.exports = {
  CALLER,
  toPlain,
  afterLegacyCustomerCreated,
  afterLegacyCustomerUpdated,
  afterLegacyCustomerStatusChanged,
  customerRuntime,
};
