'use strict';
const { body, param, query } = require('express-validator');
const validateRequest = require('../utils/validateRequest');
const { GALLERY_STATUSES } = require('../constants/gallery');

const optional = () => ({ nullable: true, checkFalsy: true });

const galleryIdRules = [
  param('id').isInt({ min: 1 }).withMessage('Gallery id must be a valid integer.'),
  validateRequest,
];

const createGalleryRules = [
  body('title').notEmpty().withMessage('Title is required.'),
  body('categoryId').optional(optional()).isInt({ min: 1 }).withMessage('categoryId must be a valid integer.'),
  body('category').optional(optional()).isString().withMessage('category must be a string.'),
  body().custom((_, { req }) => {
    if (!req.body.categoryId && !req.body.category) {
      throw new Error('Category is required.');
    }
    return true;
  }),
  body('status').optional(optional()).isIn(GALLERY_STATUSES).withMessage(`status must be one of: ${GALLERY_STATUSES.join(', ')}`),
  body('displayOrder').optional(optional()).isInt({ min: 0 }).withMessage('displayOrder must be a non-negative integer.'),
  validateRequest,
];

const updateGalleryRules = [
  ...galleryIdRules.slice(0, -1),
  body('title').optional(optional()).notEmpty().withMessage('Title cannot be empty.'),
  body('categoryId').optional(optional()).isInt({ min: 1 }).withMessage('categoryId must be a valid integer.'),
  body('category').optional(optional()).isString().withMessage('category must be a string.'),
  body('status').optional(optional()).isIn(GALLERY_STATUSES).withMessage(`status must be one of: ${GALLERY_STATUSES.join(', ')}`),
  body('displayOrder').optional(optional()).isInt({ min: 0 }).withMessage('displayOrder must be a non-negative integer.'),
  validateRequest,
];

const listGalleryRules = [
  query('page').optional(optional()).isInt({ min: 1 }).withMessage('page must be a positive integer.'),
  query('pageSize').optional(optional()).isInt({ min: 1, max: 100 }).withMessage('pageSize must be between 1 and 100.'),
  query('status').optional(optional()).isIn(GALLERY_STATUSES).withMessage(`status must be one of: ${GALLERY_STATUSES.join(', ')}`),
  query('categoryId').optional(optional()).isInt({ min: 1 }).withMessage('categoryId must be a valid integer.'),
  query('search').optional(optional()).isString().withMessage('search must be a string.'),
  validateRequest,
];

const categoryParamRules = [
  param('category').notEmpty().withMessage('Category is required.'),
  validateRequest,
];

const createCategoryRules = [
  body('name').notEmpty().withMessage('Category name is required.'),
  validateRequest,
];

module.exports = {
  galleryIdRules,
  createGalleryRules,
  updateGalleryRules,
  listGalleryRules,
  categoryParamRules,
  createCategoryRules,
};
