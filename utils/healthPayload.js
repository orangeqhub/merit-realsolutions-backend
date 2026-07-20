'use strict';

function buildHealthPayload(serverState) {
  const applicationState = serverState.getApplicationState();
  const status = applicationState.toLowerCase();

  let message = serverState.error;
  if (!message) {
    if (applicationState === 'READY') message = 'Backend API is ready.';
    else if (applicationState === 'FAILED') message = 'Backend startup failed.';
    else message = `Backend is starting: ${serverState.stepLabel}`;
  }

  return {
    success: applicationState === 'READY',
    status,
    applicationState,
    message,
    phase: serverState.phase,
    step: serverState.step,
    totalSteps: serverState.totalSteps,
    stepLabel: serverState.stepLabel,
    startedAt: serverState.startedAt,
    readyAt: serverState.readyAt,
    uptimeSeconds: serverState.getUptimeSeconds(),
    timestamp: new Date().toISOString(),
    database: {
      connected: serverState.databaseConnected,
      status: serverState.databaseConnected ? 'connected' : 'pending',
    },
    migrations: {
      status: serverState.migrationsComplete ? 'complete' : 'pending',
      lastRunCount: serverState.lastMigrationCount,
    },
    seeds: {
      status: serverState.seedsComplete ? 'complete' : 'pending',
    },
  };
}

function healthHandler(req, res, serverState) {
  const payload = buildHealthPayload(serverState);
  const httpStatus = payload.applicationState === 'READY'
    ? 200
    : payload.applicationState === 'FAILED'
      ? 503
      : 503;
  return res.status(httpStatus).json(payload);
}

module.exports = {
  buildHealthPayload,
  healthHandler,
};
