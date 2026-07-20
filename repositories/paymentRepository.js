'use strict';

const { Op } = require('sequelize');

const { Payment, Booking, User, Property } = require('../models');



class PaymentRepository {

  async create(data, transaction) {

    return Payment.create(data, { transaction });

  }



  async findById(id, options = {}) {

    return Payment.findByPk(id, options);

  }



  async findByPaymentNumber(paymentNumber) {

    return Payment.findOne({ where: { paymentNumber } });

  }



  async findLatestByBookingId(bookingId) {

    return Payment.findOne({

      where: { bookingId },

      order: [['createdAt', 'DESC']]

    });

  }



  async findByBookingId(bookingId, options = {}) {

    return Payment.findAll({

      where: { bookingId },

      order: [['createdAt', 'DESC']],

      ...options,

    });

  }



  async sumApprovedByBookingId(bookingId, transaction) {

    const rows = await Payment.findAll({

      where: {

        bookingId,

        status: { [Op.in]: ['APPROVED', 'SUCCESS'] },

      },

      attributes: ['amount'],

      transaction,

    });

    return rows.reduce((sum, row) => sum + Number(row.amount || 0), 0);

  }



  async findPendingApproval(query = {}) {

    const page = parseInt(query.page, 10) || 1;

    const pageSize = parseInt(query.pageSize || query.limit, 10) || 20;

    const where = { status: 'PENDING_APPROVAL' };



    const { count, rows } = await Payment.findAndCountAll({

      where,

      include: [

        {

          model: Booking,

          as: 'booking',

          include: [

            { model: User, as: 'customer', attributes: ['id', 'name', 'mobile', 'email'] },

            { model: User, as: 'assignee', attributes: ['id', 'name', 'employeeCode', 'role'] },

          ],

        },

        { model: User, as: 'submittedBy', attributes: ['id', 'name', 'mobile', 'email'] },

      ],

      order: [['createdAt', 'ASC']],

      limit: pageSize,

      offset: (page - 1) * pageSize,

    });



    return {

      rows,

      meta: {

        total: count,

        page,

        pageSize,

        totalPages: Math.ceil(count / pageSize) || 1,

      },

    };

  }



  async findByIdWithDetails(id) {

    return Payment.findByPk(id, {

      include: [

        {

          model: Booking,

          as: 'booking',

          include: [

            { model: User, as: 'customer', attributes: ['id', 'name', 'mobile', 'email'] },

            { model: User, as: 'assignee', attributes: ['id', 'name', 'employeeCode', 'role', 'mobile', 'email'] },

          ],

        },

        { model: User, as: 'submittedBy', attributes: ['id', 'name', 'mobile', 'email'] },

        { model: User, as: 'approvedBy', attributes: ['id', 'name'] },

        { model: User, as: 'rejectedBy', attributes: ['id', 'name'] },

      ],

    });

  }



  async updateById(id, data, transaction) {

    const record = await Payment.findByPk(id, { transaction });

    if (!record) return null;

    await record.update(data, { transaction });

    return record;

  }



  async findAllAdmin(query = {}) {
    const page = parseInt(query.page, 10) || 1;
    const pageSize = parseInt(query.pageSize || query.limit, 10) || 20;
    const offset = (page - 1) * pageSize;
    const where = {};

    if (query.status) where.status = query.status;
    if (query.paymentMethod) where.paymentMethod = query.paymentMethod;
    if (query.bookingId) where.bookingId = query.bookingId;
    if (query.receiptsOnly === 'true' || query.receiptsOnly === true) {
      where.status = { [Op.in]: ['APPROVED', 'SUCCESS'] };
      where.receiptNumber = { [Op.ne]: null };
    }

    if (query.fromDate || query.toDate) {
      where.createdAt = {};
      if (query.fromDate) where.createdAt[Op.gte] = new Date(query.fromDate);
      if (query.toDate) where.createdAt[Op.lte] = new Date(query.toDate);
    }

    const bookingWhere = {};
    if (query.search) {
      const term = `%${query.search}%`;
      bookingWhere[Op.or] = [
        { bookingNumber: { [Op.iLike]: term } },
        { customerName: { [Op.iLike]: term } },
        { mobile: { [Op.iLike]: term } },
      ];
    }

    const { count, rows } = await Payment.findAndCountAll({
      where,
      include: [
        {
          model: Booking,
          as: 'booking',
          where: Object.keys(bookingWhere).length ? bookingWhere : undefined,
          required: Object.keys(bookingWhere).length > 0,
          include: [
            { model: User, as: 'customer', attributes: ['id', 'name', 'mobile', 'email'] },
            { model: User, as: 'assignee', attributes: ['id', 'name', 'employeeCode', 'role'] },
          ],
        },
        { model: User, as: 'submittedBy', attributes: ['id', 'name', 'mobile', 'email'] },
        { model: User, as: 'approvedBy', attributes: ['id', 'name'] },
        { model: User, as: 'rejectedBy', attributes: ['id', 'name'] },
      ],
      order: [['createdAt', 'DESC']],
      limit: pageSize,
      offset,
      distinct: true,
    });

    return {
      rows,
      meta: {
        total: count,
        page,
        pageSize,
        totalPages: Math.ceil(count / pageSize) || 1,
      },
    };
  }

  async _nextSequentialNumber(prefix, fieldName, transaction) {
    const rows = await Payment.findAll({
      where: { [fieldName]: { [Op.like]: `${prefix}%` } },
      attributes: [fieldName],
      transaction,
      lock: transaction?.LOCK?.UPDATE,
    });

    let max = 0;
    for (const row of rows) {
      const value = row[fieldName];
      if (!value) continue;
      const parsed = parseInt(String(value).replace(prefix, ''), 10);
      if (!Number.isNaN(parsed) && parsed > max) max = parsed;
    }

    return `${prefix}${String(max + 1).padStart(6, '0')}`;
  }

  async generatePaymentNumber(transaction) {
    return this._nextSequentialNumber('PAY-', 'paymentNumber', transaction);
  }

  async generateReceiptNumber(transaction) {
    return this._nextSequentialNumber('RCP-', 'receiptNumber', transaction);
  }

}



module.exports = new PaymentRepository();

