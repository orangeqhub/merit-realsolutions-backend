'use strict';

const { Op } = require('sequelize');
const { CommissionRule, User } = require('../models');
const { SALES_ROLES, ROLES, ROLE_LABELS } = require('../constants/hierarchy');

const RULE_STATUSES = ['ACTIVE', 'INACTIVE', 'SCHEDULED', 'EXPIRED'];
const COMMISSION_TYPES = ['PERCENTAGE', 'FIXED_AMOUNT'];
const eligibleRoles = [...SALES_ROLES, ROLES.CHANNEL_AGENT];
const userInclude = { model: User, as: 'employee', attributes: ['id', 'name', 'employeeCode', 'role'] };
const auditIncludes = [
  { model: User, as: 'creator', attributes: ['id', 'name'] },
  { model: User, as: 'updater', attributes: ['id', 'name'] },
];

function normalizeDate(value) { return value ? String(value).slice(0, 10) : null; }

class CommissionRuleService {
  format(row) {
    const item = row.get ? row.get({ plain: true }) : row;
    return {
      ...item,
      commissionValue: Number(item.commissionValue),
      employee: item.employee || null,
      salesPerson: item.employee?.name || null,
      employeeId: item.employeeId,
      employeeCode: item.employee?.employeeCode || null,
      roleLabel: ROLE_LABELS[item.role] || item.role,
      createdByName: item.creator?.name || null,
      updatedByName: item.updater?.name || null,
    };
  }

  validate(payload) {
    const value = Number(payload.commissionValue);
    if (!payload.employeeId || !payload.commissionType || payload.commissionValue === '' || !Number.isFinite(value) || value < 0) throw new Error('INVALID_COMMISSION_VALUE');
    if (!COMMISSION_TYPES.includes(payload.commissionType)) throw new Error('INVALID_COMMISSION_TYPE');
    if (payload.commissionType === 'PERCENTAGE' && (value < 0.01 || value > 100)) throw new Error('INVALID_PERCENTAGE');
    if (!payload.effectiveFrom) throw new Error('EFFECTIVE_FROM_REQUIRED');
    if (payload.effectiveTo && normalizeDate(payload.effectiveTo) < normalizeDate(payload.effectiveFrom)) throw new Error('INVALID_EFFECTIVE_DATES');
    if (!Number.isInteger(Number(payload.priority)) || Number(payload.priority) < 1) throw new Error('INVALID_PRIORITY');
    if (payload.status && !RULE_STATUSES.includes(payload.status)) throw new Error('INVALID_RULE_STATUS');
  }

  async ensureEmployee(employeeId, role) {
    const employee = await User.findByPk(employeeId);
    if (!employee || !eligibleRoles.includes(employee.role)) throw new Error('INVALID_COMMISSION_EMPLOYEE');
    if (role && role !== employee.role) throw new Error('EMPLOYEE_ROLE_MISMATCH');
    return employee;
  }

  async assertNoActiveOverlap(employeeId, from, to, excludeId) {
    const where = {
      employeeId,
      status: 'ACTIVE',
      effectiveFrom: { [Op.lte]: to || '9999-12-31' },
      [Op.or]: [{ effectiveTo: null }, { effectiveTo: { [Op.gte]: from } }],
    };
    if (excludeId) where.id = { [Op.ne]: excludeId };
    if (await CommissionRule.count({ where })) throw new Error('ACTIVE_RULE_OVERLAP');
  }

  async list(query = {}) {
    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(query.limit) || 10));
    const where = {};
    if (query.role) where.role = query.role;
    if (query.commissionType) where.commissionType = query.commissionType;
    if (query.status) where.status = query.status;
    const employeeWhere = query.search ? { [Op.or]: [
      { name: { [Op.iLike]: `%${query.search}%` } },
      { employeeCode: { [Op.iLike]: `%${query.search}%` } },
    ] } : undefined;
    const { count, rows } = await CommissionRule.findAndCountAll({
      where, include: [{ ...userInclude, required: Boolean(employeeWhere), where: employeeWhere }, ...auditIncludes],
      order: [['effectiveFrom', 'DESC'], ['id', 'DESC']], limit, offset: (page - 1) * limit,
    });
    return { items: rows.map((row) => this.format(row)), pagination: { page, limit, total: count, totalPages: Math.max(1, Math.ceil(count / limit)) } };
  }

  async stats() {
    const rows = await CommissionRule.findAll({ attributes: ['commissionType', 'status'] });
    return rows.reduce((result, row) => {
      result.totalRules += 1;
      if (row.commissionType === 'PERCENTAGE') result.percentageBased += 1;
      if (row.commissionType === 'FIXED_AMOUNT') result.fixedAmount += 1;
      if (row.status === 'ACTIVE') result.activeRules += 1;
      if (row.status === 'INACTIVE') result.inactiveRules += 1;
      return result;
    }, { totalRules: 0, percentageBased: 0, fixedAmount: 0, activeRules: 0, inactiveRules: 0 });
  }

  async create(payload, actorId) {
    this.validate(payload);
    const employee = await this.ensureEmployee(Number(payload.employeeId), payload.role);
    const status = payload.status || 'ACTIVE';
    if (status === 'ACTIVE') await this.assertNoActiveOverlap(employee.id, normalizeDate(payload.effectiveFrom), normalizeDate(payload.effectiveTo));
    const record = await CommissionRule.create({ ...payload, employeeId: employee.id, role: employee.role, commissionValue: Number(payload.commissionValue), priority: Number(payload.priority || 1), status, notes: payload.notes?.trim() || null, createdBy: actorId, updatedBy: actorId });
    return this.format(await CommissionRule.findByPk(record.id, { include: [userInclude, ...auditIncludes] }));
  }

  async update(id, payload, actorId) {
    const record = await CommissionRule.findByPk(id);
    if (!record) throw new Error('COMMISSION_RULE_NOT_FOUND');
    const merged = { ...record.get({ plain: true }), ...payload };
    this.validate(merged);
    const employee = await this.ensureEmployee(Number(merged.employeeId), merged.role);
    if (merged.status === 'ACTIVE') await this.assertNoActiveOverlap(employee.id, normalizeDate(merged.effectiveFrom), normalizeDate(merged.effectiveTo), record.id);
    await record.update({ ...payload, employeeId: employee.id, role: employee.role, commissionValue: Number(merged.commissionValue), priority: Number(merged.priority), notes: merged.notes?.trim() || null, updatedBy: actorId });
    return this.format(await CommissionRule.findByPk(id, { include: [userInclude, ...auditIncludes] }));
  }

  async setStatus(id, status, actorId) {
    if (!RULE_STATUSES.includes(status)) throw new Error('INVALID_RULE_STATUS');
    const record = await CommissionRule.findByPk(id);
    if (!record) throw new Error('COMMISSION_RULE_NOT_FOUND');
    if (status === 'ACTIVE') await this.assertNoActiveOverlap(record.employeeId, normalizeDate(record.effectiveFrom), normalizeDate(record.effectiveTo), record.id);
    await record.update({ status, updatedBy: actorId });
    return this.format(await CommissionRule.findByPk(id, { include: [userInclude, ...auditIncludes] }));
  }

  async remove(id) { const count = await CommissionRule.destroy({ where: { id } }); if (!count) throw new Error('COMMISSION_RULE_NOT_FOUND'); }
}

module.exports = new CommissionRuleService();
