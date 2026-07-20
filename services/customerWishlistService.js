'use strict';

const { Op } = require('sequelize');
const { CustomerWishlist, Property, sequelize } = require('../models');
const { parsePagination, buildPaginationMeta, parseSort } = require('../utils/customerPortalQuery');
const {
  mapWishlistPropertyStatus,
  wishlistPropertyStatusesForFilter,
  buildWishlistTimeline,
} = require('../utils/customerPortalStatus');

class CustomerWishlistService {
  baseWhere(user) {
    return {
      customerUserId: user.id,
      deletedAt: null,
    };
  }

  propertyInclude(query = {}) {
    const include = {
      model: Property,
      as: 'property',
      attributes: ['id', 'uuid', 'propertyTitle', 'propertyCode', 'city', 'propertyType', 'status', 'price', 'thumbnail', 'locality'],
    };
    const propertyWhere = {};
    if (query.location) {
      propertyWhere.city = { [Op.iLike]: `%${String(query.location).trim()}%` };
    }
    if (query.propertyType) {
      propertyWhere.propertyType = { [Op.iLike]: `%${String(query.propertyType).trim()}%` };
    }
    if (query.status) {
      const statuses = wishlistPropertyStatusesForFilter(query.status);
      if (statuses?.length) propertyWhere.status = { [Op.in]: statuses };
    }
    if (Object.keys(propertyWhere).length) {
      include.where = propertyWhere;
      include.required = true;
    }
    return include;
  }

  toResponse(record) {
    const plain = record.get ? record.get({ plain: true }) : record;
    const property = plain.property || {};
    return {
      id: plain.id,
      uuid: plain.uuid,
      referenceNumber: `WL-${String(plain.id).padStart(6, '0')}`,
      propertyId: plain.propertyId,
      propertyUuid: property.uuid,
      propertyTitle: property.propertyTitle,
      propertyType: property.propertyType,
      location: property.city || property.locality,
      price: property.price,
      thumbnail: property.thumbnail,
      propertyStatus: property.status,
      displayStatus: mapWishlistPropertyStatus(property.status),
      notes: plain.notes,
      canEdit: true,
      canDelete: true,
      createdAt: plain.createdAt,
      updatedAt: plain.updatedAt,
      property,
    };
  }

  async buildStats(where, propertyWhere = {}) {
    const rows = await CustomerWishlist.findAll({
      where,
      include: [{
        model: Property,
        as: 'property',
        attributes: ['status'],
        required: true,
        ...(Object.keys(propertyWhere).length ? { where: propertyWhere } : {}),
      }],
    });
    const stats = {
      total: rows.length,
      available: 0,
      booked: 0,
      sold: 0,
      unavailable: 0,
    };
    rows.forEach((row) => {
      const status = row.property?.status;
      if (status === 'AVAILABLE') stats.available += 1;
      else if (['BOOKED', 'RESERVED'].includes(status)) stats.booked += 1;
      else if (['SOLD', 'REGISTERED'].includes(status)) stats.sold += 1;
      else if (status === 'INACTIVE') stats.unavailable += 1;
    });
    return stats;
  }

  async listForCustomer(user, query = {}) {
    const { page, limit, offset } = parsePagination(query);
    const order = parseSort(query);
    const where = this.baseWhere(user);
    const propertyInclude = this.propertyInclude(query);

    if (query.dateFrom || query.dateTo) {
      where.createdAt = {};
      if (query.dateFrom) where.createdAt[Op.gte] = new Date(query.dateFrom);
      if (query.dateTo) where.createdAt[Op.lte] = new Date(`${query.dateTo}T23:59:59.999Z`);
    }

    const search = String(query.search || '').trim();
    let finalWhere = where;
    if (search) {
      finalWhere = {
        [Op.and]: [
          where,
          {
            [Op.or]: [
              { notes: { [Op.iLike]: `%${search}%` } },
              sequelize.where(sequelize.cast(sequelize.col('CustomerWishlist.id'), 'varchar'), { [Op.iLike]: `%${search.replace(/^WL-/i, '')}%` }),
              { '$property.propertyTitle$': { [Op.iLike]: `%${search}%` } },
              { '$property.city$': { [Op.iLike]: `%${search}%` } },
              { '$property.propertyCode$': { [Op.iLike]: `%${search}%` } },
            ],
          },
        ],
      };
    }

    const [stats, { count, rows }] = await Promise.all([
      this.buildStats(where, propertyInclude.where || {}),
      CustomerWishlist.findAndCountAll({
        where: finalWhere,
        include: [propertyInclude],
        distinct: true,
        order: [['createdAt', order]],
        limit,
        offset,
      }),
    ]);

    return {
      items: rows.map((row) => this.toResponse(row)),
      stats,
      pagination: buildPaginationMeta(count, page, limit),
    };
  }

  async getForCustomer(user, key) {
    const where = this.baseWhere(user);
    if (/^\d+$/.test(String(key))) where.id = Number(key);
    else where.uuid = String(key);

    const record = await CustomerWishlist.findOne({
      where,
      include: [this.propertyInclude()],
    });
    if (!record) return null;
    return {
      ...this.toResponse(record),
      timeline: buildWishlistTimeline(record.get({ plain: true })),
    };
  }

  async addForCustomer(user, propertyUuid, notes = null) {
    const property = await Property.findOne({ where: { uuid: String(propertyUuid) } });
    if (!property) throw new Error('PROPERTY_NOT_FOUND');

    const existing = await CustomerWishlist.findOne({
      where: { customerUserId: user.id, propertyId: property.id },
    });

    if (existing) {
      if (existing.deletedAt) {
        await CustomerWishlist.update(
          { deletedAt: null, notes: notes ?? existing.notes },
          { where: { id: existing.id } }
        );
      }
      return this.getForCustomer(user, existing.id);
    }

    const created = await CustomerWishlist.create({
      customerUserId: user.id,
      propertyId: property.id,
      notes,
    });
    return this.getForCustomer(user, created.id);
  }

  async syncForCustomer(user, propertyUuids = []) {
    const uuids = [...new Set((propertyUuids || []).filter(Boolean))];
    const results = [];
    for (const propertyUuid of uuids) {
      try {
        const item = await this.addForCustomer(user, propertyUuid);
        results.push(item);
      } catch {
        // Ignore invalid property references during sync.
      }
    }
    return { synced: results.length, items: results };
  }

  async updateForCustomer(user, key, data = {}) {
    const record = await this.getRecordForCustomer(user, key);
    if (!record) throw new Error('WISHLIST_NOT_FOUND');

    const payload = {};
    if (data.notes !== undefined) payload.notes = data.notes;
    await CustomerWishlist.update(payload, { where: { id: record.id } });
    return this.getForCustomer(user, record.id);
  }

  async softDeleteForCustomer(user, key) {
    const record = await this.getRecordForCustomer(user, key);
    if (!record) throw new Error('WISHLIST_NOT_FOUND');
    await CustomerWishlist.update({ deletedAt: new Date() }, { where: { id: record.id } });
    return { id: record.id, deleted: true };
  }

  async getRecordForCustomer(user, key) {
    const where = this.baseWhere(user);
    if (/^\d+$/.test(String(key))) where.id = Number(key);
    else where.uuid = String(key);
    return CustomerWishlist.findOne({ where });
  }

  async countForCustomer(user) {
    return CustomerWishlist.count({ where: this.baseWhere(user) });
  }
}

module.exports = new CustomerWishlistService();
