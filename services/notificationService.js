'use strict';
const notificationRepository = require('../repositories/notificationRepository');

class NotificationService {
  toResponse(record) {
    const plain = record.get ? record.get({ plain: true }) : record;
    return plain;
  }

  async createAdminNotification({ type, title, message, metadata = {} }, transaction) {
    const record = await notificationRepository.create({
      type,
      title,
      message,
      metadata,
      audience: 'ADMIN',
      isRead: false
    }, transaction);
    return this.toResponse(record);
  }

  async listAdmin(query = {}) {
    const result = await notificationRepository.findAndCount({
      ...query,
      audience: 'ADMIN'
    });
    return {
      items: result.rows.map((item) => this.toResponse(item)),
      meta: result.meta
    };
  }

  async markRead(id) {
    const record = await notificationRepository.markRead(id);
    if (!record) throw new Error('NOTIFICATION_NOT_FOUND');
    return this.toResponse(record);
  }

  async markAllRead() {
    await notificationRepository.markAllRead('ADMIN');
    return { success: true };
  }
}

module.exports = new NotificationService();
