'use strict';

const {
  serializeSequelizeError,
  isSequelizeError,
  formatSequelizeErrorMessage,
} = require('../utils/sequelizeError');

const notFoundHandler = (req, res) => {
  res.status(404).json({
    success: false,
    message: `API endpoint '${req.originalUrl}' not found.`,
    errors: []
  });
};

const errorHandler = (err, req, res, next) => {
  console.error('Unhandled server error:', err);

  let statusCode = err.status || 500;
  let message = 'An unexpected database or server error occurred.';
  let errors = [];

  if (err.code === 'LIMIT_FILE_SIZE') {
    statusCode = 400;
    message = 'File size limit exceeded.';
    errors = [{ field: 'file', message: 'File is too large. Maximum allowed size is 10MB.' }];
  } else if (err.name === 'MulterError') {
    statusCode = 400;
    message = `Upload error: ${err.message}`;
    errors = [{ field: 'file', message: err.message }];
  } else if (err.name === 'SequelizeConnectionRefusedError' || err.name === 'SequelizeConnectionError') {
    statusCode = 503;
    message = 'Database is unavailable. Please ensure PostgreSQL is running and try again.';
  } else if (isSequelizeError(err)) {
    statusCode = err.status || 400;
    message = formatSequelizeErrorMessage(err);
    errors = err.errors?.length
      ? err.errors.map((item) => ({
          field: item.path || null,
          message: item.message || null,
          type: item.type || null,
          value: item.value ?? null,
        }))
      : [];
  } else if (process.env.NODE_ENV === 'development') {
    message = err.message;
    errors = err.stack ? [err.stack] : [];
  }

  const payload = {
    success: false,
    message,
    errors,
  };

  if (process.env.NODE_ENV === 'development' && isSequelizeError(err)) {
    payload.sequelize = serializeSequelizeError(err);
  }

  return res.status(statusCode).json(payload);
};

module.exports = {
  notFoundHandler,
  errorHandler
};
