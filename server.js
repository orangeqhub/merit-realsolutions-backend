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
    console.error('Startup failed. Exiting process.');
    process.exit(1);
  }
}

startServer();
