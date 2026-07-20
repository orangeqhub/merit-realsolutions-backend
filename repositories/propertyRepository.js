'use strict';
const { Op } = require('sequelize');
const { Property } = require('../models');

class PropertyRepository {
  async generatePropertyCode(transaction) {
    const lastProperty = await Property.findOne({
      attributes: ['propertyCode'],
      order: [['id', 'DESC']],
      paranoid: false,
      transaction
    });

    if (!lastProperty) {
      return 'PROP-000001';
    }

    const currentNumber = parseInt(lastProperty.propertyCode.replace('PROP-', ''), 10);
    const nextNumber = Number.isNaN(currentNumber) ? 1 : currentNumber + 1;
    return `PROP-${String(nextNumber).padStart(6, '0')}`;
  }

  async create(data, transaction) {
    const propertyCode = await this.generatePropertyCode(transaction);
    return Property.create({ ...data, propertyCode }, { transaction });
  }

  async findById(id) {
    return Property.findByPk(id);
  }

  async findByUuid(uuid) {
    return Property.findOne({ where: { uuid } });
  }

  async updateById(id, data, transaction) {
    const property = await Property.findByPk(id, { transaction });
    if (!property) {
      return null;
    }
    await property.update(data, { transaction });
    return property;
  }

  async softDeleteById(id, transaction) {
    const property = await Property.findByPk(id, { transaction });
    if (!property) {
      return null;
    }
    await property.destroy({ transaction });
    return property;
  }

  buildWhereClause(filters = {}) {
    const where = {};

    if (filters.search) {
      const term = `%${filters.search}%`;
      where[Op.or] = [
        { propertyTitle: { [Op.iLike]: term } },
        { propertyCode: { [Op.iLike]: term } },
        { city: { [Op.iLike]: term } },
        { locality: { [Op.iLike]: term } },
        { district: { [Op.iLike]: term } }
      ];
    }

    if (filters.propertyType) {
      where.propertyType = filters.propertyType;
    }

    if (filters.category) {
      where.category = filters.category;
    }

    if (filters.status) {
      where.status = filters.status;
    }

    if (filters.featuredProperty !== undefined) {
      where.featuredProperty = filters.featuredProperty;
    }

    if (filters.isPublished !== undefined) {
      where.isPublished = filters.isPublished;
    }

    if (filters.city) {
      where.city = { [Op.iLike]: `%${filters.city}%` };
    }

    return where;
  }

  async findAndCount(filters = {}) {
    const page = parseInt(filters.page, 10) || 1;
    const pageSize = parseInt(filters.pageSize, 10) || 12;
    const offset = (page - 1) * pageSize;
    const where = this.buildWhereClause(filters);

    if (filters.ids !== undefined) {
      if (!filters.ids.length) {
        return {
          rows: [],
          meta: {
            total: 0,
            page,
            pageSize,
            totalPages: 1
          }
        };
      }
      where.id = { [Op.in]: filters.ids };
    }

    const order = [['createdAt', 'DESC']];
    if (filters.featuredProperty === true || filters.publicOnly) {
      order.unshift(['featuredProperty', 'DESC']);
    }

    const { count, rows } = await Property.findAndCountAll({
      where,
      limit: pageSize,
      offset,
      order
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

module.exports = new PropertyRepository();
