'use strict';
const userService = require('../services/userService');

function mapError(error, res, next) {
  const map = {
    USER_NOT_FOUND: [404, 'User not found.'],
    ACCESS_DENIED: [403, 'Access denied.'],
    CREATE_NOT_ALLOWED: [403, 'You cannot create users with this role.'],
    UPDATE_NOT_ALLOWED: [403, 'You cannot update this user.'],
    MANAGER_REQUIRED: [400, 'Manager is required for this role.'],
    MOBILE_ALREADY_EXISTS: [409, 'A user with this mobile number already exists.'],
    USERNAME_ALREADY_EXISTS: [409, 'This username is already taken.'],
    INVALID_MANAGER_ROLE: [400, 'Invalid manager for this role.'],
    INVALID_STATUS: [400, 'Invalid status.'],
    CANNOT_DELETE_ADMIN: [400, 'Admin accounts cannot be deleted.'],
    USER_HAS_TEAM_MEMBERS: [409, 'Reassign or remove team members before deleting this sales user.'],
    USER_HAS_DEPENDENCIES: [409, 'This user is linked to records that could not be removed. Try deactivating instead.'],
    INVALID_CURRENT_PASSWORD: [400, 'Current password is incorrect.'],
    PASSWORD_MISMATCH: [400, 'New password and confirm password do not match.'],
    PASSWORD_SAME_AS_CURRENT: [400, 'New password must be different from your current password.'],
    PASSWORD_POLICY_VIOLATION: [400, 'Password does not meet security requirements.'],
  };
  if (error.message === 'PASSWORD_POLICY_VIOLATION') {
    const [status, message] = map[error.message];
    return res.status(status).json({
      success: false,
      message: error.details?.[0] || message,
      errors: error.details || [],
    });
  }
  if (map[error.message]) {
    const [status, message] = map[error.message];
    return res.status(status).json({ success: false, message, errors: [] });
  }
  return next(error);
}

class UserController {
  async list(req, res, next) {
    try {
      const data = await userService.listUsers(req.user, req.query);
      return res.json({ success: true, message: 'Users retrieved successfully.', data });
    } catch (error) {
      next(error);
    }
  }

  async getById(req, res, next) {
    try {
      const data = await userService.getUserById(req.params.id, req.user);
      return res.json({ success: true, message: 'User retrieved successfully.', data });
    } catch (error) {
      return mapError(error, res, next);
    }
  }

  async create(req, res, next) {
    try {
      const data = await userService.createUser(req.body, req.user);
      return res.status(201).json({ success: true, message: 'User created successfully.', data });
    } catch (error) {
      return mapError(error, res, next);
    }
  }

  async update(req, res, next) {
    try {
      const data = await userService.updateUser(req.params.id, req.body, req.user);
      return res.json({ success: true, message: 'User updated successfully.', data });
    } catch (error) {
      return mapError(error, res, next);
    }
  }

  async setStatus(req, res, next) {
    try {
      const data = await userService.setStatus(req.params.id, req.body.status, req.user);
      return res.json({ success: true, message: 'User status updated successfully.', data });
    } catch (error) {
      return mapError(error, res, next);
    }
  }

  async resetPassword(req, res, next) {
    try {
      const data = await userService.resetPassword(req.params.id, req.user, req.body);
      return res.json({ success: true, message: 'Password reset successfully.', data });
    } catch (error) {
      return mapError(error, res, next);
    }
  }

  async changePassword(req, res, next) {
    try {
      const { currentPassword, newPassword, confirmPassword } = req.body;
      const data = await userService.changePassword(
        req.user.id,
        currentPassword,
        newPassword,
        confirmPassword ?? newPassword
      );
      return res.json({ success: true, message: 'Password changed successfully.', data });
    } catch (error) {
      return mapError(error, res, next);
    }
  }

  async remove(req, res, next) {
    try {
      const data = await userService.deleteUser(req.params.id, req.user);
      return res.json({ success: true, message: 'User deleted successfully.', data });
    } catch (error) {
      return mapError(error, res, next);
    }
  }

  async listSalesOptions(req, res, next) {
    try {
      const data = await userService.listSalesUsersForAssignment(req.query.role);
      return res.json({ success: true, message: 'Sales users retrieved successfully.', data });
    } catch (error) {
      next(error);
    }
  }

  async whatsAppCredentials(req, res, next) {
    try {
      const user = await userService.getUserById(req.params.id, req.user);
      const data = userService.prepareWhatsAppPayload(user.id, req.user);
      return res.json({ success: true, message: 'WhatsApp integration point ready.', data });
    } catch (error) {
      return mapError(error, res, next);
    }
  }
}

module.exports = new UserController();
