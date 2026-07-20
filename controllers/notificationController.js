'use strict';
const notificationService = require('../services/notificationService');

class NotificationController {
  async listAdmin(req, res, next) {
    try {
      const result = await notificationService.listAdmin(req.query);
      return res.status(200).json({
        success: true,
        message: 'Notifications retrieved successfully.',
        data: result
      });
    } catch (error) {
      next(error);
    }
  }

  async markRead(req, res, next) {
    try {
      const notification = await notificationService.markRead(req.params.id);
      return res.status(200).json({
        success: true,
        message: 'Notification marked as read.',
        data: notification
      });
    } catch (error) {
      if (error.message === 'NOTIFICATION_NOT_FOUND') {
        return res.status(404).json({ success: false, message: 'Notification not found.', errors: [] });
      }
      next(error);
    }
  }

  async markAllRead(req, res, next) {
    try {
      const result = await notificationService.markAllRead();
      return res.status(200).json({
        success: true,
        message: 'All notifications marked as read.',
        data: result
      });
    } catch (error) {
      next(error);
    }
  }
}

module.exports = new NotificationController();
