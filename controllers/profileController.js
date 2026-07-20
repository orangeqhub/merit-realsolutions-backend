'use strict';

const { validationResult } = require('express-validator');
const profileService = require('../services/profileService');
const profilePhotoUpload = require('../utils/profileUpload');

function mapProfileError(error, res, next) {
  const map = {
    USER_NOT_FOUND: [404, 'User account not found.'],
    NAME_REQUIRED: [400, 'Full name is required.'],
    MOBILE_ALREADY_EXISTS: [409, 'Mobile number is already registered.'],
    EMAIL_ALREADY_EXISTS: [409, 'Email address is already registered.'],
    PROFILE_PHOTO_REQUIRED: [400, 'Profile photo file is required.'],
    INVALID_PROFILE_PHOTO_TYPE: [400, 'Invalid image type. Allowed: JPG, PNG, WEBP.'],
  };

  if (map[error.message]) {
    const [status, message] = map[error.message];
    return res.status(status).json({ success: false, message, errors: [] });
  }

  if (error.code === 'LIMIT_FILE_SIZE') {
    return res.status(400).json({ success: false, message: 'Profile photo must be 2 MB or smaller.', errors: [] });
  }

  return next(error);
}

function requestMeta(req) {
  return {
    ipAddress: req.ip,
    userAgent: req.get('user-agent'),
  };
}

class ProfileController {
  async getProfile(req, res, next) {
    try {
      const data = await profileService.getProfile(req.user.id);
      return res.json({ success: true, message: 'Profile retrieved successfully.', data });
    } catch (error) {
      return mapProfileError(error, res, next);
    }
  }

  async updateProfile(req, res, next) {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(422).json({
          success: false,
          message: errors.array()[0]?.msg || 'Validation failed.',
          errors: errors.array(),
        });
      }

      const data = await profileService.updateProfile(req.user.id, req.body, requestMeta(req));
      return res.json({ success: true, message: 'Profile updated successfully.', data });
    } catch (error) {
      return mapProfileError(error, res, next);
    }
  }

  async uploadPhoto(req, res, next) {
    profilePhotoUpload(req, res, async (uploadError) => {
      if (uploadError) return mapProfileError(uploadError, res, next);
      try {
        const data = await profileService.uploadPhoto(req.user.id, req.file, requestMeta(req));
        return res.json({ success: true, message: 'Profile photo updated successfully.', data });
      } catch (error) {
        return mapProfileError(error, res, next);
      }
    });
  }

  async deletePhoto(req, res, next) {
    try {
      const data = await profileService.deletePhoto(req.user.id, requestMeta(req));
      return res.json({ success: true, message: 'Profile photo removed successfully.', data });
    } catch (error) {
      return mapProfileError(error, res, next);
    }
  }
}

module.exports = new ProfileController();
