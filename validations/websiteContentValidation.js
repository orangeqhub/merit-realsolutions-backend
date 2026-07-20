'use strict';

const { body, param, query } = require('express-validator');
const validateRequest = require('../utils/validateRequest');
const { CONTENT_STATUSES, TESTIMONIAL_CUSTOMER_TYPES } = require('../constants/websiteContent');

const optional = () => ({ nullable: true, checkFalsy: true });

const idRules = [
  param('id').isInt({ min: 1 }).withMessage('Valid id is required.'),
  validateRequest,
];

const statusRules = [
  param('id').isInt({ min: 1 }).withMessage('Valid id is required.'),
  body('status').isIn(CONTENT_STATUSES).withMessage('Invalid status.'),
  validateRequest,
];

const highlightCreateRules = [
  body('title').trim().notEmpty().withMessage('Title is required.'),
  body('displayOrder').optional(optional()).isInt({ min: 0 }),
  body('status').optional(optional()).isIn(CONTENT_STATUSES),
  validateRequest,
];

const highlightUpdateRules = [
  param('id').isInt({ min: 1 }).withMessage('Valid id is required.'),
  body('title').optional(optional()).trim().notEmpty(),
  body('displayOrder').optional(optional()).isInt({ min: 0 }),
  body('status').optional(optional()).isIn(CONTENT_STATUSES),
  validateRequest,
];

const statisticCreateRules = [
  body('title').trim().notEmpty().withMessage('Title is required.'),
  body('number').trim().notEmpty().withMessage('Number is required.'),
  body('suffix').optional(optional()).isString(),
  body('icon').optional(optional()).isString(),
  body('description').optional(optional()).isString(),
  body('displayOrder').optional(optional()).isInt({ min: 0 }),
  body('status').optional(optional()).isIn(CONTENT_STATUSES),
  body('websiteVisible').optional(optional()).isBoolean(),
  validateRequest,
];

const statisticUpdateRules = [
  param('id').isInt({ min: 1 }).withMessage('Valid id is required.'),
  body('title').optional(optional()).trim().notEmpty(),
  body('number').optional(optional()).trim().notEmpty(),
  body('suffix').optional(optional()).isString(),
  body('icon').optional(optional()).isString(),
  body('description').optional(optional()).isString(),
  body('displayOrder').optional(optional()).isInt({ min: 0 }),
  body('status').optional(optional()).isIn(CONTENT_STATUSES),
  body('websiteVisible').optional(optional()).isBoolean(),
  validateRequest,
];

const testimonialCreateRules = [
  body('customerName').trim().notEmpty().withMessage('Customer name is required.'),
  body('testimonial').trim().notEmpty().withMessage('Testimonial is required.'),
  body('city').optional(optional()).isString(),
  body('state').optional(optional()).isString(),
  body('rating').optional(optional()).isInt({ min: 1, max: 5 }),
  body('customerType').optional(optional()).isIn(TESTIMONIAL_CUSTOMER_TYPES),
  body('propertyPurchased').optional(optional()).isString(),
  body('displayOrder').optional(optional()).isInt({ min: 0 }),
  body('featured').optional(optional()).isBoolean(),
  body('status').optional(optional()).isIn(CONTENT_STATUSES),
  body('websiteVisible').optional(optional()).isBoolean(),
  validateRequest,
];

const testimonialUpdateRules = [
  param('id').isInt({ min: 1 }).withMessage('Valid id is required.'),
  body('customerName').optional(optional()).trim().notEmpty(),
  body('testimonial').optional(optional()).trim().notEmpty(),
  body('city').optional(optional()).isString(),
  body('state').optional(optional()).isString(),
  body('rating').optional(optional()).isInt({ min: 1, max: 5 }),
  body('customerType').optional(optional()).isIn(TESTIMONIAL_CUSTOMER_TYPES),
  body('propertyPurchased').optional(optional()).isString(),
  body('displayOrder').optional(optional()).isInt({ min: 0 }),
  body('featured').optional(optional()).isBoolean(),
  body('status').optional(optional()).isIn(CONTENT_STATUSES),
  body('websiteVisible').optional(optional()).isBoolean(),
  validateRequest,
];

const listRules = [
  query('page').optional(optional()).isInt({ min: 1 }),
  query('pageSize').optional(optional()).isInt({ min: 1, max: 100 }),
  query('status').optional(optional()).isIn(CONTENT_STATUSES),
  query('search').optional(optional()).isString(),
  validateRequest,
];

module.exports = {
  idRules,
  statusRules,
  highlightCreateRules,
  highlightUpdateRules,
  statisticCreateRules,
  statisticUpdateRules,
  testimonialCreateRules,
  testimonialUpdateRules,
  listRules,
};
