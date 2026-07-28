'use strict';
const { Op } = require('sequelize');
const { Builder, Property, sequelize } = require('../models');
const { CATEGORY_WEBSITE_TYPE_MAP } = require('../constants/property');

function resolveMediaUrl(baseUrl, filePath) {
  if (!filePath) return null;
  if (filePath.startsWith('http://') || filePath.startsWith('https://')) return filePath;
  const path = filePath.startsWith('/') ? filePath : `/${filePath}`;
  if (!baseUrl) return path;
  return `${baseUrl.replace(/\/$/, '')}${path}`;
}

function formatCurrency(value) {
  const amount = Number(value);
  if (Number.isNaN(amount)) return '';
  if (amount >= 10000000) return `₹${(amount / 10000000).toFixed(2).replace(/\.00$/, '')} Cr`;
  if (amount >= 100000) return `₹${(amount / 100000).toFixed(2).replace(/\.00$/, '')} Lakhs`;
  return `₹${amount.toLocaleString('en-IN')}`;
}

class BuilderService {
  parseJsonField(value, fallback) {
    if (value == null || value === '') return fallback;
    if (typeof value === 'object') return value;
    if (typeof value === 'string') {
      try {
        return JSON.parse(value);
      } catch {
        if (fallback === [] && value.includes(',')) {
          return value.split(',').map((s) => s.trim()).filter(Boolean);
        }
        return fallback;
      }
    }
    return fallback;
  }

  normalizeOperatingCities(value) {
    const parsed = this.parseJsonField(value, value);
    if (Array.isArray(parsed)) return parsed.map((c) => String(c).trim()).filter(Boolean);
    if (typeof parsed === 'string' && parsed.trim()) {
      return parsed.split(',').map((c) => c.trim()).filter(Boolean);
    }
    return [];
  }

  mapUploadedFiles(req, body) {
    const mapped = { ...body };
    if (req.files?.logo?.[0]) {
      mapped.logo = `/uploads/builders/${req.files.logo[0].filename}`;
    }
    if (req.files?.coverImage?.[0]) {
      mapped.coverImage = `/uploads/builders/${req.files.coverImage[0].filename}`;
    }
    return mapped;
  }

  sanitizePayload(payload = {}) {
    const data = { ...payload };
    const intFields = [
      'establishedYear',
      'completedProjects',
      'ongoingProjects',
      'upcomingProjects',
    ];
    intFields.forEach((field) => {
      if (data[field] === undefined) return;
      if (data[field] === '' || data[field] === null) {
        data[field] = field === 'establishedYear' ? null : 0;
        return;
      }
      data[field] = Number(data[field]);
    });

    if (data.operatingCities !== undefined) {
      data.operatingCities = this.normalizeOperatingCities(data.operatingCities);
    }

    ['website', 'facebook', 'instagram', 'linkedin', 'youtube'].forEach((field) => {
      if (data[field] === '') data[field] = null;
    });

    return data;
  }

  async generateBuilderCode(transaction) {
    const last = await Builder.findOne({
      attributes: ['builderCode'],
      order: [['id', 'DESC']],
      paranoid: false,
      transaction,
    });
    if (!last) return 'BLD-000001';
    const num = parseInt(last.builderCode.replace('BLD-', ''), 10);
    const next = Number.isNaN(num) ? 1 : num + 1;
    return `BLD-${String(next).padStart(6, '0')}`;
  }

  mapBuilder(record, baseUrl = '', propertyCount = null) {
    const plain = record.get ? record.get({ plain: true }) : record;
    const currentYear = new Date().getFullYear();
    const yearsOfExperience = plain.establishedYear
      ? Math.max(currentYear - Number(plain.establishedYear), 0)
      : null;

    return {
      ...plain,
      logo: resolveMediaUrl(baseUrl, plain.logo),
      coverImage: resolveMediaUrl(baseUrl, plain.coverImage),
      operatingCities: this.normalizeOperatingCities(plain.operatingCities),
      yearsOfExperience,
      propertyCount: propertyCount ?? plain.propertyCount ?? null,
      shortDescription: plain.description
        ? plain.description.slice(0, 160)
        : '',
    };
  }

  mapPropertyListItem(property, baseUrl = '') {
    const plain = property.get ? property.get({ plain: true }) : property;
    return {
      id: plain.id,
      uuid: plain.uuid,
      propertyCode: plain.propertyCode,
      title: plain.propertyTitle,
      category: plain.category,
      city: plain.city,
      state: plain.state,
      price: formatCurrency(plain.price),
      priceValue: Number(plain.price),
      thumbnail: resolveMediaUrl(baseUrl, plain.thumbnail || plain.bannerImage),
      type: CATEGORY_WEBSITE_TYPE_MAP[plain.category] || (plain.category || '').toLowerCase(),
    };
  }

  buildWhereClause(filters = {}) {
    const where = {};

    if (filters.status) where.status = filters.status;
    if (filters.salesPartnershipType) where.salesPartnershipType = filters.salesPartnershipType;

    if (filters.search) {
      const term = `%${filters.search}%`;
      where[Op.or] = [
        { builderName: { [Op.iLike]: term } },
        { builderCode: { [Op.iLike]: term } },
        { description: { [Op.iLike]: term } },
        { about: { [Op.iLike]: term } },
        { contactPerson: { [Op.iLike]: term } },
      ];
    }

    if (filters.city) {
      where.operatingCities = { [Op.contains]: [filters.city] };
    }

    if (filters.establishedYear) {
      where.establishedYear = Number(filters.establishedYear);
    }

    if (filters.projectCount) {
      const range = String(filters.projectCount);
      if (range === '1-10') {
        where.completedProjects = { [Op.between]: [1, 10] };
      } else if (range === '10-25') {
        where.completedProjects = { [Op.between]: [10, 25] };
      } else if (range === '25+') {
        where.completedProjects = { [Op.gte]: 25 };
      }
    }

    return where;
  }

  buildOrder(sort = '') {
    switch (sort) {
      case 'oldest':
        return [['establishedYear', 'ASC'], ['createdAt', 'ASC']];
      case 'name-asc':
        return [['builderName', 'ASC']];
      case 'name-desc':
        return [['builderName', 'DESC']];
      case 'newest':
      default:
        return [['createdAt', 'DESC']];
    }
  }

  async listAdmin(query = {}, baseUrl = '') {
    const page = parseInt(query.page, 10) || 1;
    const pageSize = parseInt(query.pageSize, 10) || 12;
    const offset = (page - 1) * pageSize;
    const where = this.buildWhereClause(query);

    const { count, rows } = await Builder.findAndCountAll({
      where,
      order: this.buildOrder(query.sort),
      limit: pageSize,
      offset,
    });

    return {
      items: rows.map((row) => this.mapBuilder(row, baseUrl)),
      meta: {
        total: count,
        page,
        pageSize,
        totalPages: Math.ceil(count / pageSize) || 1,
      },
    };
  }

  async listWebsite(query = {}, baseUrl = '') {
    const page = parseInt(query.page, 10) || 1;
    const pageSize = parseInt(query.pageSize, 10) || 12;
    const offset = (page - 1) * pageSize;
    const where = this.buildWhereClause({ ...query, status: 'ACTIVE' });

    const { count, rows } = await Builder.findAndCountAll({
      where,
      order: this.buildOrder(query.sort),
      limit: pageSize,
      offset,
    });

    const items = await Promise.all(rows.map(async (row) => {
      const propertyCount = await Property.count({
        where: { builderId: row.id, isPublished: true, status: 'AVAILABLE' },
      });
      return this.mapBuilder(row, baseUrl, propertyCount);
    }));

    return {
      items,
      meta: {
        total: count,
        page,
        pageSize,
        totalPages: Math.ceil(count / pageSize) || 1,
      },
    };
  }

  async search(query = {}, baseUrl = '') {
    return this.listWebsite(query, baseUrl);
  }

  async getById(id, baseUrl = '') {
    const record = await Builder.findByPk(id);
    if (!record) throw new Error('BUILDER_NOT_FOUND');
    const propertyCount = await Property.count({ where: { builderId: id } });
    return this.mapBuilder(record, baseUrl, propertyCount);
  }

  async getWebsiteById(id, baseUrl = '') {
    const record = await Builder.findOne({ where: { id, status: 'ACTIVE' } });
    if (!record) throw new Error('BUILDER_NOT_FOUND');
    const propertyCount = await Property.count({
      where: { builderId: id, isPublished: true },
    });
    return this.mapBuilder(record, baseUrl, propertyCount);
  }

  async getBuilderProperties(id, query = {}, baseUrl = '') {
    const builder = await Builder.findOne({ where: { id, status: 'ACTIVE' } });
    if (!builder) throw new Error('BUILDER_NOT_FOUND');

    const page = parseInt(query.page, 10) || 1;
    const pageSize = parseInt(query.pageSize, 10) || 12;
    const offset = (page - 1) * pageSize;

    const { count, rows } = await Property.findAndCountAll({
      where: {
        builderId: id,
        isPublished: true,
        status: { [Op.ne]: 'INACTIVE' },
      },
      order: [['createdAt', 'DESC']],
      limit: pageSize,
      offset,
    });

    return {
      builder: this.mapBuilder(builder, baseUrl, count),
      items: rows.map((row) => this.mapPropertyListItem(row, baseUrl)),
      meta: {
        total: count,
        page,
        pageSize,
        totalPages: Math.ceil(count / pageSize) || 1,
      },
    };
  }

  async listActiveOptions() {
    const rows = await Builder.findAll({
      where: { status: 'ACTIVE' },
      attributes: ['id', 'builderName', 'builderCode'],
      order: [['builderName', 'ASC']],
    });
    return rows.map((r) => r.get({ plain: true }));
  }

  async listOperatingCities() {
    const rows = await Builder.findAll({
      where: { status: 'ACTIVE' },
      attributes: ['operatingCities'],
    });
    const cities = new Set();
    rows.forEach((row) => {
      this.normalizeOperatingCities(row.operatingCities).forEach((city) => cities.add(city));
    });
    return [...cities].sort();
  }

  async createBuilder(req) {
    const transaction = await sequelize.transaction();
    try {
      const mapped = this.mapUploadedFiles(req, req.body);
      const payload = this.sanitizePayload(mapped);
      const builderCode = await this.generateBuilderCode(transaction);

      const record = await Builder.create({
        ...payload,
        builderCode,
        builderName: payload.builderName,
        status: payload.status || 'ACTIVE',
        createdBy: req.user.id,
        updatedBy: req.user.id,
      }, { transaction });

      await transaction.commit();
      return this.getById(record.id, `${req.protocol}://${req.get('host')}`);
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  }

  async updateBuilder(id, req) {
    const record = await Builder.findByPk(id);
    if (!record) throw new Error('BUILDER_NOT_FOUND');

    const mapped = this.mapUploadedFiles(req, req.body);
    const payload = this.sanitizePayload(mapped);
    delete payload.builderCode;
    delete payload.uuid;

    await record.update({
      ...payload,
      updatedBy: req.user.id,
    });

    return this.getById(record.id, `${req.protocol}://${req.get('host')}`);
  }

  async deleteBuilder(id) {
    const record = await Builder.findByPk(id);
    if (!record) throw new Error('BUILDER_NOT_FOUND');
    await Property.update({ builderId: null }, { where: { builderId: id } });
    await record.destroy();
    return { id: record.id };
  }

  async setStatus(id, status, userId, baseUrl = '') {
    const record = await Builder.findByPk(id);
    if (!record) throw new Error('BUILDER_NOT_FOUND');
    await record.update({ status, updatedBy: userId });
    return this.getById(record.id, baseUrl);
  }
}

module.exports = new BuilderService();
