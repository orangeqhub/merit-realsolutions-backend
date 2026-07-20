'use strict';

const fs = require('fs');
const path = require('path');
const { Op } = require('sequelize');
const {
  WebsiteAbout,
  WebsiteCompanyHighlight,
  WebsiteStatistic,
  WebsiteTestimonial,
  sequelize,
} = require('../models');
const { CONTENT_STATUSES, TESTIMONIAL_CUSTOMER_TYPES } = require('../constants/websiteContent');

function resolveMediaUrl(baseUrl, filePath) {
  if (!filePath) return null;
  if (filePath.startsWith('http://') || filePath.startsWith('https://')) return filePath;
  const normalized = filePath.startsWith('/') ? filePath : `/${filePath}`;
  if (!baseUrl) return normalized;
  return `${baseUrl.replace(/\/$/, '')}${normalized}`;
}

function formatStatValue(number, suffix = '') {
  return `${number || '0'}${suffix || ''}`;
}

const DEFAULT_ABOUT = {
  smallHeading: 'About Merit Real Solutions',
  mainHeading: 'Your Trusted Real Estate Partner',
  descriptionParagraph1:
    'With over 15 years of distinguished experience in the real estate industry, Merit Real Solutions has established itself as one of the most trusted property consultancies in Andhra Pradesh and Telangana.',
  descriptionParagraph2:
    'Specializing in residential plots, apartments, villas, agricultural lands, and builder projects, we provide end-to-end property solutions backed by rigorous legal verification and transparent transactions.',
  descriptionParagraph3:
    'Our extensive network of builder partnerships, sales team members, and industry connections ensures that every client receives access to verified investment opportunities with maximum returns and minimum risk.',
  experienceNumber: '15',
  experienceSuffix: '+',
  experienceLabel: 'Years of Excellence',
  status: 'ACTIVE',
};

const DEFAULT_HIGHLIGHTS = [
  'DTCP & RERA Verified Properties',
  'End-to-End Legal Documentation',
  'Builder & Developer Partnerships',
  'Pan-AP & Telangana Network',
];

const DEFAULT_STATISTICS = [
  { icon: 'properties', number: '500', suffix: '+', title: 'Properties Sold', displayOrder: 1 },
  { icon: 'clients', number: '1000', suffix: '+', title: 'Happy Clients', displayOrder: 2 },
  { icon: 'team', number: '50', suffix: '+', title: 'Sales Team Members', displayOrder: 3 },
  { icon: 'builders', number: '25', suffix: '+', title: 'Builder Collaborations', displayOrder: 4 },
];

class WebsiteContentService {
  mapAboutUpload(req, body = {}) {
    const mapped = { ...body };
    if (req.files?.companyImage?.[0]) {
      mapped.companyImage = `/uploads/content/about/${req.files.companyImage[0].filename}`;
    }
    return mapped;
  }

  mapTestimonialUpload(req, body = {}) {
    const mapped = { ...body };
    if (req.files?.customerImage?.[0]) {
      mapped.customerImage = `/uploads/content/testimonials/${req.files.customerImage[0].filename}`;
    }
    return mapped;
  }

  formatAbout(record, baseUrl) {
    if (!record) return null;
    const plain = record.get ? record.get({ plain: true }) : record;
    return {
      ...plain,
      companyImage: resolveMediaUrl(baseUrl, plain.companyImage),
      experienceDisplay: `${plain.experienceNumber || ''}${plain.experienceSuffix || ''}`,
    };
  }

  formatHighlight(record) {
    const plain = record.get ? record.get({ plain: true }) : record;
    return plain;
  }

  formatStatistic(record, baseUrl) {
    const plain = record.get ? record.get({ plain: true }) : record;
    return {
      ...plain,
      displayValue: formatStatValue(plain.number, plain.suffix),
    };
  }

  formatTestimonial(record, baseUrl) {
    const plain = record.get ? record.get({ plain: true }) : record;
    return {
      ...plain,
      customerImage: resolveMediaUrl(baseUrl, plain.customerImage),
      location: [plain.city, plain.state].filter(Boolean).join(', '),
      review: plain.testimonial,
      name: plain.customerName,
    };
  }

  buildPagination(query = {}, total, items) {
    const page = parseInt(query.page, 10) || 1;
    const pageSize = Math.min(parseInt(query.pageSize, 10) || 20, 100);
    return {
      items,
      meta: {
        total,
        page,
        pageSize,
        totalPages: Math.ceil(total / pageSize) || 1,
      },
    };
  }

  async ensureDefaults(userId = null) {
    const aboutCount = await WebsiteAbout.count();
    if (!aboutCount) {
      await WebsiteAbout.create({ ...DEFAULT_ABOUT, createdBy: userId, updatedBy: userId });
    }

    const highlightCount = await WebsiteCompanyHighlight.count();
    if (!highlightCount) {
      await WebsiteCompanyHighlight.bulkCreate(
        DEFAULT_HIGHLIGHTS.map((title, index) => ({
          title,
          displayOrder: index + 1,
          status: 'ACTIVE',
          createdBy: userId,
          updatedBy: userId,
        }))
      );
    }

    const statsCount = await WebsiteStatistic.count();
    if (!statsCount) {
      await WebsiteStatistic.bulkCreate(
        DEFAULT_STATISTICS.map((item) => ({
          ...item,
          status: 'ACTIVE',
          websiteVisible: true,
          createdBy: userId,
          updatedBy: userId,
        }))
      );
    }

    const testimonialCount = await WebsiteTestimonial.count();
    if (!testimonialCount) {
      await WebsiteTestimonial.bulkCreate([
        {
          customerName: 'Ravi Kumar',
          city: 'Vijayawada',
          state: 'AP',
          rating: 5,
          customerType: 'INVESTOR',
          testimonial: 'Merit Real Solutions helped us find the perfect plot in Amaravati. Their legal verification process gave us complete peace of mind.',
          displayOrder: 1,
          featured: true,
          status: 'ACTIVE',
          websiteVisible: true,
          createdBy: userId,
          updatedBy: userId,
        },
        {
          customerName: 'Priya Sharma',
          city: 'Hyderabad',
          state: 'Telangana',
          rating: 5,
          customerType: 'BUYER',
          testimonial: 'From site visits to loan assistance, the entire experience was seamless. We purchased our dream apartment in Gachibowli through their builder partnership network.',
          displayOrder: 2,
          featured: true,
          status: 'ACTIVE',
          websiteVisible: true,
          createdBy: userId,
          updatedBy: userId,
        },
        {
          customerName: 'Suresh Reddy',
          city: 'Guntur',
          state: 'AP',
          rating: 5,
          customerType: 'PARTNER',
          testimonial: 'As a channel partner, joining the Merit Real Solutions network transformed my real estate business.',
          displayOrder: 3,
          featured: false,
          status: 'ACTIVE',
          websiteVisible: true,
          createdBy: userId,
          updatedBy: userId,
        },
      ]);
    }
  }

  async getAboutAdmin(baseUrl) {
    await this.ensureDefaults();
    const record = await WebsiteAbout.findOne({ order: [['id', 'ASC']] });
    return this.formatAbout(record, baseUrl);
  }

  async updateAbout(req) {
    await this.ensureDefaults();
    const body = this.mapAboutUpload(req, req.body || {});
    const record = await WebsiteAbout.findOne({ order: [['id', 'ASC']] });
    if (!record) {
      const created = await WebsiteAbout.create({
        ...DEFAULT_ABOUT,
        ...body,
        createdBy: req.user?.id,
        updatedBy: req.user?.id,
      });
      return this.formatAbout(created, `${req.protocol}://${req.get('host')}`);
    }

    if (body.companyImage && record.companyImage && body.companyImage !== record.companyImage) {
      this.deleteStoredFile(record.companyImage);
    }

    await record.update({
      ...body,
      updatedBy: req.user?.id,
    });
    return this.formatAbout(record, `${req.protocol}://${req.get('host')}`);
  }

  async getPublicAbout(baseUrl) {
    await this.ensureDefaults();
    const record = await WebsiteAbout.findOne({
      where: { status: 'ACTIVE' },
      order: [['id', 'ASC']],
    });
    return this.formatAbout(record, baseUrl);
  }

  async listHighlightsAdmin(query = {}) {
    const where = {};
    if (query.status) where.status = query.status;
    if (query.search) where.title = { [Op.iLike]: `%${query.search}%` };

    const page = parseInt(query.page, 10) || 1;
    const pageSize = Math.min(parseInt(query.pageSize, 10) || 50, 100);
    const { count, rows } = await WebsiteCompanyHighlight.findAndCountAll({
      where,
      order: [['displayOrder', 'ASC'], ['id', 'ASC']],
      limit: pageSize,
      offset: (page - 1) * pageSize,
    });
    return this.buildPagination(query, count, rows.map((row) => this.formatHighlight(row)));
  }

  async listPublicHighlights() {
    await this.ensureDefaults();
    const rows = await WebsiteCompanyHighlight.findAll({
      where: { status: 'ACTIVE' },
      order: [['displayOrder', 'ASC'], ['id', 'ASC']],
    });
    return rows.map((row) => this.formatHighlight(row));
  }

  async createHighlight(payload, userId) {
    const maxOrder = await WebsiteCompanyHighlight.max('displayOrder');
    const record = await WebsiteCompanyHighlight.create({
      title: payload.title,
      displayOrder: payload.displayOrder ?? (Number(maxOrder) || 0) + 1,
      status: payload.status || 'ACTIVE',
      createdBy: userId,
      updatedBy: userId,
    });
    return this.formatHighlight(record);
  }

  async updateHighlight(id, payload, userId) {
    const record = await this.findHighlightOrFail(id);
    await record.update({
      ...payload,
      updatedBy: userId,
    });
    return this.formatHighlight(record);
  }

  async deleteHighlight(id) {
    const record = await this.findHighlightOrFail(id);
    await record.destroy();
    return { id: record.id };
  }

  async setHighlightStatus(id, status, userId) {
    const record = await this.findHighlightOrFail(id);
    await record.update({ status, updatedBy: userId });
    return this.formatHighlight(record);
  }

  async reorderHighlights(items = [], userId) {
    await sequelize.transaction(async (transaction) => {
      for (const item of items) {
        await WebsiteCompanyHighlight.update(
          { displayOrder: item.displayOrder, updatedBy: userId },
          { where: { id: item.id }, transaction }
        );
      }
    });
    return this.listPublicHighlights();
  }

  async findHighlightOrFail(id) {
    const record = await WebsiteCompanyHighlight.findByPk(id);
    if (!record) throw new Error('HIGHLIGHT_NOT_FOUND');
    return record;
  }

  async listStatisticsAdmin(query = {}) {
    const where = {};
    if (query.status) where.status = query.status;
    if (query.websiteVisible !== undefined) where.websiteVisible = query.websiteVisible === 'true';
    if (query.search) {
      where[Op.or] = [
        { title: { [Op.iLike]: `%${query.search}%` } },
        { description: { [Op.iLike]: `%${query.search}%` } },
      ];
    }

    const page = parseInt(query.page, 10) || 1;
    const pageSize = Math.min(parseInt(query.pageSize, 10) || 20, 100);
    const { count, rows } = await WebsiteStatistic.findAndCountAll({
      where,
      order: [['displayOrder', 'ASC'], ['id', 'ASC']],
      limit: pageSize,
      offset: (page - 1) * pageSize,
    });
    return this.buildPagination(query, count, rows.map((row) => this.formatStatistic(row)));
  }

  async listPublicStatistics() {
    await this.ensureDefaults();
    const rows = await WebsiteStatistic.findAll({
      where: { status: 'ACTIVE', websiteVisible: true },
      order: [['displayOrder', 'ASC'], ['id', 'ASC']],
    });
    return rows.map((row) => this.formatStatistic(row));
  }

  async getStatisticById(id) {
    const record = await this.findStatisticOrFail(id);
    return this.formatStatistic(record);
  }

  async createStatistic(payload, userId) {
    const maxOrder = await WebsiteStatistic.max('displayOrder');
    const record = await WebsiteStatistic.create({
      icon: payload.icon || null,
      number: payload.number,
      suffix: payload.suffix || '+',
      title: payload.title,
      description: payload.description || null,
      displayOrder: payload.displayOrder ?? (Number(maxOrder) || 0) + 1,
      status: payload.status || 'ACTIVE',
      websiteVisible: payload.websiteVisible !== false,
      createdBy: userId,
      updatedBy: userId,
    });
    return this.formatStatistic(record);
  }

  async updateStatistic(id, payload, userId) {
    const record = await this.findStatisticOrFail(id);
    await record.update({ ...payload, updatedBy: userId });
    return this.formatStatistic(record);
  }

  async deleteStatistic(id) {
    const record = await this.findStatisticOrFail(id);
    await record.destroy();
    return { id: record.id };
  }

  async setStatisticStatus(id, status, userId) {
    const record = await this.findStatisticOrFail(id);
    await record.update({ status, updatedBy: userId });
    return this.formatStatistic(record);
  }

  async findStatisticOrFail(id) {
    const record = await WebsiteStatistic.findByPk(id);
    if (!record) throw new Error('STATISTIC_NOT_FOUND');
    return record;
  }

  async listTestimonialsAdmin(query = {}, baseUrl) {
    const where = {};
    if (query.status) where.status = query.status;
    if (query.featured !== undefined) where.featured = query.featured === 'true';
    if (query.websiteVisible !== undefined) where.websiteVisible = query.websiteVisible === 'true';
    if (query.customerType && TESTIMONIAL_CUSTOMER_TYPES.includes(query.customerType)) {
      where.customerType = query.customerType;
    }
    if (query.search) {
      where[Op.or] = [
        { customerName: { [Op.iLike]: `%${query.search}%` } },
        { city: { [Op.iLike]: `%${query.search}%` } },
        { state: { [Op.iLike]: `%${query.search}%` } },
        { testimonial: { [Op.iLike]: `%${query.search}%` } },
      ];
    }

    const page = parseInt(query.page, 10) || 1;
    const pageSize = Math.min(parseInt(query.pageSize, 10) || 12, 100);
    const { count, rows } = await WebsiteTestimonial.findAndCountAll({
      where,
      order: [['featured', 'DESC'], ['displayOrder', 'ASC'], ['id', 'ASC']],
      limit: pageSize,
      offset: (page - 1) * pageSize,
    });
    return this.buildPagination(
      query,
      count,
      rows.map((row) => this.formatTestimonial(row, baseUrl))
    );
  }

  async listPublicTestimonials(baseUrl) {
    await this.ensureDefaults();
    const rows = await WebsiteTestimonial.findAll({
      where: { status: 'ACTIVE', websiteVisible: true },
      order: [['featured', 'DESC'], ['displayOrder', 'ASC'], ['id', 'ASC']],
    });
    return rows.map((row) => this.formatTestimonial(row, baseUrl));
  }

  async getTestimonialById(id, baseUrl) {
    const record = await this.findTestimonialOrFail(id);
    return this.formatTestimonial(record, baseUrl);
  }

  async createTestimonial(req) {
    const body = this.mapTestimonialUpload(req, req.body || {});
    const maxOrder = await WebsiteTestimonial.max('displayOrder');
    const record = await WebsiteTestimonial.create({
      customerName: body.customerName,
      city: body.city || null,
      state: body.state || null,
      rating: Number(body.rating) || 5,
      customerType: body.customerType || 'BUYER',
      testimonial: body.testimonial,
      propertyPurchased: body.propertyPurchased || null,
      displayOrder: body.displayOrder ? Number(body.displayOrder) : (Number(maxOrder) || 0) + 1,
      featured: body.featured === true || body.featured === 'true',
      status: body.status || 'ACTIVE',
      websiteVisible: body.websiteVisible !== false && body.websiteVisible !== 'false',
      customerImage: body.customerImage || null,
      createdBy: req.user?.id,
      updatedBy: req.user?.id,
    });
    return this.formatTestimonial(record, `${req.protocol}://${req.get('host')}`);
  }

  async updateTestimonial(id, req) {
    const record = await this.findTestimonialOrFail(id);
    const body = this.mapTestimonialUpload(req, req.body || {});

    if (body.customerImage && record.customerImage && body.customerImage !== record.customerImage) {
      this.deleteStoredFile(record.customerImage);
    }

    await record.update({
      customerName: body.customerName ?? record.customerName,
      city: body.city ?? record.city,
      state: body.state ?? record.state,
      rating: body.rating != null ? Number(body.rating) : record.rating,
      customerType: body.customerType ?? record.customerType,
      testimonial: body.testimonial ?? record.testimonial,
      propertyPurchased: body.propertyPurchased ?? record.propertyPurchased,
      displayOrder: body.displayOrder != null ? Number(body.displayOrder) : record.displayOrder,
      featured: body.featured != null ? (body.featured === true || body.featured === 'true') : record.featured,
      status: body.status ?? record.status,
      websiteVisible: body.websiteVisible != null
        ? (body.websiteVisible !== false && body.websiteVisible !== 'false')
        : record.websiteVisible,
      customerImage: body.customerImage ?? record.customerImage,
      updatedBy: req.user?.id,
    });
    return this.formatTestimonial(record, `${req.protocol}://${req.get('host')}`);
  }

  async deleteTestimonial(id) {
    const record = await this.findTestimonialOrFail(id);
    if (record.customerImage) this.deleteStoredFile(record.customerImage);
    await record.destroy();
    return { id: record.id };
  }

  async setTestimonialStatus(id, status, userId, baseUrl) {
    const record = await this.findTestimonialOrFail(id);
    await record.update({ status, updatedBy: userId });
    return this.formatTestimonial(record, baseUrl);
  }

  async findTestimonialOrFail(id) {
    const record = await WebsiteTestimonial.findByPk(id);
    if (!record) throw new Error('TESTIMONIAL_NOT_FOUND');
    return record;
  }

  deleteStoredFile(filePath) {
    if (!filePath || filePath.startsWith('http')) return;
    const absolute = path.resolve(__dirname, '..', filePath.replace(/^\//, ''));
    if (fs.existsSync(absolute)) {
      try {
        fs.unlinkSync(absolute);
      } catch {
        // Non-blocking cleanup.
      }
    }
  }
}

module.exports = new WebsiteContentService();
