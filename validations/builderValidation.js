'use strict';
const { body, param, query } = require('express-validator');
const validateRequest = require('../utils/validateRequest');
const { BUILDER_STATUSES } = require('../constants/builder');

const SALES_PARTNERSHIP_TYPES = ['FULL_TIME', 'PART_TIME'];

const optional = () => ({ nullable: true, checkFalsy: true });

const builderFields = [
  body('builderName').notEmpty().withMessage('Builder name is required.'),
  body('salesPartnershipType')
    .notEmpty().withMessage('Sales Partnership Type is required.')
    .isIn(SALES_PARTNERSHIP_TYPES)
    .withMessage(`salesPartnershipType must be one of: ${SALES_PARTNERSHIP_TYPES.join(', ')}`),
  body('description').optional(optional()).isString(),
  body('about').optional(optional()).isString(),
  body('establishedYear').optional(optional()).isInt({ min: 1900, max: 2100 }),
  body('contactPerson').optional(optional()).isString(),
  body('mobile').optional(optional()).isString(),
  body('email').optional(optional()).isEmail(),
  body('website').optional(optional()).isString(),
  body('officeAddress').optional(optional()).isString(),
  body('operatingCities').optional(optional()),
  body('completedProjects').optional(optional()).isInt({ min: 0 }),
  body('ongoingProjects').optional(optional()).isInt({ min: 0 }),
  body('upcomingProjects').optional(optional()).isInt({ min: 0 }),
  body('reraNumber').optional(optional()).isString(),
  body('facebook').optional(optional()).isString(),
  body('instagram').optional(optional()).isString(),
  body('linkedin').optional(optional()).isString(),
  body('youtube').optional(optional()).isString(),
  body('metaTitle').optional(optional()).isString(),
  body('metaDescription').optional(optional()).isString(),
  body('status').optional(optional()).isIn(BUILDER_STATUSES),
];

const createBuilderRules = [...builderFields, validateRequest];

const updateBuilderRules = [
  param('id').isInt({ min: 1 }).withMessage('Builder id must be a valid integer.'),
  body('builderName').optional(optional()).notEmpty().withMessage('Builder name cannot be empty.'),
  ...builderFields.slice(1),
  validateRequest,
];

const builderIdRules = [
  param('id').isInt({ min: 1 }).withMessage('Builder id must be a valid integer.'),
  validateRequest,
];

const statusRules = [
  ...builderIdRules.slice(0, -1),
  body('status').isIn(BUILDER_STATUSES).withMessage(`status must be one of: ${BUILDER_STATUSES.join(', ')}`),
  validateRequest,
];

const listBuilderRules = [
  query('page').optional(optional()).isInt({ min: 1 }),
  query('pageSize').optional(optional()).isInt({ min: 1, max: 100 }),
  query('status').optional(optional()).isIn(BUILDER_STATUSES),
  query('salesPartnershipType').optional(optional()).isIn(SALES_PARTNERSHIP_TYPES),
  query('search').optional(optional()).isString(),
  query('city').optional(optional()).isString(),
  query('projectCount').optional(optional()).isIn(['1-10', '10-25', '25+']),
  query('establishedYear').optional(optional()).isInt({ min: 1900, max: 2100 }),
  query('sort').optional(optional()).isIn(['newest', 'oldest', 'name-asc', 'name-desc']),
  validateRequest,
];

module.exports = {
  createBuilderRules,
  updateBuilderRules,
  builderIdRules,
  statusRules,
  listBuilderRules,
};
