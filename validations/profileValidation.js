'use strict';

const { body } = require('express-validator');

const updateProfileRules = [
  body('name').optional().trim().notEmpty().withMessage('Name is required.'),
  body('email').optional({ values: 'falsy' }).isEmail().withMessage('Enter a valid email address.'),
  body('mobile').optional({ values: 'falsy' }).matches(/^[6-9]\d{9}$/).withMessage('Mobile must be a valid 10-digit number.'),
  body('alternateMobile').optional({ values: 'falsy' }).matches(/^[6-9]\d{9}$/).withMessage('Alternate mobile must be a valid 10-digit number.'),
  body('pincode').optional({ values: 'falsy' }).matches(/^\d{6}$/).withMessage('Pincode must be 6 digits.'),
  body('gender').optional({ values: 'falsy' }).isString(),
  body('dateOfBirth').optional({ values: 'falsy' }).isISO8601().withMessage('Enter a valid date of birth.'),
  body('occupation').optional({ values: 'falsy' }).isString(),
  body('bio').optional({ values: 'falsy' }).isString().isLength({ max: 1000 }).withMessage('Bio must be 1000 characters or less.'),
  body('emergencyContact').optional({ values: 'falsy' }).isString(),
  body('houseNumber').optional({ values: 'falsy' }).isString(),
  body('street').optional({ values: 'falsy' }).isString(),
  body('locality').optional({ values: 'falsy' }).isString(),
  body('city').optional({ values: 'falsy' }).isString(),
  body('district').optional({ values: 'falsy' }).isString(),
  body('state').optional({ values: 'falsy' }).isString(),
  body('country').optional({ values: 'falsy' }).isString(),
  body('address').optional({ values: 'falsy' }).isString(),
  body('aadhaarNumber').optional({ values: 'falsy' }).isString(),
  body('panNumber').optional({ values: 'falsy' }).isString(),
  body('agencyName').optional({ values: 'falsy' }).isString(),
  body('gstNumber').optional({ values: 'falsy' }).isString(),
  body('reraNumber').optional({ values: 'falsy' }).isString(),
  body('bankAccountNumber').optional({ values: 'falsy' }).isString(),
  body('bankIfsc').optional({ values: 'falsy' }).isString(),
  body('bankName').optional({ values: 'falsy' }).isString(),
  body('bankAccountHolder').optional({ values: 'falsy' }).isString(),
];

module.exports = { updateProfileRules };
