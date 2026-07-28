'use strict';

/**
 * Request correlation middleware.
 * Ensures every request has an id for observability (Booking / Payment Module M7+).
 *
 * - Preserves client `X-Request-Id` when provided
 * - Otherwise generates a UUID
 * - Sets `req.requestId` and response header `X-Request-Id`
 */

const { randomUUID } = require('crypto');

function requestIdMiddleware(req, res, next) {
  const incoming = req.headers['x-request-id'];
  const requestId = (incoming && String(incoming).trim())
    || randomUUID();
  req.requestId = requestId;
  res.setHeader('X-Request-Id', requestId);
  next();
}

module.exports = requestIdMiddleware;
