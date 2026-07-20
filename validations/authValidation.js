'use strict';
const { body } = require('express-validator');
const validateRequest = require('../utils/validateRequest');
const { validatePasswordPolicy } = require('../utils/passwordPolicy');

const loginRules = [
  body('password')
    .notEmpty().withMessage('Password is required.'),
  body().custom((value, { req }) => {
    const identifier = req.body.identifier || req.body.email || req.body.username || req.body.mobile;
    if (!identifier) {
      throw new Error('Username or mobile number is required.');
    }
    return true;
  }),
  validateRequest,
];

const passwordFieldRules = (field, label = 'Password') => [
  body(field)
    .notEmpty().withMessage(`${label} is required.`)
    .custom((value) => {
      const result = validatePasswordPolicy(value);
      if (!result.valid) {
        throw new Error(result.errors[0]);
      }
      return true;
    }),
];

const setPermanentPasswordRules = [
  body('currentPassword').notEmpty().withMessage('Current temporary password is required.'),
  ...passwordFieldRules('newPassword', 'New password'),
  body('confirmPassword').notEmpty().withMessage('Confirm password is required.'),
  validateRequest,
];

const changePasswordRules = [
  body('currentPassword').notEmpty().withMessage('Current password is required.'),
  ...passwordFieldRules('newPassword', 'New password'),
  body('confirmPassword').notEmpty().withMessage('Confirm password is required.'),
  validateRequest,
];

module.exports = {
  loginRules,
  setPermanentPasswordRules,
  changePasswordRules,
};
