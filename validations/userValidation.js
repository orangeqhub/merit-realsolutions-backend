'use strict';
const { body, param, query } = require('express-validator');
const validateRequest = require('../utils/validateRequest');
const { ROLE_LIST, USER_STATUSES } = require('../constants/hierarchy');

const loginRules = [
  body('identifier')
    .notEmpty().withMessage('Username or mobile number is required.'),
  body('password')
    .notEmpty().withMessage('Password is required.'),
  validateRequest,
];

const optionalNull = () => ({ values: 'null' });

const createUserRules = [
  body('name').notEmpty().withMessage('Name is required.'),
  body('role').isIn(ROLE_LIST).withMessage('Invalid role.'),
  body('mobile')
    .optional(optionalNull())
    .isString()
    .custom((value) => {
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
    }),
  body('email').optional(optionalNull()).isEmail().withMessage('Must be a valid email.'),
  body('username').optional(optionalNull()).isString(),
  body('password').optional(optionalNull()).isLength({ min: 6 }).withMessage('Password must be at least 6 characters.'),
  body('managerId').optional(optionalNull()).isInt({ min: 1 }).withMessage('Manager id must be valid.'),
  body('areaId').optional(optionalNull()).isInt({ min: 1 }).withMessage('Area id must be valid.'),
  body('address').optional(optionalNull()).isString(),
  body('city').optional(optionalNull()).isString(),
  body('state').optional(optionalNull()).isString(),
  validateRequest,
];

const updateUserRules = [
  param('id').isInt({ min: 1 }),
  body('name').optional().notEmpty(),
  body('mobile')
    .optional(optionalNull())
    .isString()
    .custom((value) => {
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
    }),
  body('email').optional({ values: 'null' }).isEmail(),
  body('status').optional().isIn(USER_STATUSES),
  validateRequest,
];

const listUsersRules = [
  query('page').optional().isInt({ min: 1 }),
  query('limit').optional().isInt({ min: 1, max: 100 }),
  query('role').optional().isIn(ROLE_LIST),
  query('status').optional().isIn(USER_STATUSES),
  validateRequest,
];

const { validatePasswordPolicy } = require('../utils/passwordPolicy');

const changePasswordRules = [
  body('currentPassword').notEmpty().withMessage('Current password is required.'),
  body('newPassword')
    .notEmpty()
    .custom((value) => {
      const result = validatePasswordPolicy(value);
      if (!result.valid) throw new Error(result.errors[0]);
      return true;
    }),
  body('confirmPassword').notEmpty().withMessage('Confirm password is required.'),
  validateRequest,
];

module.exports = {
  loginRules,
  createUserRules,
  updateUserRules,
  listUsersRules,
  changePasswordRules,
};
