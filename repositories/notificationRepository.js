'use strict';
const { Notification } = require('../models');

class NotificationRepository {
  async create(data, transaction) {
    return Notification.create(data, { transaction });
  }

  async findAndCount(filters = {}) {
    const page = parseInt(filters.page, 10) || 1;
    const pageSize = parseInt(filters.pageSize, 10) || 50;
    const offset = (page - 1) * pageSize;
    const where = { audience: filters.audience || 'ADMIN' };
    if (filters.isRead === 'true') where.isRead = true;
    if (filters.isRead === 'false') where.isRead = false;

    const { count, rows } = await Notification.findAndCountAll({
      where,
      limit: pageSize,
      offset,
      order: [['createdAt', 'DESC']]
    });

    return {
      rows,
      meta: {
        total: count,
        page,
        pageSize,
        totalPages: Math.ceil(count / pageSize) || 1,
        unread: await Notification.count({ where: { audience: where.audience, isRead: false } })
      }
    };
  }

  async markRead(id) {
    const record = await Notification.findByPk(id);
    if (!record) return null;
    await record.update({ isRead: true });
    return record;
  }

  async markAllRead(audience = 'ADMIN') {
    await Notification.update({ isRead: true }, { where: { audience, isRead: false } });
    return true;
  }
}

module.exports = new NotificationRepository();
