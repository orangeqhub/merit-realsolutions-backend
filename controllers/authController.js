'use strict';

const authService = require('../services/authService');
const profileService = require('../services/profileService');

function mapAuthError(error, res, next) {
  const map = {
    INVALID_CREDENTIALS: [401, 'Invalid username/mobile or password.'],
    USE_SALES_PORTAL: [403, 'This is a sales team account. Use Sales Portal Login at /sales/login.'],
    USE_CUSTOMER_PORTAL: [403, 'This is a customer account. Use Customer Portal Login at /customer/login.'],
    USE_AGENT_PORTAL: [403, 'This is a channel agent account. Use Agent Portal Login at /agent/login.'],
    ACCOUNT_INACTIVE: [403, 'Your account is inactive. Please contact support.'],
    ACCOUNT_PENDING_APPROVAL: [403, 'Your agent account is pending admin approval.'],
    ACCOUNT_LOCKED: [403, 'Your account is locked. Please contact support.'],
    USER_NOT_FOUND: [404, 'User account not found.'],
    INVALID_CURRENT_PASSWORD: [400, 'Current password is incorrect.'],
    PASSWORD_MISMATCH: [400, 'New password and confirm password do not match.'],
    PASSWORD_SAME_AS_CURRENT: [400, 'New password must be different from your current password.'],
    PASSWORD_ALREADY_SET: [400, 'Permanent password is already set. Use change password instead.'],
    PASSWORD_POLICY_VIOLATION: [400, 'Password does not meet security requirements.'],
  };

  if (error.message === 'PASSWORD_POLICY_VIOLATION') {
    return res.status(400).json({
      success: false,
      message: error.details?.[0] || map.PASSWORD_POLICY_VIOLATION[1],
      errors: error.details || [],
    });
  }

  if (map[error.message]) {
    const [status, message] = map[error.message];
    return res.status(status).json({ success: false, message, errors: [] });
  }

  return next(error);
}

class AuthController {
  async login(req, res, next) {
    try {
      const identifier = req.body.identifier || req.body.email || req.body.username || req.body.mobile;
      const { password } = req.body;
      const allowedRoles = req.allowedRoles || ['ADMIN'];
      const result = await authService.login(identifier, password, allowedRoles);

      return res.status(200).json({
        success: true,
        message: result.mustChangePassword
          ? 'Login successful. Please set your permanent password.'
          : 'Login successful.',
        data: result,
      });
    } catch (error) {
      return mapAuthError(error, res, next);
    }
  }

  async getMe(req, res, next) {
    try {
      const profile = await profileService.getProfile(req.user.id);
      return res.status(200).json({
        success: true,
        message: 'Profile retrieved successfully.',
        data: profile,
      });
    } catch (error) {
      return mapAuthError(error, res, next);
    }
  }

  async setPermanentPassword(req, res, next) {
    try {
      const { currentPassword, newPassword, confirmPassword } = req.body;
      const result = await authService.setPermanentPassword(
        req.user.id,
        currentPassword,
        newPassword,
        confirmPassword
      );

      return res.status(200).json({
        success: true,
        message: 'Password updated successfully.',
        data: result,
      });
    } catch (error) {
      return mapAuthError(error, res, next);
    }
  }

  async changePassword(req, res, next) {
    try {
      const { currentPassword, newPassword, confirmPassword } = req.body;
      const result = await authService.changePassword(
        req.user.id,
        currentPassword,
        newPassword,
        confirmPassword
      );

      return res.status(200).json({
        success: true,
        message: 'Password changed successfully.',
        data: result,
      });
    } catch (error) {
      return mapAuthError(error, res, next);
    }
  }

  async logout(req, res) {
    return res.status(200).json({
      success: true,
      message: 'Logged out successfully.',
      data: {},
    });
  }

  async refresh(req, res) {
    return res.status(401).json({
      success: false,
      message: 'Refresh tokens not supported yet. Please log in again.',
      errors: [],
    });
  }
}

module.exports = new AuthController();

