'use strict';

/**
 * Customer Module REST controller (admin).
 * Thin HTTP layer — validation + API service only (M6/M7).
 *
 * Structured logs never include Aadhaar, PAN, passport, KYC numbers, or tokens.
 */

const customerApiService = require('../services/customer/customerApiService');
const {
  validateCustomerId,
  validateNoteId,
  validateTagId,
  validateRelationshipId,
  validateCustomerCreate,
  validateCustomerUpdate,
  validateStatusPatch,
  validateReasonBody,
  validateMergeBody,
  validateNoteCreate,
  validateNoteUpdate,
  validateTagCreate,
  validatePreferencesUpdate,
  validateCommunicationPreferencesUpdate,
  validateRelationshipCreate,
  validateRelationshipUpdate,
  validateCustomerListQuery,
} = require('../services/customer/customerApiValidation');
const { CustomerLifecycleError } = require('../services/customer/customerLifecycleErrors');
const { CustomerCrmError } = require('../services/customer/customerCrmErrors');

function actorId(req) {
  return req.user?.id || null;
}

function requestContext(req) {
  return {
    requestId: req.requestId || req.headers['x-request-id'] || null,
  };
}

function sendError(res, error, req = null) {
  const isDomain = error instanceof CustomerLifecycleError
    || error instanceof CustomerCrmError
    || error.name === 'CustomerApiValidationError'
    || error.name === 'InvalidLifecycleTransition'
    || error.name === 'CustomerAlreadyActive'
    || error.name === 'CustomerAlreadyMerged'
    || error.name === 'CustomerBlacklisted'
    || error.name === 'CustomerArchived'
    || error.name === 'CustomerValidationError'
    || error.name === 'DuplicateRelationshipError'
    || error.name === 'InvalidRelationshipError'
    || error.name === 'DuplicateTagError'
    || error.name === 'CustomerNoteError'
    || error.name === 'CustomerPreferenceError'
    || error.code === 'VALIDATION_ERROR'
    || (error.status && error.code);

  if (isDomain) {
    const status = error.status || 400;
    const payload = {
      success: false,
      message: error.message,
      code: error.code || 'CUSTOMER_API_ERROR',
      errors: Array.isArray(error.errors) ? error.errors : [],
    };
    if (error.details) payload.details = error.details;
    const requestId = req?.requestId || req?.headers?.['x-request-id'] || null;
    if (requestId) payload.requestId = requestId;
    return res.status(status).json(payload);
  }
  throw error;
}

/**
 * Structured API log. Never logs tokens, KYC document numbers, or sensitive PII.
 */
function logRequest(req, meta = {}) {
  const startedAt = req._customerApiStartedAt || Date.now();
  const duration = Date.now() - startedAt;
  // eslint-disable-next-line no-console
  console.log(JSON.stringify({
    scope: 'customerModuleApi',
    requestId: req.requestId || req.headers['x-request-id'] || null,
    method: req.method,
    path: req.path,
    action: meta.action || null,
    actor: actorId(req),
    customerId: meta.customerId || null,
    customerRef: meta.customerRef || null,
    lifecycleStatus: meta.lifecycleStatus || null,
    status: meta.status || null,
    result: meta.result || (meta.status && meta.status < 400 ? 'success' : 'error'),
    durationMs: duration,
  }));
}

function withTiming(handler, action) {
  return async (req, res, next) => {
    req._customerApiStartedAt = Date.now();
    req._customerApiAction = action;
    let logged = false;
    const originalJson = res.json.bind(res);
    res.json = (body) => {
      if (!logged) {
        logged = true;
        const data = body && body.data;
        const primary = data && (data.primaryCustomer || data);
        logRequest(req, {
          action,
          status: res.statusCode >= 100 ? res.statusCode : 200,
          result: body && body.success === false ? 'error' : 'success',
          customerId: (primary && primary.id) || req.params?.id || null,
          customerRef: (primary && primary.customerRef) || null,
          lifecycleStatus: (primary && primary.lifecycleStatus) || null,
        });
      }
      return originalJson(body);
    };
    try {
      await handler(req, res, next);
    } catch (error) {
      try {
        return sendError(res, error, req);
      } catch (err) {
        return next(err);
      }
    }
  };
}

class CustomerModuleController {
  createCustomer = withTiming(async (req, res) => {
    const payload = validateCustomerCreate(req.body || {});
    const data = await customerApiService.createCustomer(payload, actorId(req), requestContext(req));
    return res.status(201).json({ success: true, message: 'Customer created.', data });
  }, 'createCustomer');

  listCustomers = withTiming(async (req, res) => {
    const filters = validateCustomerListQuery(req.query || {});
    const data = await customerApiService.listCustomers(filters);
    return res.json({
      success: true,
      message: 'Customers listed.',
      data: data.items,
      pagination: data.pagination,
    });
  }, 'listCustomers');

  getCustomer = withTiming(async (req, res) => {
    const { id } = validateCustomerId(req.params);
    const data = await customerApiService.getCustomer(id);
    return res.json({ success: true, message: 'Customer retrieved.', data });
  }, 'getCustomer');

  updateCustomer = withTiming(async (req, res) => {
    const { id } = validateCustomerId(req.params);
    const payload = validateCustomerUpdate(req.body || {});
    const data = await customerApiService.updateCustomer(id, payload, actorId(req), requestContext(req));
    return res.json({ success: true, message: 'Customer updated.', data });
  }, 'updateCustomer');

  patchStatus = withTiming(async (req, res) => {
    const { id } = validateCustomerId(req.params);
    const payload = validateStatusPatch(req.body || {});
    const data = await customerApiService.patchCustomerStatus(id, payload, actorId(req), requestContext(req));
    return res.json({ success: true, message: 'Customer status updated.', data });
  }, 'patchStatus');

  deleteCustomer = withTiming(async (req, res) => {
    const { id } = validateCustomerId(req.params);
    const data = await customerApiService.deleteCustomer(id, actorId(req), requestContext(req));
    return res.json({ success: true, message: 'Customer deleted.', data });
  }, 'deleteCustomer');

  markProfilePending = withTiming(async (req, res) => {
    const { id } = validateCustomerId(req.params);
    const payload = validateReasonBody(req.body || {});
    const data = await customerApiService.markProfilePending(id, payload, actorId(req), requestContext(req));
    return res.json({ success: true, message: 'Customer marked profile pending.', data });
  }, 'markProfilePending');

  markKycPending = withTiming(async (req, res) => {
    const { id } = validateCustomerId(req.params);
    const payload = validateReasonBody(req.body || {});
    const data = await customerApiService.markKycPending(id, payload, actorId(req), requestContext(req));
    return res.json({ success: true, message: 'Customer marked KYC pending.', data });
  }, 'markKycPending');

  submitKyc = withTiming(async (req, res) => {
    const { id } = validateCustomerId(req.params);
    const payload = validateReasonBody(req.body || {});
    const data = await customerApiService.submitKyc(id, payload, actorId(req), requestContext(req));
    return res.json({ success: true, message: 'Customer KYC submitted.', data });
  }, 'submitKyc');

  startReview = withTiming(async (req, res) => {
    const { id } = validateCustomerId(req.params);
    const payload = validateReasonBody(req.body || {});
    const data = await customerApiService.startReview(id, payload, actorId(req), requestContext(req));
    return res.json({ success: true, message: 'Customer review started.', data });
  }, 'startReview');

  verify = withTiming(async (req, res) => {
    const { id } = validateCustomerId(req.params);
    const payload = validateReasonBody(req.body || {});
    const data = await customerApiService.verify(id, payload, actorId(req), requestContext(req));
    return res.json({ success: true, message: 'Customer verified.', data });
  }, 'verify');

  activate = withTiming(async (req, res) => {
    const { id } = validateCustomerId(req.params);
    const payload = validateReasonBody(req.body || {});
    const data = await customerApiService.activate(id, payload, actorId(req), requestContext(req));
    return res.json({ success: true, message: 'Customer activated.', data });
  }, 'activate');

  reject = withTiming(async (req, res) => {
    const { id } = validateCustomerId(req.params);
    const payload = validateReasonBody(req.body || {}, { requireReason: true, action: 'rejection' });
    const data = await customerApiService.reject(id, payload, actorId(req), requestContext(req));
    return res.json({ success: true, message: 'Customer rejected.', data });
  }, 'reject');

  suspend = withTiming(async (req, res) => {
    const { id } = validateCustomerId(req.params);
    const payload = validateReasonBody(req.body || {}, { requireReason: true, action: 'suspension' });
    const data = await customerApiService.suspend(id, payload, actorId(req), requestContext(req));
    return res.json({ success: true, message: 'Customer suspended.', data });
  }, 'suspend');

  unsuspend = withTiming(async (req, res) => {
    const { id } = validateCustomerId(req.params);
    const payload = validateReasonBody(req.body || {});
    const data = await customerApiService.unsuspend(id, payload, actorId(req), requestContext(req));
    return res.json({ success: true, message: 'Customer unsuspended.', data });
  }, 'unsuspend');

  blacklist = withTiming(async (req, res) => {
    const { id } = validateCustomerId(req.params);
    const payload = validateReasonBody(req.body || {}, { requireReason: true, action: 'blacklisting' });
    const data = await customerApiService.blacklist(id, payload, actorId(req), requestContext(req));
    return res.json({ success: true, message: 'Customer blacklisted.', data });
  }, 'blacklist');

  archive = withTiming(async (req, res) => {
    const { id } = validateCustomerId(req.params);
    const payload = validateReasonBody(req.body || {}, { requireReason: true, action: 'archive' });
    const data = await customerApiService.archive(id, payload, actorId(req), requestContext(req));
    return res.json({ success: true, message: 'Customer archived.', data });
  }, 'archive');

  merge = withTiming(async (req, res) => {
    const { id } = validateCustomerId(req.params);
    const payload = validateMergeBody(req.body || {});
    const data = await customerApiService.merge(id, payload, actorId(req), requestContext(req));
    return res.json({ success: true, message: 'Customers merged.', data });
  }, 'merge');

  addNote = withTiming(async (req, res) => {
    const { id } = validateCustomerId(req.params);
    const payload = validateNoteCreate(req.body || {});
    const data = await customerApiService.addNote(id, payload, actorId(req));
    return res.status(201).json({ success: true, message: 'Note added.', data });
  }, 'addNote');

  updateNote = withTiming(async (req, res) => {
    const { id } = validateCustomerId(req.params);
    const { noteId } = validateNoteId(req.params);
    const payload = validateNoteUpdate(req.body || {});
    const data = await customerApiService.updateNote(id, noteId, payload, actorId(req));
    return res.json({ success: true, message: 'Note updated.', data });
  }, 'updateNote');

  deleteNote = withTiming(async (req, res) => {
    const { id } = validateCustomerId(req.params);
    const { noteId } = validateNoteId(req.params);
    const data = await customerApiService.archiveNote(id, noteId, actorId(req));
    return res.json({ success: true, message: 'Note archived.', data });
  }, 'deleteNote');

  addTag = withTiming(async (req, res) => {
    const { id } = validateCustomerId(req.params);
    const payload = validateTagCreate(req.body || {});
    const data = await customerApiService.addTag(id, payload, actorId(req));
    return res.status(201).json({ success: true, message: 'Tag added.', data });
  }, 'addTag');

  deleteTag = withTiming(async (req, res) => {
    const { id } = validateCustomerId(req.params);
    const { tagId } = validateTagId(req.params);
    const data = await customerApiService.removeTag(id, tagId, actorId(req));
    return res.json({ success: true, message: 'Tag removed.', data });
  }, 'deleteTag');

  updatePreferences = withTiming(async (req, res) => {
    const { id } = validateCustomerId(req.params);
    const payload = validatePreferencesUpdate(req.body || {});
    const data = await customerApiService.updatePreferences(id, payload, actorId(req));
    return res.json({ success: true, message: 'Preferences updated.', data });
  }, 'updatePreferences');

  updateCommunicationPreferences = withTiming(async (req, res) => {
    const { id } = validateCustomerId(req.params);
    const payload = validateCommunicationPreferencesUpdate(req.body || {});
    const data = await customerApiService.updateCommunicationPreferences(id, payload, actorId(req));
    return res.json({ success: true, message: 'Communication preferences updated.', data });
  }, 'updateCommunicationPreferences');

  addRelationship = withTiming(async (req, res) => {
    const { id } = validateCustomerId(req.params);
    const payload = validateRelationshipCreate(req.body || {});
    const data = await customerApiService.addRelationship(id, payload, actorId(req));
    return res.status(201).json({ success: true, message: 'Relationship added.', data });
  }, 'addRelationship');

  updateRelationship = withTiming(async (req, res) => {
    const { id } = validateCustomerId(req.params);
    const { relationshipId } = validateRelationshipId(req.params);
    const payload = validateRelationshipUpdate(req.body || {});
    const data = await customerApiService.updateRelationship(id, relationshipId, payload, actorId(req));
    return res.json({ success: true, message: 'Relationship updated.', data });
  }, 'updateRelationship');

  deleteRelationship = withTiming(async (req, res) => {
    const { id } = validateCustomerId(req.params);
    const { relationshipId } = validateRelationshipId(req.params);
    const data = await customerApiService.removeRelationship(id, relationshipId, actorId(req));
    return res.json({ success: true, message: 'Relationship removed.', data });
  }, 'deleteRelationship');

  getTimeline = withTiming(async (req, res) => {
    const { id } = validateCustomerId(req.params);
    const data = await customerApiService.listTimeline(id, {
      page: req.query.page,
      limit: req.query.limit,
    });
    return res.json({
      success: true,
      message: 'Customer timeline listed.',
      data: data.items,
      pagination: data.pagination,
    });
  }, 'getTimeline');

  getStatusHistory = withTiming(async (req, res) => {
    const { id } = validateCustomerId(req.params);
    const data = await customerApiService.listStatusHistory(id, {
      page: req.query.page,
      limit: req.query.limit,
    });
    return res.json({
      success: true,
      message: 'Customer status history listed.',
      data: data.items,
      pagination: data.pagination,
    });
  }, 'getStatusHistory');
}

module.exports = new CustomerModuleController();
