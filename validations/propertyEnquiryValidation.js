'use strict';



const { body, param, query } = require('express-validator');



const validateRequest = require('../utils/validateRequest');



const { ENQUIRY_STATUSES, BOOKING_STATUSES } = require('../constants/partners');

const { ENQUIRY_PURPOSES } = require('../constants/marketplace');



const optional = () => ({ nullable: true, checkFalsy: true });



const enquiryIdRules = [

  param('id').isInt({ min: 1 }).withMessage('id must be a valid integer.'),

  validateRequest

];



const websiteEnquiryRules = [

  param('uuid').isUUID().withMessage('Property uuid must be valid.'),

  body('name').notEmpty().withMessage('Name is required.'),

  body('mobile').notEmpty().withMessage('Mobile is required.'),

  body('alternateMobile').optional(optional()).isString(),

  body('email').optional(optional()).isEmail().withMessage('email must be valid.'),

  body('city').optional(optional()).isString(),

  body('state').optional(optional()).isString(),

  body('message').optional(optional()).isString().isLength({ min: 10 }).withMessage('message must be at least 10 characters.'),

  body('purpose').optional(optional()).isIn(ENQUIRY_PURPOSES).withMessage(`purpose must be one of: ${ENQUIRY_PURPOSES.join(', ')}`),

  body('needSiteVisit').optional(optional()).isBoolean().withMessage('needSiteVisit must be boolean.'),

  body('preferredSiteVisitDate').optional(optional()).isISO8601().withMessage('preferredSiteVisitDate must be a valid date.'),

  body('preferredDate').optional(optional()).isISO8601(),

  body('preferredTime').optional(optional()).isString(),
  body('vehiclePreference').optional(optional()).isIn(['COMPANY', 'SELF']),
  body('pickupAddress').optional(optional()).isString(),
  body('pickupLandmark').optional(optional()).isString(),
  body('selfArrangementConfirmed').optional(optional()).isBoolean(),
  body('expectedArrivalTime').optional(optional()).isString(),
  body('transportRemarks').optional(optional()).isString(),

  body('additionalNotes').optional(optional()).isString(),

  validateRequest

];



const adminCreateEnquiryRules = [

  body('propertyId').isInt({ min: 1 }).withMessage('propertyId must be a valid integer.'),

  body('name').notEmpty().withMessage('Name is required.'),

  body('mobile').notEmpty().withMessage('Mobile is required.'),

  body('alternateMobile').optional(optional()).isString(),

  body('email').optional(optional()).isEmail().withMessage('email must be valid.'),

  body('city').optional(optional()).isString(),

  body('state').optional(optional()).isString(),

  body('message').optional(optional()).isString().isLength({ min: 10 }).withMessage('message must be at least 10 characters.'),

  body('purpose').optional(optional()).isIn(ENQUIRY_PURPOSES).withMessage(`purpose must be one of: ${ENQUIRY_PURPOSES.join(', ')}`),

  body('needSiteVisit').optional(optional()).isBoolean().withMessage('needSiteVisit must be boolean.'),

  body('preferredSiteVisitDate').optional(optional()).isISO8601().withMessage('preferredSiteVisitDate must be a valid date.'),

  body('preferredTime').optional(optional()).isString(),

  body('additionalNotes').optional(optional()).isString(),

  validateRequest

];



const websiteBookingRules = [

  param('uuid').isUUID().withMessage('Property uuid must be valid.'),

  body('customerName').notEmpty().withMessage('Customer name is required.'),

  body('mobile').notEmpty().withMessage('Mobile is required.'),

  body('email').optional(optional()).isEmail().withMessage('email must be valid.'),

  body('preferredVisitDate').optional(optional()).isISO8601().withMessage('preferredVisitDate must be a valid date.'),

  body('comments').optional(optional()).isString(),

  validateRequest

];



const updateEnquiryRules = [

  param('id').isInt({ min: 1 }).withMessage('id must be a valid integer.'),

  body('status').optional(optional()).isIn(ENQUIRY_STATUSES),

  body('assigneeUserId').optional(optional()).isInt({ min: 1 }),

  validateRequest

];



const updateBookingRequestRules = [

  param('id').isInt({ min: 1 }).withMessage('id must be a valid integer.'),

  body('status').optional(optional()).isIn(BOOKING_STATUSES),

  validateRequest

];



const listEnquiryRules = [

  query('page').optional().isInt({ min: 1 }),

  query('pageSize').optional().isInt({ min: 1, max: 100 }),

  query('status').optional().isIn(ENQUIRY_STATUSES),

  validateRequest

];



const listBookingRequestRules = [

  query('page').optional().isInt({ min: 1 }),

  query('pageSize').optional().isInt({ min: 1, max: 100 }),

  query('status').optional().isIn(BOOKING_STATUSES),

  validateRequest

];



module.exports = {

  enquiryIdRules,

  websiteEnquiryRules,

  adminCreateEnquiryRules,

  websiteBookingRules,

  updateEnquiryRules,

  updateBookingRequestRules,

  listEnquiryRules,

  listBookingRequestRules,

};

