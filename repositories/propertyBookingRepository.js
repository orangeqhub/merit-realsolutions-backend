'use strict';

const { Op } = require('sequelize');

const {

  PropertyBookingRequest,

  Property,

  User,

} = require('../models');



const ASSIGNEE_ATTRS = ['id', 'name', 'employeeCode', 'role', 'username', 'mobile'];



class PropertyBookingRepository {

  async create(data, transaction) {

    return PropertyBookingRequest.create(data, { transaction });

  }



  async findById(id) {

    return PropertyBookingRequest.findByPk(id, {

      include: [

        { model: Property, as: 'property' },

        { model: User, as: 'assignee', attributes: ASSIGNEE_ATTRS },

      ]

    });

  }



  async updateById(id, data, transaction) {

    const record = await PropertyBookingRequest.findByPk(id, { transaction });

    if (!record) return null;

    await record.update(data, { transaction });

    return this.findById(id);

  }



  async findAndCount(filters = {}) {

    const page = parseInt(filters.page, 10) || 1;

    const pageSize = parseInt(filters.pageSize, 10) || 20;

    const offset = (page - 1) * pageSize;

    const where = {};



    if (filters.status) where.status = filters.status;

    if (filters.propertyId) where.propertyId = filters.propertyId;

    if (filters.assigneeUserId) where.assigneeUserId = filters.assigneeUserId;

    if (filters.search) {

      const term = `%${filters.search}%`;

      where[Op.or] = [

        { customerName: { [Op.iLike]: term } },

        { mobile: { [Op.iLike]: term } },

        { email: { [Op.iLike]: term } }

      ];

    }



    const { count, rows } = await PropertyBookingRequest.findAndCountAll({

      where,

      include: [

        { model: Property, as: 'property' },

        { model: User, as: 'assignee', attributes: ASSIGNEE_ATTRS },

      ],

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

        totalPages: Math.ceil(count / pageSize) || 1

      }

    };

  }

}



module.exports = new PropertyBookingRepository();

