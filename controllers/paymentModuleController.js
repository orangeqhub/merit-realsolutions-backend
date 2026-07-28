'use strict';

/**
 * Payment Module REST controller (admin).
 * Thin HTTP layer — validation + API service / engines only.
 */

const paymentApiService = require('../services/payment/paymentApiService');
const {
  validatePaymentId,
  validateReceiptId,
  validateBookingId,
  validatePaymentCreate,
  validatePaymentUpdate,
  validateSubmitVerification,
  validateVerify,
  validateApprove,
  validatePost,
  validateReject,
  validateVoid,
  validateReverse,
  validateReceiptVoid,
  validateScheduleCreate,
  validateAllocate,
  validateReallocate,
  validatePaymentListQuery,
  validateReceiptListQuery,
} = require('../services/payment/paymentApiValidation');
const { PaymentError } = require('../services/payment/paymentErrors');
const { ReceiptError } = require('../services/payment/receiptErrors');

function actorId(req) {
  return req.user?.id || null;
}

function sendError(res, error, req = null) {
  const isDomain = error instanceof PaymentError
    || error instanceof ReceiptError
    || error.code === 'VALIDATION_ERROR'
    || error.name === 'PaymentApiValidationError'
    || (error.status && error.code);

  if (isDomain) {
    const status = error.status || 400;
    const payload = {
      success: false,
      message: error.message,
      code: error.code || 'PAYMENT_API_ERROR',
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
 * Structured API log. Never logs tokens, secrets, or full payment references / gateway payloads.
 */
function logRequest(req, meta = {}) {
  const startedAt = req._paymentApiStartedAt || Date.now();
  const duration = Date.now() - startedAt;
  // eslint-disable-next-line no-console
  console.log(JSON.stringify({
    scope: 'paymentModuleApi',
    requestId: req.requestId || req.headers['x-request-id'] || null,
    method: req.method,
    path: req.path,
    action: meta.action || null,
    actor: actorId(req),
    paymentId: meta.paymentId || null,
    bookingId: meta.bookingId || null,
    receiptId: meta.receiptId || null,
    status: meta.status || null,
    result: meta.result || (meta.status && meta.status < 400 ? 'success' : 'error'),
    durationMs: duration,
  }));
}

function withTiming(handler, action) {
  return async (req, res, next) => {
    req._paymentApiStartedAt = Date.now();
    req._paymentApiAction = action;
    try {
      await handler(req, res, next);
    } catch (error) {
      try {
        logRequest(req, {
          action,
          status: error.status || 500,
          result: 'error',
          paymentId: req.params?.id || null,
          bookingId: req.params?.bookingId || null,
          receiptId: req.params?.id || null,
        });
        return sendError(res, error, req);
      } catch (err) {
        return next(err);
      }
    }
  };
}

class PaymentModuleController {
  createPayment = withTiming(async (req, res) => {
    const payload = validatePaymentCreate(req.body || {});
    const data = await paymentApiService.createPayment(payload, actorId(req));
    logRequest(req, {
      action: 'createPayment',
      paymentId: data.id,
      bookingId: data.bookingId,
      status: 201,
      result: 'success',
    });
    return res.status(201).json({
      success: true,
      message: 'Payment created.',
      data,
    });
  }, 'createPayment');

  listPayments = withTiming(async (req, res) => {
    const filters = validatePaymentListQuery(req.query || {});
    const data = await paymentApiService.listPayments(filters);
    logRequest(req, {
      action: 'listPayments',
      bookingId: filters.bookingId || null,
      status: 200,
      result: 'success',
    });
    return res.json({
      success: true,
      message: 'Payments listed.',
      data: data.items,
      pagination: data.pagination,
    });
  }, 'listPayments');

  getPayment = withTiming(async (req, res) => {
    const { id } = validatePaymentId(req.params);
    const data = await paymentApiService.getPayment(id);
    logRequest(req, {
      action: 'getPayment',
      paymentId: id,
      bookingId: data.bookingId,
      status: 200,
      result: 'success',
    });
    return res.json({
      success: true,
      message: 'Payment retrieved.',
      data,
    });
  }, 'getPayment');

  updatePayment = withTiming(async (req, res) => {
    const { id } = validatePaymentId(req.params);
    const payload = validatePaymentUpdate(req.body || {});
    const data = await paymentApiService.updatePayment(id, payload, actorId(req));
    logRequest(req, {
      action: 'updatePayment',
      paymentId: id,
      status: 200,
      result: 'success',
    });
    return res.json({
      success: true,
      message: 'Payment updated.',
      data,
    });
  }, 'updatePayment');

  submitVerification = withTiming(async (req, res) => {
    const { id } = validatePaymentId(req.params);
    const payload = validateSubmitVerification(req.body || {});
    const data = await paymentApiService.submitVerification(id, payload, actorId(req));
    logRequest(req, {
      action: 'submitVerification',
      paymentId: id,
      status: 200,
      result: 'success',
    });
    return res.json({
      success: true,
      message: 'Payment submitted for verification.',
      data,
    });
  }, 'submitVerification');

  verifyPayment = withTiming(async (req, res) => {
    const { id } = validatePaymentId(req.params);
    const payload = validateVerify(req.body || {});
    const data = await paymentApiService.verifyPayment(id, payload, actorId(req));
    logRequest(req, {
      action: 'verifyPayment',
      paymentId: id,
      status: 200,
      result: 'success',
    });
    return res.json({
      success: true,
      message: 'Payment verified.',
      data,
    });
  }, 'verifyPayment');

  approvePayment = withTiming(async (req, res) => {
    const { id } = validatePaymentId(req.params);
    const payload = validateApprove(req.body || {});
    const data = await paymentApiService.approvePayment(id, payload, actorId(req));
    logRequest(req, {
      action: 'approvePayment',
      paymentId: id,
      status: 200,
      result: 'success',
    });
    return res.json({
      success: true,
      message: 'Payment approved.',
      data,
    });
  }, 'approvePayment');

  postPayment = withTiming(async (req, res) => {
    const { id } = validatePaymentId(req.params);
    const payload = validatePost(req.body || {});
    const data = await paymentApiService.postPayment(id, payload, actorId(req));
    logRequest(req, {
      action: 'postPayment',
      paymentId: id,
      status: 200,
      result: 'success',
    });
    return res.json({
      success: true,
      message: 'Payment posted.',
      data,
    });
  }, 'postPayment');

  rejectPayment = withTiming(async (req, res) => {
    const { id } = validatePaymentId(req.params);
    const payload = validateReject(req.body || {});
    const data = await paymentApiService.rejectPayment(id, payload, actorId(req));
    logRequest(req, {
      action: 'rejectPayment',
      paymentId: id,
      status: 200,
      result: 'success',
    });
    return res.json({
      success: true,
      message: 'Payment rejected.',
      data,
    });
  }, 'rejectPayment');

  voidPayment = withTiming(async (req, res) => {
    const { id } = validatePaymentId(req.params);
    const payload = validateVoid(req.body || {});
    const data = await paymentApiService.voidPayment(id, payload, actorId(req));
    logRequest(req, {
      action: 'voidPayment',
      paymentId: id,
      status: 200,
      result: 'success',
    });
    return res.json({
      success: true,
      message: 'Payment voided.',
      data,
    });
  }, 'voidPayment');

  reversePayment = withTiming(async (req, res) => {
    const { id } = validatePaymentId(req.params);
    const payload = validateReverse(req.body || {});
    const data = await paymentApiService.reversePayment(id, payload, actorId(req));
    logRequest(req, {
      action: 'reversePayment',
      paymentId: id,
      status: 200,
      result: 'success',
    });
    return res.json({
      success: true,
      message: 'Payment reversed.',
      data,
    });
  }, 'reversePayment');

  getPaymentReceipt = withTiming(async (req, res) => {
    const { id } = validatePaymentId(req.params);
    const data = await paymentApiService.getPaymentReceipt(id);
    logRequest(req, {
      action: 'getPaymentReceipt',
      paymentId: id,
      receiptId: data?.id,
      status: 200,
      result: 'success',
    });
    return res.json({
      success: true,
      message: 'Receipt retrieved.',
      data,
    });
  }, 'getPaymentReceipt');

  listReceipts = withTiming(async (req, res) => {
    const filters = validateReceiptListQuery(req.query || {});
    const data = await paymentApiService.listReceipts(filters);
    logRequest(req, {
      action: 'listReceipts',
      bookingId: filters.bookingId || null,
      status: 200,
      result: 'success',
    });
    return res.json({
      success: true,
      message: 'Receipts listed.',
      data: data.items,
      pagination: data.pagination,
    });
  }, 'listReceipts');

  voidReceipt = withTiming(async (req, res) => {
    const { id } = validateReceiptId(req.params);
    const payload = validateReceiptVoid(req.body || {});
    const data = await paymentApiService.voidReceipt(id, payload, actorId(req));
    logRequest(req, {
      action: 'voidReceipt',
      receiptId: id,
      paymentId: data?.paymentId,
      status: 200,
      result: 'success',
    });
    return res.json({
      success: true,
      message: 'Receipt voided.',
      data,
    });
  }, 'voidReceipt');

  createInstallmentSchedule = withTiming(async (req, res) => {
    const { bookingId } = validateBookingId(req.params);
    const payload = validateScheduleCreate(req.body || {});
    const data = await paymentApiService.createInstallmentSchedule(
      bookingId,
      payload,
      actorId(req)
    );
    logRequest(req, {
      action: 'createInstallmentSchedule',
      bookingId,
      status: 201,
      result: 'success',
    });
    return res.status(201).json({
      success: true,
      message: 'Installment schedule created.',
      data,
    });
  }, 'createInstallmentSchedule');

  getInstallmentSchedule = withTiming(async (req, res) => {
    const { bookingId } = validateBookingId(req.params);
    const data = await paymentApiService.getInstallmentSchedule(bookingId);
    logRequest(req, {
      action: 'getInstallmentSchedule',
      bookingId,
      status: 200,
      result: 'success',
    });
    return res.json({
      success: true,
      message: 'Installment schedule retrieved.',
      data,
    });
  }, 'getInstallmentSchedule');

  allocatePayment = withTiming(async (req, res) => {
    const { id } = validatePaymentId(req.params);
    const payload = validateAllocate(req.body || {});
    const data = await paymentApiService.allocatePayment(id, payload, actorId(req));
    logRequest(req, {
      action: 'allocatePayment',
      paymentId: id,
      status: 200,
      result: 'success',
    });
    return res.json({
      success: true,
      message: 'Payment allocated.',
      data,
    });
  }, 'allocatePayment');

  reallocatePayment = withTiming(async (req, res) => {
    const { id } = validatePaymentId(req.params);
    const payload = validateReallocate(req.body || {});
    const data = await paymentApiService.reallocatePayment(id, payload, actorId(req));
    logRequest(req, {
      action: 'reallocatePayment',
      paymentId: id,
      status: 200,
      result: 'success',
    });
    return res.json({
      success: true,
      message: 'Payment reallocated.',
      data,
    });
  }, 'reallocatePayment');

  listAllocations = withTiming(async (req, res) => {
    const { id } = validatePaymentId(req.params);
    const data = await paymentApiService.listAllocations(id);
    logRequest(req, {
      action: 'listAllocations',
      paymentId: id,
      status: 200,
      result: 'success',
    });
    return res.json({
      success: true,
      message: 'Allocations retrieved.',
      data,
    });
  }, 'listAllocations');

  getTimeline = withTiming(async (req, res) => {
    const { id } = validatePaymentId(req.params);
    const data = await paymentApiService.listTimeline(id);
    logRequest(req, {
      action: 'getTimeline',
      paymentId: id,
      status: 200,
      result: 'success',
    });
    return res.json({
      success: true,
      message: 'Timeline retrieved.',
      data,
    });
  }, 'getTimeline');

  getStatusHistory = withTiming(async (req, res) => {
    const { id } = validatePaymentId(req.params);
    const data = await paymentApiService.listStatusHistory(id);
    logRequest(req, {
      action: 'getStatusHistory',
      paymentId: id,
      status: 200,
      result: 'success',
    });
    return res.json({
      success: true,
      message: 'Status history retrieved.',
      data,
    });
  }, 'getStatusHistory');
}

module.exports = new PaymentModuleController();
