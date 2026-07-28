'use strict';

const {
  serializeSequelizeError,
  isSequelizeError,
  formatSequelizeErrorMessage,
} = require('../utils/sequelizeError');

const notFoundHandler = (req, res) => {
  const payload = {
    success: false,
    message: `API endpoint '${req.originalUrl}' not found.`,
    code: 'NOT_FOUND',
    errors: [],
  };
  const requestId = req.requestId || req.headers['x-request-id'] || null;
  if (requestId) payload.requestId = requestId;
  res.status(404).json(payload);
};

const errorHandler = (err, req, res, next) => {
  const requestId = req.requestId || req.headers['x-request-id'] || null;
  // Structured server log — never include tokens / secrets / KYC document numbers / full PII
  console.error(JSON.stringify({
    scope: 'errorHandler',
    requestId,
    method: req.method,
    path: req.originalUrl,
    actor: req.user?.id || null,
    code: err.code || err.name || null,
    message: err.message,
    status: err.status || 500,
  }));

  let statusCode = err.status || 500;
  let message = 'An unexpected database or server error occurred.';
  let errors = [];
  let code = err.code || undefined;

  // Domain / API validation errors (Plot, Booking, Payment, Customer modules)
  if (err.name === 'PlotLifecycleError' || err.name === 'BookingError'
    || err.name === 'ReservationError' || err.name === 'BookingApiValidationError'
    || err.name === 'PaymentError' || err.name === 'ReceiptError'
    || err.name === 'PaymentApiValidationError'
    || err.name === 'CustomerLifecycleError' || err.name === 'CustomerCrmError'
    || err.name === 'CustomerApiValidationError'
    || err.name === 'InvalidLifecycleTransition' || err.name === 'CustomerAlreadyActive'
    || err.name === 'CustomerAlreadyMerged' || err.name === 'CustomerBlacklisted'
    || err.name === 'CustomerArchived' || err.name === 'CustomerValidationError'
    || err.name === 'DuplicateRelationshipError' || err.name === 'InvalidRelationshipError'
    || err.name === 'DuplicateTagError' || err.name === 'CustomerNoteError'
    || err.name === 'CustomerPreferenceError'
    || err.code === 'VALIDATION_ERROR'
    || err.code === 'PLOT_NOT_FOUND' || err.code === 'INVALID_PLOT_TRANSITION'
    || err.code === 'LAYOUT_NOT_FOUND' || err.code === 'PLOT_NUMBER_EXISTS'
    || err.code === 'INVALID_LIFECYCLE_STATUS' || err.code === 'PLOT_DELETED'
    || err.code === 'PLOT_TRANSITION_RESTRICTED'
    || err.code === 'LIFECYCLE_OVERRIDE_REASON_REQUIRED'
    || err.code === 'BOOKING_NOT_FOUND' || err.code === 'RESERVATION_NOT_FOUND'
    || err.code === 'INVALID_BOOKING_TRANSITION' || err.code === 'INVALID_RESERVATION_TRANSITION'
    || err.code === 'PLOT_NOT_AVAILABLE' || err.code === 'PAYMENT_PROJECTION_NOT_FOUND'
    || err.code === 'PAYMENT_NOT_FOUND' || err.code === 'INVALID_PAYMENT_TRANSITION'
    || err.code === 'PAYMENT_NOT_POSTED' || err.code === 'RECEIPT_NOT_FOUND'
    || err.code === 'RECEIPT_NOT_ISSUED' || err.code === 'RECEIPT_IMMUTABLE'
    || err.code === 'SCHEDULE_NOT_FOUND' || err.code === 'SCHEDULE_EXISTS'
    || err.code === 'ALLOCATION_INVALID' || err.code === 'DUPLICATE_PAYMENT_NUMBER'
    || err.code === 'PAYMENT_UPDATE_FORBIDDEN' || err.code === 'PAYMENT_TERMINAL'
    || err.code === 'PAYMENT_REVERSAL_INVALID' || err.code === 'BOOKING_NOT_ACTIVE'
    || err.code === 'CUSTOMER_NOT_FOUND' || err.code === 'INVALID_LIFECYCLE_TRANSITION'
    || err.code === 'CUSTOMER_ALREADY_ACTIVE' || err.code === 'CUSTOMER_ALREADY_MERGED'
    || err.code === 'CUSTOMER_BLACKLISTED' || err.code === 'CUSTOMER_ARCHIVED'
    || err.code === 'CUSTOMER_VALIDATION_ERROR' || err.code === 'DUPLICATE_RELATIONSHIP'
    || err.code === 'INVALID_RELATIONSHIP' || err.code === 'DUPLICATE_TAG'
    || err.code === 'CUSTOMER_NOTE_ERROR' || err.code === 'CUSTOMER_PREFERENCE_ERROR'
    || err.code === 'CUSTOMER_NOTE_NOT_FOUND' || err.code === 'CUSTOMER_TAG_NOT_FOUND'
    || err.code === 'CUSTOMER_RELATIONSHIP_NOT_FOUND'
    || err.code === 'CUSTOMER_CRM_VALIDATION_ERROR'
    || err.code === 'CUSTOMER_UPDATE_FORBIDDEN'
    || err.name === 'ReportsApiValidationError' || err.name === 'ReportsApiError'
    || err.code === 'REPORTS_ACCESS_DENIED' || err.code === 'REPORT_EXECUTION_RESTRICTED'
    || err.code === 'REPORT_CATEGORY_RESTRICTED' || err.code === 'REPORTS_DEFINITION_WRITE_DENIED'
    || err.code === 'REPORT_DEFINITION_NOT_FOUND' || err.code === 'REPORT_DEFINITION_EXISTS'
    || err.code === 'REPORT_DEFINITION_INACTIVE' || err.code === 'REPORT_EXECUTION_NOT_FOUND'
    || err.code === 'REPORT_EXPORT_NOT_FOUND' || err.code === 'DASHBOARD_NOT_FOUND'
    || err.code === 'DASHBOARD_ACCESS_RESTRICTED') {
    statusCode = err.status || 400;
    message = err.message;
    errors = Array.isArray(err.errors) ? err.errors : [];
    const payload = {
      success: false,
      message,
      code: code || err.name || 'DOMAIN_ERROR',
      errors,
    };
    if (err.details) payload.details = err.details;
    if (requestId) payload.requestId = requestId;
    return res.status(statusCode).json(payload);
  }

  if (err.code === 'LIMIT_FILE_SIZE') {
    statusCode = 400;
    message = 'File too large. Maximum allowed size is 100MB per file.';
    errors = [{ field: 'file', message: message }];
    code = 'LIMIT_FILE_SIZE';
  } else if (err.name === 'MulterError') {
    statusCode = 400;
    message = `Upload error: ${err.message}`;
    errors = [{ field: 'file', message: err.message }];
    code = 'UPLOAD_ERROR';
  } else if (err.name === 'SequelizeConnectionRefusedError' || err.name === 'SequelizeConnectionError') {
    statusCode = 503;
    message = 'Database is unavailable. Please ensure PostgreSQL is running and try again.';
    code = 'DB_UNAVAILABLE';
  } else if (isSequelizeError(err)) {
    statusCode = err.status || 400;
    message = formatSequelizeErrorMessage(err);
    code = code || err.name || 'SEQUELIZE_ERROR';
    errors = err.errors?.length
      ? err.errors.map((item) => ({
          field: item.path || null,
          message: item.message || null,
          type: item.type || null,
          value: item.value ?? null,
        }))
      : [];
  } else if (err.status && err.message) {
    // Generic domain errors with status (no stack leakage in production)
    statusCode = err.status;
    message = err.message;
    errors = Array.isArray(err.errors) ? err.errors : [];
    code = code || 'REQUEST_ERROR';
  } else if (process.env.NODE_ENV === 'development') {
    message = err.message;
    errors = err.stack ? [err.stack] : [];
    code = code || 'INTERNAL_ERROR';
  } else {
    code = code || 'INTERNAL_ERROR';
  }

  const payload = {
    success: false,
    message,
    code,
    errors,
  };
  if (requestId) payload.requestId = requestId;

  if (process.env.NODE_ENV === 'development' && isSequelizeError(err)) {
    payload.sequelize = serializeSequelizeError(err);
  }

  return res.status(statusCode).json(payload);
};

module.exports = {
  notFoundHandler,
  errorHandler
};
