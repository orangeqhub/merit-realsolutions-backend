'use strict';

const { Op } = require('sequelize');

const { Booking, Payment, User } = require('../models');



const ASSIGNEE_ATTRS = ['id', 'name', 'employeeCode', 'role', 'username', 'mobile'];



class BookingRepository {

  async generateBookingNumber(transaction) {

    const year = new Date().getFullYear();

    const prefix = `BKG-${year}`;

    const last = await Booking.findOne({

      where: { bookingNumber: { [Op.like]: `${prefix}%` } },

      order: [['id', 'DESC']],

      transaction

    });



    let next = 1;

    if (last?.bookingNumber) {

      const parsed = parseInt(String(last.bookingNumber).slice(-6), 10);

      if (!Number.isNaN(parsed)) next = parsed + 1;

    }

    return `${prefix}${String(next).padStart(6, '0')}`;

  }



  async generateBookingReference(transaction) {

    const bookingNumber = await this.generateBookingNumber(transaction);

    return `REF-${bookingNumber.replace('BKG-', '')}`;

  }



  async create(data, transaction) {

    const bookingNumber = data.bookingNumber || await this.generateBookingNumber(transaction);

    const bookingReference = data.bookingReference || `REF-${bookingNumber.replace('BKG-', '')}`;

    return Booking.create({ ...data, bookingNumber, bookingReference }, { transaction });

  }



  async findById(id) {

    return Booking.findByPk(id, {

      include: [

        { model: Payment, as: 'payments' },

        { model: User, as: 'assignee', attributes: ASSIGNEE_ATTRS },

      ]

    });

  }



  async findByBookingNumber(bookingNumber) {

    return Booking.findOne({

      where: { bookingNumber },

      include: [

        { model: Payment, as: 'payments' },

        { model: User, as: 'assignee', attributes: ASSIGNEE_ATTRS },

      ]

    });

  }



  async findByUuid(uuid) {

    return Booking.findOne({

      where: { uuid },

      include: [

        { model: Payment, as: 'payments' },

        { model: User, as: 'assignee', attributes: ASSIGNEE_ATTRS },

      ]

    });

  }



  async updateById(id, data, transaction) {

    const record = await Booking.findByPk(id, { transaction });

    if (!record) return null;

    await record.update(data, { transaction });

    return this.findById(id);

  }



  async findOpenByEntityAndMobile(entityType, entityId, mobile) {

    return Booking.findOne({

      where: {

        entityType,

        entityId,

        mobile,

        status: { [Op.in]: ['PAYMENT_PENDING', 'BOOKED', 'RESERVED', 'PARTIALLY_PAID', 'REGISTERED'] }

      },

      order: [['createdAt', 'DESC']]

    });

  }



  async findExpiredBooked(now = new Date()) {
    return Booking.findAll({
      where: {
        status: { [Op.in]: ['BOOKED', 'RESERVED', 'PARTIALLY_PAID'] },
        [Op.or]: [
          { reservationExpiresAt: { [Op.lt]: now } },
          {
            reservationExpiresAt: null,
            expiresAt: { [Op.lt]: now },
          },
        ],
        remainingBalance: { [Op.gt]: 0 },
      },
    });
  }

  async findActiveReservedWithBalance() {
    return Booking.findAll({
      where: {
        status: { [Op.in]: ['RESERVED', 'PARTIALLY_PAID', 'PAYMENT_PENDING'] },
        remainingBalance: { [Op.gt]: 0 },
      },
    });
  }



  async findAndCount(filters = {}) {

    const page = parseInt(filters.page, 10) || 1;

    const pageSize = parseInt(filters.pageSize, 10) || 20;

    const offset = (page - 1) * pageSize;

    const where = {};



    if (filters.status) where.status = filters.status;

    if (filters.entityType) where.entityType = filters.entityType;

    if (filters.entityId) where.entityId = filters.entityId;

    if (filters.assigneeUserId) where.assigneeUserId = filters.assigneeUserId;

    if (filters.search) {

      const term = `%${filters.search}%`;

      where[Op.or] = [

        { bookingNumber: { [Op.iLike]: term } },

        { customerName: { [Op.iLike]: term } },

        { mobile: { [Op.iLike]: term } },

        { email: { [Op.iLike]: term } }

      ];

    }



    const { count, rows } = await Booking.findAndCountAll({

      where,

      include: [

        { model: User, as: 'assignee', attributes: ASSIGNEE_ATTRS },

        { model: Payment, as: 'payments' }

      ],

      limit: pageSize,

      offset,

      order: [['createdAt', 'DESC']],

      distinct: true

    });



    return {

      rows,

      meta: {

        total: count,

        page,

        pageSize,

        totalPages: Math.ceil(count / pageSize) || 1

      }

    };

  }

}



module.exports = new BookingRepository();

