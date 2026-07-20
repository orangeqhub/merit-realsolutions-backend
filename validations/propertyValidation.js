'use strict';
const { body, param, query } = require('express-validator');
const validateRequest = require('../utils/validateRequest');
const {
  PROPERTY_CATEGORIES,
  PROPERTY_CATEGORY_GROUPS,
  PROPERTY_STATUSES,
  AREA_UNITS,
  FURNISHING_OPTIONS,
  PROPERTY_LISTED_BY_VALUES,
} = require('../constants/property');
const { LISTING_PURPOSES, POSSESSION_STATUSES, SORT_OPTIONS } = require('../constants/marketplace');

const optional = () => ({ nullable: true, checkFalsy: true });

const optionalBoolean = (field) =>
  body(field).optional(optional()).isBoolean().withMessage(`${field} must be a boolean.`);

const propertyFields = [
  body('propertyTitle').notEmpty().withMessage('Property title is required.'),
  body('propertyTypeId')
    .notEmpty().withMessage('Property type is required.')
    .isInt({ min: 1 }).withMessage('propertyTypeId must be a valid integer.'),
  body('propertyListedBy')
    .notEmpty().withMessage('Property listed by is required.')
    .isIn(PROPERTY_LISTED_BY_VALUES).withMessage('propertyListedBy is invalid.'),
  body('builderId')
    .optional(optional())
    .isInt({ min: 1 }).withMessage('builderId must be a valid integer.'),
  body('listedByName').optional(optional()).isString().withMessage('listedByName must be a string.'),
  body('state').notEmpty().withMessage('State is required.'),
  body('city').notEmpty().withMessage('City is required.'),
  body('price').notEmpty().withMessage('Price is required.').isFloat({ min: 0 }).withMessage('Price must be positive.'),
  body('pricePerSqFt').optional(optional()).isFloat({ min: 0 }).withMessage('pricePerSqFt must be positive.'),
  body('registrationCharges').optional(optional()).isFloat({ min: 0 }).withMessage('registrationCharges must be positive.'),
  body('maintenanceCharges').optional(optional()).isFloat({ min: 0 }).withMessage('maintenanceCharges must be positive.'),
  body('latitude').optional(optional()).isFloat({ min: -90, max: 90 }).withMessage('latitude must be between -90 and 90.'),
  body('longitude').optional(optional()).isFloat({ min: -180, max: 180 }).withMessage('longitude must be between -180 and 180.'),
  body('ownerEmail').optional(optional()).isEmail().withMessage('ownerEmail must be a valid email.'),
  body('ownerPhone').optional(optional()).isString().withMessage('ownerPhone must be a string.'),
  body('status').optional(optional()).isIn(PROPERTY_STATUSES).withMessage(`status must be one of: ${PROPERTY_STATUSES.join(', ')}`),
  body('unit').optional(optional()).isIn(AREA_UNITS).withMessage(`unit must be one of: ${AREA_UNITS.join(', ')}`),
  body('furnishing').optional(optional()).isIn(FURNISHING_OPTIONS).withMessage(`furnishing must be one of: ${FURNISHING_OPTIONS.join(', ')}`),
  body('googleMapsUrl').optional(optional()).isString().withMessage('googleMapsUrl must be a string.'),
  body('category').optional(optional()).isIn(PROPERTY_CATEGORIES).withMessage(`category must be one of: ${PROPERTY_CATEGORIES.join(', ')}`),
  body('propertyType').optional(optional()).isIn(PROPERTY_CATEGORY_GROUPS).withMessage(`propertyType must be one of: ${PROPERTY_CATEGORY_GROUPS.join(', ')}`),
  body('specificationValues').optional(optional()),
  body('amenityIds').optional(optional()),
  body('documents').optional(optional()),
  body('assigneeUserId').optional(optional()).isInt({ min: 1 }).withMessage('assigneeUserId must be a valid integer.'),
  optionalBoolean('negotiable'),
  optionalBoolean('isPublished'),
  optionalBoolean('featuredProperty'),
];

const createPropertyRules = [...propertyFields, validateRequest];

const updatePropertyRules = [
  param('id').isInt({ min: 1 }).withMessage('Property id must be a valid integer.'),
  body('propertyTitle').optional(optional()).notEmpty().withMessage('Property title cannot be empty.'),
  body('propertyTypeId').optional(optional()).isInt({ min: 1 }).withMessage('propertyTypeId must be a valid integer.'),
  body('propertyListedBy').optional(optional()).isIn(PROPERTY_LISTED_BY_VALUES).withMessage('propertyListedBy is invalid.'),
  body('builderId').optional(optional()).isInt({ min: 1 }).withMessage('builderId must be a valid integer.'),
  body('listedByName').optional(optional()).isString().withMessage('listedByName must be a string.'),
  body('state').optional(optional()).notEmpty().withMessage('State cannot be empty.'),
  body('city').optional(optional()).notEmpty().withMessage('City cannot be empty.'),
  body('price').optional(optional()).isFloat({ min: 0 }).withMessage('Price must be positive.'),
  body('pricePerSqFt').optional(optional()).isFloat({ min: 0 }).withMessage('pricePerSqFt must be positive.'),
  body('registrationCharges').optional(optional()).isFloat({ min: 0 }).withMessage('registrationCharges must be positive.'),
  body('maintenanceCharges').optional(optional()).isFloat({ min: 0 }).withMessage('maintenanceCharges must be positive.'),
  body('latitude').optional(optional()).isFloat({ min: -90, max: 90 }).withMessage('latitude must be between -90 and 90.'),
  body('longitude').optional(optional()).isFloat({ min: -180, max: 180 }).withMessage('longitude must be between -180 and 180.'),
  body('ownerEmail').optional(optional()).isEmail().withMessage('ownerEmail must be a valid email.'),
  body('ownerPhone').optional(optional()).isString().withMessage('ownerPhone must be a string.'),
  body('status').optional(optional()).isIn(PROPERTY_STATUSES).withMessage(`status must be one of: ${PROPERTY_STATUSES.join(', ')}`),
  body('unit').optional(optional()).isIn(AREA_UNITS).withMessage(`unit must be one of: ${AREA_UNITS.join(', ')}`),
  body('furnishing').optional(optional()).isIn(FURNISHING_OPTIONS).withMessage(`furnishing must be one of: ${FURNISHING_OPTIONS.join(', ')}`),
  body('googleMapsUrl').optional(optional()).isString().withMessage('googleMapsUrl must be a string.'),
  body('category').optional(optional()).isIn(PROPERTY_CATEGORIES).withMessage(`category must be one of: ${PROPERTY_CATEGORIES.join(', ')}`),
  body('propertyType').optional(optional()).isIn(PROPERTY_CATEGORY_GROUPS).withMessage(`propertyType must be one of: ${PROPERTY_CATEGORY_GROUPS.join(', ')}`),
  body('specificationValues').optional(optional()),
  body('amenityIds').optional(optional()),
  body('documents').optional(optional()),
  body('assigneeUserId').optional(optional()).isInt({ min: 1 }).withMessage('assigneeUserId must be a valid integer.'),
  optionalBoolean('negotiable'),
  optionalBoolean('isPublished'),
  optionalBoolean('featuredProperty'),
  validateRequest,
];

const assignmentRules = [
  param('id').isInt({ min: 1 }).withMessage('Property id must be a valid integer.'),
  body('assigneeUserId').optional(optional()).isInt({ min: 1 }).withMessage('assigneeUserId must be a valid integer.'),
  validateRequest,
];

const propertyIdRules = [
  param('id').isInt({ min: 1 }).withMessage('Property id must be a valid integer.'),
  validateRequest,
];

const propertyUuidRules = [
  param('uuid').isUUID().withMessage('Property uuid must be valid.'),
  validateRequest,
];

const listPropertyRules = [
  query('page').optional().isInt({ min: 1 }).withMessage('page must be a positive integer.'),
  query('pageSize').optional().isInt({ min: 1, max: 100 }).withMessage('pageSize must be between 1 and 100.'),
  query('status').optional().isIn(PROPERTY_STATUSES).withMessage(`status must be one of: ${PROPERTY_STATUSES.join(', ')}`),
  query('propertyTypeId').optional().isInt({ min: 1 }).withMessage('propertyTypeId must be a valid integer.'),
  query('propertyType').optional().isIn(PROPERTY_CATEGORY_GROUPS).withMessage(`propertyType must be one of: ${PROPERTY_CATEGORY_GROUPS.join(', ')}`),
  query('category').optional().isIn(PROPERTY_CATEGORIES).withMessage(`category must be one of: ${PROPERTY_CATEGORIES.join(', ')}`),
  query('purpose').optional().isIn(LISTING_PURPOSES).withMessage(`purpose must be one of: ${LISTING_PURPOSES.join(', ')}`),
  query('possession').optional().isIn(POSSESSION_STATUSES).withMessage(`possession must be one of: ${POSSESSION_STATUSES.join(', ')}`),
  query('sortBy').optional().isIn(SORT_OPTIONS.map((item) => item.value)).withMessage('sortBy is invalid.'),
  query('sort').optional().isIn(SORT_OPTIONS.map((item) => item.value)).withMessage('sort is invalid.'),
  query('featured').optional().isIn(['true', 'false']).withMessage('featured must be true or false.'),
  query('published').optional().isIn(['true', 'false']).withMessage('published must be true or false.'),
  query('assigneeUserId').optional().isInt({ min: 1 }).withMessage('assigneeUserId must be a valid integer.'),
  query('builderId').optional().isInt({ min: 1 }).withMessage('builderId must be a valid integer.'),
  query('minPrice').optional().isFloat({ min: 0 }),
  query('maxPrice').optional().isFloat({ min: 0 }),
  query('bedrooms').optional().isInt({ min: 0 }),
  query('bathrooms').optional().isInt({ min: 0 }),
  validateRequest,
];

module.exports = {
  createPropertyRules,
  updatePropertyRules,
  assignmentRules,
  propertyIdRules,
  propertyUuidRules,
  listPropertyRules,
};
