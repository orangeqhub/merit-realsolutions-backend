'use strict';

const { body } = require('express-validator');
const validateRequest = require('../utils/validateRequest');

const optional = () => ({ nullable: true, checkFalsy: true });

const websiteSiteVisitRules = [
  body('name').trim().notEmpty().withMessage('Name is required.'),
  body('mobile')
    .trim()
    .notEmpty()
    .withMessage('Mobile is required.')
    .custom((value) => {
      const digits = String(value).replace(/\D/g, '');
      if (!/^[6-9]\d{9}$/.test(digits)) {
        throw new Error('Enter a valid 10-digit mobile number.');
      }
      return true;
    }),
  body('propertyInterest').trim().notEmpty().withMessage('Property interest is required.'),
  body('propertyTypeId').optional(optional()).isInt({ min: 1 }).withMessage('propertyTypeId must be valid.'),
  body('preferredDate')
    .notEmpty()
    .withMessage('Preferred date is required.')
    .isISO8601({ strict: true, strictSeparator: true })
    .withMessage('Preferred date must be valid.')
    .custom((value) => {
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      const selected = new Date(`${value}T00:00:00`);
      if (selected < today) {
        throw new Error('Preferred date cannot be in the past.');
      }
      return true;
    }),
  body('preferredTime').optional(optional()).matches(/^\d{2}:\d{2}$/).withMessage('preferredTime must be HH:mm.'),
  body('message').optional(optional()).isString().isLength({ max: 2000 }).withMessage('Message is too long.'),
  validateRequest,
];

module.exports = {
  websiteSiteVisitRules,
};
