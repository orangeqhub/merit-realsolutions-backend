'use strict';

const appNotificationService = require('../services/appNotificationService');
const businessAlertCenterService = require('../services/businessAlertCenterService');

function mapError(error, res, next) {
  const map = {
    NOTIFICATION_NOT_FOUND: [404, 'Notification not found.'],
    ACCESS_DENIED: [403, 'Access denied.'],
  };
  if (map[error.message]) {
    const [status, message] = map[error.message];
    return res.status(status).json({ success: false, message, errors: [] });
  }
  return next(error);
}

class AppNotificationController {
  async list(req, res, next) {
    try {
      const data = await appNotificationService.listNotifications(req.user, req.query);
      return res.json({ success: true, message: 'Notifications retrieved successfully.', data });
    } catch (error) {
      return next(error);
    }
  }

  async listUnread(req, res, next) {
    try {
      const data = await appNotificationService.listUnread(req.user, req.query);
      return res.json({ success: true, message: 'Unread notifications retrieved successfully.', data });
    } catch (error) {
      return next(error);
    }
  }

  async count(req, res, next) {
    try {
      const unreadCount = await appNotificationService.getUnreadCount(req.user);
      return res.json({
        success: true,
        message: 'Notification count retrieved successfully.',
        data: { unreadCount },
      });
    } catch (error) {
      return next(error);
    }
  }

  async banners(req, res, next) {
    try {
      const items = await appNotificationService.listBanners(req.user);
      return res.json({ success: true, message: 'Banner notifications retrieved successfully.', data: { items } });
    } catch (error) {
      return next(error);
    }
  }

  async meetingPopups(req, res, next) {
    try {
      const data = await businessAlertCenterService.getActionCenter(req.user);
      return res.json({
        success: true,
        message: 'Active action retrieved.',
        data: { items: data.action ? [data.action] : [], alert: data.action, action: data.action, queueLength: data.queueLength },
      });
    } catch (error) {
      return next(error);
    }
  }

  async activeAlert(req, res, next) {
    try {
      const data = await businessAlertCenterService.getActionCenter(req.user);
      return res.json({ success: true, message: 'Active business action retrieved.', data });
    } catch (error) {
      return next(error);
    }
  }

  async actionCenter(req, res, next) {
    try {
      const data = await businessAlertCenterService.getActionCenter(req.user);
      return res.json({ success: true, message: 'Active business action retrieved.', data });
    } catch (error) {
      return next(error);
    }
  }

  async actionHistory(req, res, next) {
    try {
      const data = await businessAlertCenterService.getActionHistory(req.user, req.query);
      return res.json({ success: true, message: 'Action history retrieved.', data });
    } catch (error) {
      return next(error);
    }
  }

  async completeAction(req, res, next) {
    try {
      const { alertKey, notificationId, category, title, metadata } = req.body;
      if (!alertKey) {
        return res.status(400).json({ success: false, message: 'alertKey is required.', errors: [] });
      }
      const data = await businessAlertCenterService.completeAction(req.user, {
        alertKey,
        notificationId,
        category,
        title,
        metadata,
      });
      return res.json({ success: true, message: 'Action completed.', data });
    } catch (error) {
      return next(error);
    }
  }

  async snoozeAlert(req, res, next) {
    try {
      const { alertKey, minutes, until, notificationId, category, title, metadata } = req.body;
      if (!alertKey) {
        return res.status(400).json({ success: false, message: 'alertKey is required.', errors: [] });
      }
      const result = await businessAlertCenterService.snoozeAlert(req.user, alertKey, {
        minutes,
        until,
        notificationId,
        category,
        title,
        metadata,
      });
      const nextData = await businessAlertCenterService.getActionCenter(req.user);
      return res.json({
        success: true,
        message: 'Action snoozed.',
        data: { ...result, ...nextData },
      });
    } catch (error) {
      return next(error);
    }
  }

  async dismissAlert(req, res, next) {
    try {
      const { alertKey, notificationId, category, title, metadata } = req.body;
      if (!alertKey) {
        return res.status(400).json({ success: false, message: 'alertKey is required.', errors: [] });
      }
      const data = await businessAlertCenterService.dismissAlert(
        req.user,
        alertKey,
        notificationId || null,
        { category, title, metadata }
      );
      return res.json({ success: true, message: 'Action dismissed.', data });
    } catch (error) {
      return next(error);
    }
  }

  async openAlert(req, res, next) {
    try {
      const { alertKey, notificationId, category, title, metadata } = req.body;
      if (!alertKey) {
        return res.status(400).json({ success: false, message: 'alertKey is required.', errors: [] });
      }
      const data = await businessAlertCenterService.openAlert(
        req.user,
        alertKey,
        notificationId || null,
        { category, title, metadata }
      );
      return res.json({ success: true, message: 'Action opened.', data });
    } catch (error) {
      return next(error);
    }
  }

  async getById(req, res, next) {
    try {
      const data = await appNotificationService.getById(req.user, req.params.id);
      return res.json({ success: true, message: 'Notification retrieved successfully.', data });
    } catch (error) {
      return mapError(error, res, next);
    }
  }

  async markRead(req, res, next) {
    try {
      const data = await appNotificationService.markRead(req.user, req.params.id);
      return res.json({ success: true, message: 'Notification marked as read.', data });
    } catch (error) {
      return mapError(error, res, next);
    }
  }

  async dismissBanner(req, res, next) {
    try {
      const data = await appNotificationService.dismissBanner(req.user, req.params.id);
      return res.json({ success: true, message: 'Banner dismissed.', data });
    } catch (error) {
      return mapError(error, res, next);
    }
  }

  async markAllRead(req, res, next) {
    try {
      const data = await appNotificationService.markAllRead(req.user);
      return res.json({ success: true, message: 'All notifications marked as read.', data });
    } catch (error) {
      return next(error);
    }
  }

  async remove(req, res, next) {
    try {
      const data = await appNotificationService.remove(req.user, req.params.id);
      return res.json({ success: true, message: 'Notification deleted successfully.', data });
    } catch (error) {
      return mapError(error, res, next);
    }
  }
}

module.exports = new AppNotificationController();
