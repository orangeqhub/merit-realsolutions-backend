'use strict';

const { body } = require('express-validator');
const validateRequest = require('../utils/validateRequest');

const optional = () => ({ nullable: true, checkFalsy: true });

const websiteCustomerRegisterRules = [
  body('name').notEmpty().withMessage('Name is required.'),
  body('mobile').notEmpty().withMessage('Mobile number is required.'),
  body('email').optional(optional()).isEmail().withMessage('email must be valid.'),
  body('city').optional(optional()).isString(),
  body('message').optional(optional()).isString(),
  body('propertyUuid').optional(optional()).isUUID().withMessage('propertyUuid must be valid.'),
  validateRequest,
];

module.exports = {
  websiteCustomerRegisterRules,
};
