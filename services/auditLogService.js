'use strict';

const { AuditLog } = require('../models');

class AuditLogService {
  async log({
    userId,
    actorId = null,
    action,
    entityType = 'USER_PROFILE',
    entityId = null,
    changes = {},
    ipAddress = null,
    userAgent = null,
  }) {
    return AuditLog.create({
      userId,
      actorId: actorId || userId,
      action,
      entityType,
      entityId: entityId || userId,
      changes,
      ipAddress,
      userAgent,
    });
  }

  async listForUser(userId, limit = 10) {
    const rows = await AuditLog.findAll({
      where: { userId, entityType: 'USER_PROFILE' },
      order: [['createdAt', 'DESC']],
      limit,
    });
    return rows.map((row) => {
      const plain = row.get({ plain: true });
      return {
        id: plain.id,
        action: plain.action,
        changes: plain.changes,
        createdAt: plain.createdAt,
      };
    });
  }
}

module.exports = new AuditLogService();
