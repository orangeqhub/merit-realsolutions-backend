'use strict';
const { EntityAssignment, User } = require('../models');
const { sequelize } = require('../models');
const { ROLE_LABELS } = require('../constants/hierarchy');

class EntityAssignmentService {
  toAssigneeCard(user) {
    if (!user) return null;
    const plain = user.get ? user.get({ plain: true }) : user;
    return {
      id: plain.id,
      name: plain.name,
      employeeCode: plain.employeeCode,
      role: plain.role,
      roleLabel: ROLE_LABELS[plain.role] || plain.role,
      username: plain.username,
      mobile: plain.mobile,
      email: plain.email,
      status: plain.status,
      profilePhoto: plain.profilePhoto || null,
      photo: plain.profilePhoto || null,
    };
  }

  toResponse(assignment) {
    if (!assignment) return null;
    const plain = assignment.get ? assignment.get({ plain: true }) : assignment;
    return {
      entityType: plain.entityType,
      entityId: plain.entityId,
      assignedAt: plain.assignedAt,
      assignedBy: plain.assignedBy,
      assigneeUserId: plain.assigneeUserId,
      status: 'Active',
      assignee: this.toAssigneeCard(plain.assignee),
      assignedByUser: this.toAssigneeCard(plain.assigner),
    };
  }

  async getForEntity(entityType, entityId) {
    const assignment = await EntityAssignment.findOne({
      where: { entityType, entityId },
      include: [
        { model: User, as: 'assignee' },
        { model: User, as: 'assigner', attributes: ['id', 'name', 'employeeCode', 'role', 'email', 'mobile', 'status', 'profilePhoto'] },
      ],
      order: [['assignedAt', 'DESC']],
    });
    return this.toResponse(assignment);
  }

  async listForEntity(entityType, entityId) {
    const rows = await EntityAssignment.findAll({
      where: { entityType, entityId },
      include: [
        { model: User, as: 'assignee' },
        { model: User, as: 'assigner', attributes: ['id', 'name', 'employeeCode', 'role', 'email', 'mobile', 'status', 'profilePhoto'] },
      ],
      order: [['assignedAt', 'DESC']],
    });
    return rows.map((row) => this.toResponse(row)).filter(Boolean);
  }

  async assign(entityType, entityId, assigneeUserId, assignedBy, transaction) {
    const userId = assigneeUserId ? Number(assigneeUserId) : null;

    if (!userId) {
      await EntityAssignment.destroy({
        where: { entityType, entityId },
        transaction,
      });
      return null;
    }

    const assignee = await User.findByPk(userId, { transaction });
    if (!assignee) throw new Error('ASSIGNEE_NOT_FOUND');

    const ownTransaction = !transaction;
    const tx = transaction || await sequelize.transaction();
    try {
      await EntityAssignment.destroy({ where: { entityType, entityId }, transaction: tx });
      await EntityAssignment.create({
        entityType,
        entityId,
        assigneeUserId: userId,
        assignedAt: new Date(),
        assignedBy,
      }, { transaction: tx });
      if (ownTransaction) await tx.commit();
      return this.getForEntity(entityType, entityId);
    } catch (error) {
      if (ownTransaction) await tx.rollback();
      throw error;
    }
  }

  async unassign(entityType, entityId, transaction) {
    const ownTransaction = !transaction;
    const tx = transaction || await sequelize.transaction();
    try {
      const removed = await EntityAssignment.destroy({
        where: { entityType, entityId },
        transaction: tx,
      });
      if (ownTransaction) await tx.commit();
      return removed;
    } catch (error) {
      if (ownTransaction) await tx.rollback();
      throw error;
    }
  }

  async listEntityIdsForUser(entityType, assigneeUserId) {
    const rows = await EntityAssignment.findAll({
      where: { entityType, assigneeUserId },
      attributes: ['entityId'],
    });
    return rows.map((row) => row.entityId);
  }
}

module.exports = new EntityAssignmentService();
