'use strict';
const { body, param, query } = require('express-validator');
const validateRequest = require('../utils/validateRequest');
const { BOOKING_STATUSES } = require('../constants/booking');

const optional = () => ({ nullable: true, checkFalsy: true });

const mobileRegex = /^[6-9]\d{9}$/;

const createWebsiteBookingRules = [
  body('propertyId').optional(optional()),
  body('propertyUuid').optional(optional()).isUUID().withMessage('propertyUuid must be valid.'),
  body('customerName').notEmpty().withMessage('Customer name is required.'),
  body('mobile')
    .notEmpty().withMessage('Mobile number is required.')
    .matches(mobileRegex).withMessage('Mobile number must be a valid 10-digit Indian number.'),
  body('email').notEmpty().withMessage('Email is required.').isEmail().withMessage('Email must be valid.'),
  body('visitDate').optional(optional()).isISO8601().withMessage('visitDate must be a valid date.'),
  body('preferredVisitDate').optional(optional()).isISO8601().withMessage('preferredVisitDate must be a valid date.'),
  body('comments').optional(optional()).isString(),
  body().custom((_, { req }) => {
    if (!req.body.propertyId && !req.body.propertyUuid) {
      throw new Error('propertyId or propertyUuid is required.');
    }
    return true;
  }),
  validateRequest
];

const bookingKeyRules = [
  param('bookingId').notEmpty().withMessage('bookingId is required.'),
  validateRequest
];

const initiatePaymentRules = [
  body('bookingId').optional(optional()),
  body('bookingNumber').optional(optional()),
  body('paymentMethod').optional(optional()).isString(),
  body('simulate').optional(optional()).isIn(['SUCCESS', 'FAILURE', 'FAILED']),
  body().custom((_, { req }) => {
    if (!req.body.bookingId && !req.body.bookingNumber) {
      throw new Error('bookingId or bookingNumber is required.');
    }
    return true;
  }),
  validateRequest
];

const confirmPaymentRules = [
  body('bookingId').optional(optional()),
  body('bookingNumber').optional(optional()),
  body('paymentId').optional(optional()).isInt({ min: 1 }),
  body('paymentReference').optional(optional()).isString(),
  body('transactionId').optional(optional()).isString(),
  body('status').optional(optional()).isIn(['SUCCESS', 'FAILED', 'FAILURE']),
  body('paymentMethod').optional(optional()).isString(),
  body().custom((_, { req }) => {
    if (!req.body.bookingId && !req.body.bookingNumber) {
      throw new Error('bookingId or bookingNumber is required.');
    }
    return true;
  }),
  validateRequest
];

const updateBookingStatusRules = [
  param('id').isInt({ min: 1 }).withMessage('id must be a valid integer.'),
  body('status')
    .notEmpty().withMessage('status is required.')
    .isIn(BOOKING_STATUSES).withMessage(`status must be one of: ${BOOKING_STATUSES.join(', ')}`),
  validateRequest
];

const listBookingRules = [
  query('page').optional().isInt({ min: 1 }),
  query('pageSize').optional().isInt({ min: 1, max: 100 }),
  query('status').optional().isIn(BOOKING_STATUSES),
  validateRequest
];

const updateSettingsRules = [
  body('bookingValidityDays').optional(optional()).isInt({ min: 1, max: 365 }),
  body('gstPercent').optional(optional()).isFloat({ min: 0, max: 100 }),
  body('bookingAmountPercent').optional(optional()).isFloat({ min: 1, max: 100 }),
  validateRequest
];

const notificationIdRules = [
  param('id').isInt({ min: 1 }).withMessage('id must be a valid integer.'),
  validateRequest
];

module.exports = {
  createWebsiteBookingRules,
  bookingKeyRules,
  initiatePaymentRules,
  confirmPaymentRules,
  updateBookingStatusRules,
  listBookingRules,
  updateSettingsRules,
  notificationIdRules
};
