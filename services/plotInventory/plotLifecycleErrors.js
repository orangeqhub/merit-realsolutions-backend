'use strict';

/**
 * Domain errors for the Plot Lifecycle Engine.
 */

class PlotLifecycleError extends Error {
  /**
   * @param {string} message
   * @param {{ code?: string, status?: number, details?: object }} [options]
   */
  constructor(message, { code = 'PLOT_LIFECYCLE_ERROR', status = 409, details = null } = {}) {
    super(message);
    this.name = 'PlotLifecycleError';
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

function plotNotFound(identifier) {
  return new PlotLifecycleError(`Plot not found: ${identifier}`, {
    code: 'PLOT_NOT_FOUND',
    status: 404,
    details: { identifier },
  });
}

function invalidLifecycleStatus(value) {
  return new PlotLifecycleError(`Invalid lifecycle status: ${value}`, {
    code: 'INVALID_LIFECYCLE_STATUS',
    status: 400,
    details: { value },
  });
}

function invalidTransition(fromStatus, toStatus, allowed = []) {
  return new PlotLifecycleError(
    `Invalid plot lifecycle transition: ${fromStatus || 'null'} → ${toStatus}`,
    {
      code: 'INVALID_PLOT_TRANSITION',
      status: 409,
      details: { fromStatus, toStatus, allowed },
    }
  );
}

function overrideReasonRequired() {
  return new PlotLifecycleError('Admin lifecycle override requires a non-empty reason', {
    code: 'LIFECYCLE_OVERRIDE_REASON_REQUIRED',
    status: 400,
  });
}

function plotDeleted(plotRef) {
  return new PlotLifecycleError(`Plot is soft-deleted and cannot change lifecycle: ${plotRef}`, {
    code: 'PLOT_DELETED',
    status: 409,
    details: { plotRef },
  });
}

function plotRestricted(plotRef, flag, toStatus) {
  return new PlotLifecycleError(
    `Plot ${plotRef} is marked ${flag}; transition to ${toStatus} requires forceOverride`,
    {
      code: 'PLOT_TRANSITION_RESTRICTED',
      status: 409,
      details: { plotRef, flag, toStatus },
    }
  );
}

module.exports = {
  PlotLifecycleError,
  plotNotFound,
  invalidLifecycleStatus,
  invalidTransition,
  overrideReasonRequired,
  plotDeleted,
  plotRestricted,
};
