'use strict';

const { body, param, query } = require('express-validator');
const validateRequest = require('../utils/validateRequest');
const { USER_STATUSES } = require('../constants/hierarchy');

const optionalNull = () => ({ values: 'null' });

const mobileValidator = (field, { required = false } = {}) => {
  const chain = body(field);
  if (required) {
    chain.notEmpty().withMessage('Mobile number is required.');
  } else {
    chain.optional(optionalNull());
  }
  return chain.isString().custom((value) => {
    if (value === null || value === undefined || value === '') return true;
    const digits = String(value).replace(/\D/g, '');
    const normalized = digits.length === 12 && digits.startsWith('91')
      ? digits.slice(2)
      : digits.length >= 10
        ? digits.slice(-10)
        : digits;
    if (!/^[6-9]\d{9}$/.test(normalized)) {
      throw new Error('Enter a valid 10-digit mobile number.');
    }
    return true;
  });
};

const listCustomersRules = [
  query('page').optional().isInt({ min: 1 }),
  query('limit').optional().isInt({ min: 1, max: 100 }),
  query('status').optional().isIn(USER_STATUSES),
  query('search').optional().isString(),
  validateRequest,
];

const createCustomerRules = [
  body('name').notEmpty().withMessage('Full name is required.'),
  mobileValidator('mobile', { required: true }),
  mobileValidator('alternateMobile'),
  body('email').optional(optionalNull()).isEmail().withMessage('Must be a valid email.'),
  body('gender').optional(optionalNull()).isString(),
  body('dateOfBirth').optional(optionalNull()).isISO8601().withMessage('Invalid date of birth.'),
  body('occupation').optional(optionalNull()).isString(),
  body('address').optional(optionalNull()).isString(),
  body('city').optional(optionalNull()).isString(),
  body('state').optional(optionalNull()).isString(),
  body('pincode').optional(optionalNull()).isString(),
  body('aadhaarNumber').optional(optionalNull()).isString(),
  body('panNumber').optional(optionalNull()).isString(),
  body('customerType').optional(optionalNull()).isString(),
  body('notes').optional(optionalNull()).isString(),
  body('username').optional(optionalNull()).isString(),
  body('password').optional(optionalNull()).isLength({ min: 6 }).withMessage('Password must be at least 6 characters.'),
  validateRequest,
];

const updateCustomerRules = [
  param('id').isInt({ min: 1 }),
  body('name').optional().notEmpty(),
  mobileValidator('mobile'),
  mobileValidator('alternateMobile'),
  body('email').optional({ values: 'null' }).isEmail(),
  body('gender').optional(optionalNull()).isString(),
  body('dateOfBirth').optional(optionalNull()).isISO8601(),
  body('occupation').optional(optionalNull()).isString(),
  body('address').optional(optionalNull()).isString(),
  body('city').optional(optionalNull()).isString(),
  body('state').optional(optionalNull()).isString(),
  body('pincode').optional(optionalNull()).isString(),
  body('aadhaarNumber').optional(optionalNull()).isString(),
  body('panNumber').optional(optionalNull()).isString(),
  body('customerType').optional(optionalNull()).isString(),
  body('notes').optional(optionalNull()).isString(),
  validateRequest,
];

const customerIdRules = [
  param('id').isInt({ min: 1 }),
  validateRequest,
];

const setStatusRules = [
  param('id').isInt({ min: 1 }),
  body('status').isIn(USER_STATUSES),
  validateRequest,
];

const resetPasswordRules = [
  param('id').isInt({ min: 1 }),
  body('password').optional(optionalNull()).isLength({ min: 6 }),
  body('forceChange').optional().isBoolean(),
  validateRequest,
];

module.exports = {
  listCustomersRules,
  createCustomerRules,
  updateCustomerRules,
  customerIdRules,
  setStatusRules,
  resetPasswordRules,
};
