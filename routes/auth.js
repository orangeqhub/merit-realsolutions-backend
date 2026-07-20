'use strict';

const express = require('express');
const router = express.Router();

const authController = require('../controllers/authController');
const profileController = require('../controllers/profileController');
const authMiddleware = require('../middleware/auth');
const skipPasswordSetupCheck = require('../middleware/skipPasswordSetupCheck');
const {
  loginRules,
  setPermanentPasswordRules,
  changePasswordRules,
} = require('../validations/authValidation');
const { updateProfileRules } = require('../validations/profileValidation');
const { ROLES } = require('../constants/hierarchy');

router.post('/login', loginRules, (req, res, next) => {
  req.allowedRoles = Object.values(ROLES);
  return authController.login(req, res, next);
});

router.get('/profile', skipPasswordSetupCheck, authMiddleware, profileController.getProfile);
router.put('/profile', skipPasswordSetupCheck, authMiddleware, updateProfileRules, profileController.updateProfile);
router.post('/profile/photo', skipPasswordSetupCheck, authMiddleware, profileController.uploadPhoto);
router.delete('/profile/photo', skipPasswordSetupCheck, authMiddleware, profileController.deletePhoto);
router.post('/set-permanent-password', skipPasswordSetupCheck, authMiddleware, setPermanentPasswordRules, authController.setPermanentPassword);
router.post('/change-password', skipPasswordSetupCheck, authMiddleware, changePasswordRules, authController.changePassword);
router.post('/logout', skipPasswordSetupCheck, authMiddleware, authController.logout);

module.exports = router;
