'use strict';

const { Op } = require('sequelize');
const {
  SalesCommissionConfig,
  SalesCommissionTransaction,
  Booking,
  Payment,
  Property,
  User,
} = require('../models');
const { COMMISSION_TYPES, COMMISSION_TRANSACTION_STATUSES } = require('../constants/salesAssignment');
const { ROLES, SALES_ROLES } = require('../constants/hierarchy');
const appNotificationService = require('./appNotificationService');

class SalesCommissionService {
  formatConfig(row) {
    const plain = row.get ? row.get({ plain: true }) : row;
    return {
      id: plain.id,
      userId: plain.userId,
      user: plain.user || null,
      commissionType: plain.commissionType,
      commissionValue: Number(plain.commissionValue),
      effectiveFrom: plain.effectiveFrom,
      effectiveTo: plain.effectiveTo,
      isActive: plain.isActive,
      notes: plain.notes,
      createdAt: plain.createdAt,
    };
  }

  formatTransaction(row) {
    const plain = row.get ? row.get({ plain: true }) : row;
    return {
      id: plain.id,
      userId: plain.userId,
      user: plain.user || null,
      bookingId: plain.bookingId,
      paymentId: plain.paymentId,
      propertyId: plain.propertyId,
      property: plain.property || null,
      booking: plain.booking || null,
      commissionType: plain.commissionType,
      commissionValue: Number(plain.commissionValue),
      baseAmount: Number(plain.baseAmount),
      calculatedAmount: Number(plain.calculatedAmount),
      status: plain.status,
      verifiedAt: plain.verifiedAt,
      createdAt: plain.createdAt,
    };
  }

  calculateAmount(config, baseAmount) {
    const amount = Number(baseAmount) || 0;
    if (config.commissionType === 'PERCENTAGE') {
      return Number(((amount * Number(config.commissionValue)) / 100).toFixed(2));
    }
    return Number(Number(config.commissionValue).toFixed(2));
  }

  async getActiveConfig(userId) {
    return SalesCommissionConfig.findOne({
      where: {
        userId,
        isActive: true,
        effectiveFrom: { [Op.lte]: new Date() },
        [Op.or]: [
          { effectiveTo: null },
          { effectiveTo: { [Op.gte]: new Date() } },
        ],
      },
      order: [['effectiveFrom', 'DESC']],
    });
  }

  async upsertConfig(payload, actorId) {
    const { userId, commissionType, commissionValue, notes, effectiveFrom } = payload;
    if (!userId || !commissionType || commissionValue === undefined) {
      throw new Error('INVALID_COMMISSION_CONFIG');
    }
    if (!COMMISSION_TYPES.includes(commissionType)) throw new Error('INVALID_COMMISSION_TYPE');

    const user = await User.findByPk(userId);
    if (!user || ![...SALES_ROLES, ROLES.CHANNEL_AGENT].includes(user.role)) {
      throw new Error('INVALID_SALES_USER');
    }

    await SalesCommissionConfig.update(
      { isActive: false, effectiveTo: new Date() },
      { where: { userId, isActive: true } }
    );

    const record = await SalesCommissionConfig.create({
      userId,
      commissionType,
      commissionValue,
      notes: notes || null,
      effectiveFrom: effectiveFrom || new Date(),
      isActive: true,
      createdBy: actorId,
    });

    return this.formatConfig(record);
  }

  async listConfigs(query = {}) {
    const where = {};
    if (query.userId) where.userId = Number(query.userId);
    if (query.isActive !== undefined) where.isActive = query.isActive === 'true' || query.isActive === true;

    const rows = await SalesCommissionConfig.findAll({
      where,
      include: [{ model: User, as: 'user', attributes: ['id', 'name', 'employeeCode', 'role'] }],
      order: [['effectiveFrom', 'DESC']],
    });

    return rows.map((row) => this.formatConfig(row));
  }

  async getConfigForUser(userId) {
    const config = await this.getActiveConfig(userId);
    return config ? this.formatConfig(config) : null;
  }

  async generateOnPaymentVerified(payment, booking, verifiedBy = null, transaction = null) {
    if (!payment || !['SUCCESS', 'APPROVED'].includes(payment.status)) return null;
    if (!booking?.assigneeUserId) return null;

    const existing = await SalesCommissionTransaction.findOne({
      where: { paymentId: payment.id },
      transaction,
    });
    if (existing) return this.formatTransaction(existing);

    const config = await this.getActiveConfig(booking.assigneeUserId);
    if (!config) return null;

    const baseAmount = Number(payment.amount) || Number(booking.totalAmount) || 0;
    const calculatedAmount = this.calculateAmount(config, baseAmount);

    const record = await SalesCommissionTransaction.create({
      userId: booking.assigneeUserId,
      bookingId: booking.id,
      paymentId: payment.id,
      propertyId: booking.entityType === 'PROPERTY' ? booking.entityId : null,
      commissionType: config.commissionType,
      commissionValue: config.commissionValue,
      baseAmount,
      calculatedAmount,
      status: 'VERIFIED',
      verifiedAt: new Date(),
      verifiedBy,
    }, { transaction });

    const assignee = await User.findByPk(booking.assigneeUserId, { transaction });
    if (assignee) {
      await appNotificationService.notify({
        eventType: 'PAYMENT_RECEIVED',
        recipientUserId: assignee.id,
        recipientRole: assignee.role,
        title: 'Commission Generated',
        message: `Commission of ₹${calculatedAmount.toLocaleString('en-IN')} has been generated for booking ${booking.bookingNumber}.`,
        level: 'SUCCESS',
        priority: 'HIGH',
        entityType: 'COMMISSION',
        entityId: record.id,
        metadata: { bookingNumber: booking.bookingNumber },
      }, transaction);
    }

    return this.formatTransaction(record);
  }

  async getUserCommissionSummary(userId) {
    const rows = await SalesCommissionTransaction.findAll({
      where: { userId, status: 'VERIFIED' },
    });

    const totalCommission = rows.reduce((sum, row) => sum + Number(row.calculatedAmount), 0);
    const totalRevenue = rows.reduce((sum, row) => sum + Number(row.baseAmount), 0);

    return {
      totalCommission: Number(totalCommission.toFixed(2)),
      totalRevenue: Number(totalRevenue.toFixed(2)),
      transactionCount: rows.length,
    };
  }

  async getCommissionReport(query = {}) {
    const where = { status: 'VERIFIED' };
    if (query.userId) where.userId = Number(query.userId);
    if (query.from || query.to) {
      where.verifiedAt = {};
      if (query.from) where.verifiedAt[Op.gte] = new Date(query.from);
      if (query.to) where.verifiedAt[Op.lte] = new Date(query.to);
    }

    const rows = await SalesCommissionTransaction.findAll({
      where,
      include: [
        { model: User, as: 'user', attributes: ['id', 'name', 'employeeCode', 'role'] },
        { model: Property, as: 'property', attributes: ['id', 'propertyTitle', 'propertyCode'] },
        { model: Booking, as: 'booking', attributes: ['id', 'bookingNumber', 'customerName'] },
      ],
      order: [['verifiedAt', 'DESC']],
    });

    const items = rows.map((row) => this.formatTransaction(row));
    const totals = items.reduce((acc, item) => {
      acc.revenue += item.baseAmount;
      acc.commission += item.calculatedAmount;
      return acc;
    }, { revenue: 0, commission: 0 });

    return {
      items,
      totals: {
        revenue: Number(totals.revenue.toFixed(2)),
        commission: Number(totals.commission.toFixed(2)),
        count: items.length,
      },
    };
  }

  async getRevenueReport(query = {}) {
    return this.getCommissionReport(query);
  }

  async listUserTransactions(userId, query = {}) {
    const page = parseInt(query.page, 10) || 1;
    const limit = parseInt(query.limit || query.pageSize, 10) || 20;

    const { count, rows } = await SalesCommissionTransaction.findAndCountAll({
      where: { userId, status: 'VERIFIED' },
      include: [
        { model: Property, as: 'property', attributes: ['id', 'propertyTitle'] },
        { model: Booking, as: 'booking', attributes: ['id', 'bookingNumber', 'customerName'] },
      ],
      order: [['verifiedAt', 'DESC']],
      limit,
      offset: (page - 1) * limit,
    });

    const summary = await this.getUserCommissionSummary(userId);

    return {
      items: rows.map((row) => this.formatTransaction(row)),
      summary,
      pagination: {
        total: count,
        page,
        limit,
        totalPages: Math.ceil(count / limit) || 1,
      },
    };
  }
}

module.exports = new SalesCommissionService();
