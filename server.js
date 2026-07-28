'use strict';
require('dotenv').config();
const app = require('./app');
const serverState = require('./state');
const { bootstrapApplication } = require('./bootstrap/startup');

const PORT = process.env.PORT || 3002;

async function startServer() {
  app.listen(PORT, () => {
    console.log(
      `Merit Real Solutions backend listening on http://localhost:${PORT} (initializing...)`
    );
  });

  try {
    await bootstrapApplication();
    console.log(
      `Backend ready in ${process.env.NODE_ENV || 'development'} mode on http://localhost:${PORT}`
    );
  } catch (error) {
    serverState.markFailed(error);
    console.error('[startup] Bootstrap failed. HTTP server remains up so /api/health can report status.');
    console.error('[startup] Fix the database/schema issue and restart the process.');
    // Do not process.exit — keep /health and /api/health available for operators and the frontend banner.
  }
}

process.on('unhandledRejection', (reason) => {
  console.error('[process] Unhandled promise rejection:', reason);
});

process.on('uncaughtException', (error) => {
  console.error('[process] Uncaught exception:', error);
  serverState.markFailed(error);
});

startServer();
