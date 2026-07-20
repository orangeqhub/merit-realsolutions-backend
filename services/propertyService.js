'use strict';
const { Op } = require('sequelize');
const {
  Property,
  PropertyType,
  PropertySpecificationMaster,
  PropertyAmenityMaster,
  PropertySpecificationValue,
  PropertyAmenityValue,
  Builder,
  User,
  sequelize,
} = require('../models');
const entityAssignmentService = require('./entityAssignmentService');
const propertyCatalogService = require('./propertyCatalogService');
const salesAssignmentService = require('./salesAssignmentService');
const {
  CATEGORY_WEBSITE_TYPE_MAP,
  PROPERTY_LISTED_BY,
  formatPropertyListedByDisplay,
  formatListedByDetail,
  formatListedByListValue,
  inferPropertyListedBy,
  PROPERTY_LISTED_BY_LABELS,
} = require('../constants/property');
const {
  LISTING_PURPOSES,
  POSSESSION_STATUSES,
  SORT_OPTIONS,
} = require('../constants/marketplace');

function formatCurrency(value) {
  const amount = Number(value);
  if (Number.isNaN(amount)) return '';
  if (amount >= 10000000) {
    return `₹${(amount / 10000000).toFixed(2).replace(/\.00$/, '')} Cr`;
  }
  if (amount >= 100000) {
    return `₹${(amount / 100000).toFixed(2).replace(/\.00$/, '')} Lakhs`;
  }
  return `₹${amount.toLocaleString('en-IN')}`;
}

function formatArea(property) {
  if (!property.totalArea) return '';
  const unit = property.unit || 'Sq.Ft';
  return `${property.totalArea} ${unit}`;
}

function resolveMediaUrl(baseUrl, filePath) {
  if (!filePath) return null;
  if (
    filePath.startsWith('http://') ||
    filePath.startsWith('https://') ||
    filePath.startsWith('data:')
  ) {
    return filePath;
  }
  const path = filePath.startsWith('/') ? filePath : `/${filePath}`;
  if (!baseUrl) return path;
  return `${baseUrl.replace(/\/$/, '')}${path}`;
}

class PropertyService {
  async generatePropertyCode(transaction) {
    const lastProperty = await Property.findOne({
      attributes: ['propertyCode'],
      order: [['id', 'DESC']],
      paranoid: false,
      transaction,
    });

    if (!lastProperty) return 'PROP-000001';

    const currentNumber = parseInt(lastProperty.propertyCode.replace('PROP-', ''), 10);
    const nextNumber = Number.isNaN(currentNumber) ? 1 : currentNumber + 1;
    return `PROP-${String(nextNumber).padStart(6, '0')}`;
  }

  normalizeGalleryImages(value) {
    if (!value) return [];
    if (Array.isArray(value)) return value;
    if (typeof value === 'string') {
      try {
        const parsed = JSON.parse(value);
        return Array.isArray(parsed) ? parsed : [value];
      } catch {
        return [value];
      }
    }
    return [];
  }

  normalizeDocuments(value) {
    if (!value) return [];
    if (Array.isArray(value)) return value;
    if (typeof value === 'string') {
      try {
        const parsed = JSON.parse(value);
        return Array.isArray(parsed) ? parsed : [];
      } catch {
        return [];
      }
    }
    return [];
  }

  parseJsonField(value, fallback) {
    if (value == null || value === '') return fallback;
    if (typeof value === 'object') return value;
    if (typeof value === 'string') {
      try {
        return JSON.parse(value);
      } catch {
        return fallback;
      }
    }
    return fallback;
  }

  extractAssignmentIds(payload = {}) {
    const assigneeUserId = payload.assigneeUserId
      ?? payload.assignedUserId;
    return {
      assigneeUserId: assigneeUserId === '' || assigneeUserId == null
        ? null
        : Number(assigneeUserId),
      hasAssignmentInput:
        Object.prototype.hasOwnProperty.call(payload, 'assigneeUserId')
        || Object.prototype.hasOwnProperty.call(payload, 'assignedUserId'),
    };
  }

  extractSpecificationValues(payload = {}) {
    const raw = payload.specificationValues ?? payload.specifications;
    const parsed = this.parseJsonField(raw, raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((item) => ({
        specificationId: Number(item.specificationId ?? item.id),
        value: String(item.value ?? '').trim(),
      }))
      .filter((item) => item.specificationId && item.value);
  }

  extractAmenityIds(payload = {}) {
    const raw = payload.amenityIds ?? payload.amenities;
    const parsed = this.parseJsonField(raw, raw);
    if (!Array.isArray(parsed)) return [];
    return [...new Set(parsed.map((id) => Number(id)).filter(Boolean))];
  }

  getAssignmentIds(property, assignment = null) {
    if (assignment?.assigneeUserId) {
      return { assigneeUserId: assignment.assigneeUserId };
    }
    const plain = property?.get ? property.get({ plain: true }) : property;
    return { assigneeUserId: plain?.assigneeUserId || null };
  }

  mapAssigneeForResponse(assignee, baseUrl = '') {
    const card = entityAssignmentService.toAssigneeCard(assignee);
    if (!card) return null;
    if (card.profilePhoto) {
      const photo = resolveMediaUrl(baseUrl, card.profilePhoto);
      card.photo = photo;
      card.profilePhoto = photo;
    }
    return card;
  }

  mapUploadedFiles(req, body) {
    const mapped = { ...body };

    if (req.files?.thumbnail?.[0]) {
      mapped.thumbnail = `/uploads/${req.files.thumbnail[0].filename}`;
    }
    if (req.files?.bannerImage?.[0]) {
      mapped.bannerImage = `/uploads/${req.files.bannerImage[0].filename}`;
    }
    if (req.files?.galleryImages?.length) {
      const uploaded = req.files.galleryImages.map((file) => `/uploads/${file.filename}`);
      const existing = this.normalizeGalleryImages(mapped.galleryImages);
      mapped.galleryImages = [...existing, ...uploaded];
    } else if (mapped.galleryImages !== undefined) {
      mapped.galleryImages = this.normalizeGalleryImages(mapped.galleryImages);
    }

    if (req.files?.propertyDocuments?.length) {
      const uploadedDocs = req.files.propertyDocuments.map((file) => ({
        name: file.originalname,
        url: `/uploads/${file.filename}`,
        isPublic: false,
      }));
      const existing = this.normalizeDocuments(mapped.documents);
      mapped.documents = [...existing, ...uploadedDocs];
    } else if (mapped.documents !== undefined) {
      mapped.documents = this.normalizeDocuments(mapped.documents);
    }

    return mapped;
  }

  async resolveTypeFields(payload = {}) {
    const propertyTypeId = payload.propertyTypeId ? Number(payload.propertyTypeId) : null;
    if (!propertyTypeId) {
      return {
        propertyTypeId: payload.propertyTypeId || null,
        category: payload.category || null,
        propertyType: payload.propertyType || null,
      };
    }

    const type = await propertyCatalogService.getTypeById(propertyTypeId);
    if (!type) throw new Error('PROPERTY_TYPE_NOT_FOUND');

    return {
      propertyTypeId: type.id,
      category: type.name,
      propertyType: type.category,
    };
  }

  sanitizePayload(payload = {}) {
    const data = { ...payload };

    delete data.assignedPartnerId;
    delete data.assignedUserId;
    delete data.assigneeUserId;
    delete data.specificationValues;
    delete data.specifications;
    delete data.amenityIds;

    const nullableNumberFields = [
      'pricePerSqFt',
      'totalArea',
      'builtUpArea',
      'bedrooms',
      'bathrooms',
      'parking',
      'latitude',
      'longitude',
      'registrationCharges',
      'maintenanceCharges',
      'propertyTypeId',
      'builderId',
    ];

    nullableNumberFields.forEach((field) => {
      if (data[field] === undefined) return;
      if (data[field] === null || data[field] === '') {
        data[field] = null;
        return;
      }
      data[field] = Number(data[field]);
    });

    if (data.price !== undefined) data.price = Number(data.price);

    if (data.furnishing === '') data.furnishing = null;
    if (data.googleMapsUrl === '') data.googleMapsUrl = null;

    if (data.negotiable !== undefined) data.negotiable = data.negotiable === true || data.negotiable === 'true';
    if (data.isPublished !== undefined) data.isPublished = data.isPublished === true || data.isPublished === 'true';
    if (data.featuredProperty !== undefined) {
      data.featuredProperty = data.featuredProperty === true || data.featuredProperty === 'true';
    }
    if (data.galleryImages !== undefined) {
      data.galleryImages = this.normalizeGalleryImages(data.galleryImages);
    }
    if (data.documents !== undefined) {
      data.documents = this.normalizeDocuments(data.documents);
    }

    if (data.propertyListedBy !== undefined && data.propertyListedBy !== null && data.propertyListedBy !== '') {
      data.propertyListedBy = String(data.propertyListedBy).trim();
    }

    if (data.propertyListedBy && data.propertyListedBy !== PROPERTY_LISTED_BY.BUILDER_DEVELOPER) {
      data.builderId = null;
    } else if (data.builderId === undefined && data.propertyListedBy === PROPERTY_LISTED_BY.BUILDER_DEVELOPER) {
      // Preserve existing builderId on partial updates when omitted.
    } else if (data.builderId === '' || data.builderId === null) {
      data.builderId = null;
    }

    if (data.listedByName !== undefined) {
      const trimmed = data.listedByName == null ? '' : String(data.listedByName).trim();
      data.listedByName = trimmed || null;
    }

    if (data.propertyListedBy === PROPERTY_LISTED_BY.BUILDER_DEVELOPER) {
      data.listedByName = null;
    }

    return data;
  }

  buildListedByMeta(plain, builder = null) {
    const propertyListedBy = inferPropertyListedBy(plain);
    const builderName = builder?.builderName || null;
    const listedByName = plain.listedByName || null;
    const listedByDetail = formatListedByDetail(propertyListedBy, builderName, listedByName);
    return {
      propertyListedBy,
      listedByName,
      listedByLabel: PROPERTY_LISTED_BY_LABELS[propertyListedBy] || propertyListedBy,
      listedByDetail,
      listedByDisplay: formatPropertyListedByDisplay(propertyListedBy, builderName, listedByName),
      listedByListValue: formatListedByListValue(propertyListedBy, builderName, listedByName),
      builderName,
    };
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
        { district: { [Op.iLike]: term } },
        { state: { [Op.iLike]: term } },
      ];
    }

    if (filters.propertyTypeId) {
      where.propertyTypeId = Number(filters.propertyTypeId);
    }

    if (filters.propertyType) {
      where.propertyType = filters.propertyType;
    }

    if (filters.category) {
      where.category = filters.category;
    }

    if (filters.typeName) {
      where['$typeDefinition.name$'] = filters.typeName;
    }

    if (filters.builderId) {
      where.builderId = Number(filters.builderId);
    }

    if (filters.status) {
      where.status = filters.status;
    }

    if (filters.listingPurpose) {
      where.listingPurpose = filters.listingPurpose;
    }

    if (filters.possessionStatus) {
      where.possessionStatus = filters.possessionStatus;
    }

    if (filters.featuredProperty !== undefined) {
      where.featuredProperty = filters.featuredProperty;
    }

    if (filters.isPublished !== undefined) {
      where.isPublished = filters.isPublished;
    }

    if (filters.state) {
      where.state = { [Op.iLike]: filters.state };
    }

    if (filters.district) {
      where.district = { [Op.iLike]: `%${filters.district}%` };
    }

    if (filters.city) {
      where.city = { [Op.iLike]: `%${filters.city}%` };
    }

    if (filters.locality) {
      where.locality = { [Op.iLike]: `%${filters.locality}%` };
    }

    if (filters.minPrice !== undefined) {
      where.price = { ...(where.price || {}), [Op.gte]: Number(filters.minPrice) };
    }

    if (filters.maxPrice !== undefined) {
      where.price = { ...(where.price || {}), [Op.lte]: Number(filters.maxPrice) };
    }

    if (filters.bedrooms !== undefined) {
      where.bedrooms = { [Op.gte]: Number(filters.bedrooms) };
    }

    if (filters.bathrooms !== undefined) {
      where.bathrooms = { [Op.gte]: Number(filters.bathrooms) };
    }

    if (filters.facing) {
      where.facing = { [Op.iLike]: filters.facing };
    }

    if (filters.minPlotSize !== undefined) {
      where.totalArea = { ...(where.totalArea || {}), [Op.gte]: Number(filters.minPlotSize) };
    }

    if (filters.maxPlotSize !== undefined) {
      where.totalArea = { ...(where.totalArea || {}), [Op.lte]: Number(filters.maxPlotSize) };
    }

    if (filters.minBuiltUpArea !== undefined) {
      where.builtUpArea = { ...(where.builtUpArea || {}), [Op.gte]: Number(filters.minBuiltUpArea) };
    }

    if (filters.maxBuiltUpArea !== undefined) {
      where.builtUpArea = { ...(where.builtUpArea || {}), [Op.lte]: Number(filters.maxBuiltUpArea) };
    }

    return where;
  }

  parseBudgetRange(budget) {
    if (!budget || budget === 'all') return {};
    if (budget === '0-50') return { minPrice: 0, maxPrice: 4999999 };
    if (budget === '50-100') return { minPrice: 5000000, maxPrice: 10000000 };
    if (budget === '100-200') return { minPrice: 10000000, maxPrice: 20000000 };
    if (budget === '200+') return { minPrice: 20000000 };
    return {};
  }

  buildSortOrder(sortBy = 'newest') {
    switch (sortBy) {
      case 'price_asc':
        return [['price', 'ASC'], ['createdAt', 'DESC']];
      case 'price_desc':
        return [['price', 'DESC'], ['createdAt', 'DESC']];
      case 'popular':
        return [['featuredProperty', 'DESC'], ['createdAt', 'DESC']];
      case 'latest':
      case 'newest':
      default:
        return [['createdAt', 'DESC']];
    }
  }

  async findPropertyIdsByAmenities(amenityIds = []) {
    const ids = amenityIds.map((id) => Number(id)).filter(Boolean);
    if (!ids.length) return null;

    const rows = await PropertyAmenityValue.findAll({
      attributes: ['propertyId', 'amenityId'],
      where: { amenityId: { [Op.in]: ids } },
      raw: true,
    });

    const counts = rows.reduce((acc, row) => {
      acc[row.propertyId] = (acc[row.propertyId] || 0) + 1;
      return acc;
    }, {});

    return Object.entries(counts)
      .filter(([, count]) => count >= ids.length)
      .map(([propertyId]) => Number(propertyId));
  }

  async findAndCount(filters = {}) {
    const page = parseInt(filters.page, 10) || 1;
    const pageSize = parseInt(filters.pageSize, 10) || 12;
    const offset = (page - 1) * pageSize;
    const where = this.buildWhereClause(filters);

    if (filters.amenityIds?.length) {
      const amenityPropertyIds = await this.findPropertyIdsByAmenities(filters.amenityIds);
      if (!amenityPropertyIds?.length) {
        return {
          rows: [],
          meta: { total: 0, page, pageSize, totalPages: 1 },
        };
      }
      where.id = { [Op.in]: amenityPropertyIds };
    }

    if (filters.ids !== undefined) {
      if (!filters.ids.length) {
        return {
          rows: [],
          meta: { total: 0, page, pageSize, totalPages: 1 },
        };
      }
      where.id = where.id
        ? { [Op.and]: [where.id, { [Op.in]: filters.ids }] }
        : { [Op.in]: filters.ids };
    }

    const order = this.buildSortOrder(filters.sortBy);
    if (filters.featuredProperty === true || filters.publicOnly) {
      if (filters.sortBy !== 'popular') {
        order.unshift(['featuredProperty', 'DESC']);
      }
    }

    const include = [{
      model: PropertyType,
      as: 'typeDefinition',
      attributes: ['id', 'name', 'category'],
      required: Boolean(filters.typeName),
    }];

    const { count, rows } = await Property.findAndCountAll({
      where,
      include,
      limit: pageSize,
      offset,
      order,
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

  async saveSpecificationValues(propertyId, specificationValues = [], transaction) {
    await PropertySpecificationValue.destroy({
      where: { propertyId },
      transaction,
    });

    if (!specificationValues.length) return;

    await PropertySpecificationValue.bulkCreate(
      specificationValues.map((item) => ({
        propertyId,
        specificationId: item.specificationId,
        value: item.value,
      })),
      { transaction }
    );
  }

  async saveAmenityValues(propertyId, amenityIds = [], transaction) {
    await PropertyAmenityValue.destroy({
      where: { propertyId },
      transaction,
    });

    if (!amenityIds.length) return;

    await PropertyAmenityValue.bulkCreate(
      amenityIds.map((amenityId) => ({
        propertyId,
        amenityId,
      })),
      { transaction }
    );
  }

  async loadSpecificationValues(propertyId) {
    const rows = await PropertySpecificationValue.findAll({
      where: { propertyId },
      include: [{
        model: PropertySpecificationMaster,
        as: 'specification',
        attributes: ['id', 'name', 'propertyTypeId'],
      }],
      order: [[{ model: PropertySpecificationMaster, as: 'specification' }, 'sortOrder', 'ASC']],
    });

    return rows.map((row) => {
      const plain = row.get({ plain: true });
      return {
        id: plain.id,
        specificationId: plain.specificationId,
        name: plain.specification?.name || '',
        value: plain.value,
      };
    });
  }

  async loadAmenityValues(propertyId) {
    const rows = await PropertyAmenityValue.findAll({
      where: { propertyId },
      include: [{
        model: PropertyAmenityMaster,
        as: 'amenity',
        attributes: ['id', 'name', 'propertyTypeId'],
      }],
      order: [[{ model: PropertyAmenityMaster, as: 'amenity' }, 'sortOrder', 'ASC']],
    });

    return rows.map((row) => {
      const plain = row.get({ plain: true });
      return {
        id: plain.amenity?.id || plain.amenityId,
        name: plain.amenity?.name || '',
      };
    });
  }

  async enrichWithAssignment(property, baseUrl = '') {
    const plain = property.get ? property.get({ plain: true }) : property;
    let assignment = await entityAssignmentService.getForEntity('PROPERTY', plain.id);
    let assignments = await entityAssignmentService.listForEntity('PROPERTY', plain.id);

    if (!assignment?.assigneeUserId && plain.assigneeUserId) {
      const fallbackUser = await User.findByPk(plain.assigneeUserId);
      if (fallbackUser) {
        assignment = {
          entityType: 'PROPERTY',
          entityId: plain.id,
          assigneeUserId: plain.assigneeUserId,
          assignedAt: plain.updatedAt || plain.createdAt,
          assignedBy: plain.updatedBy || plain.createdBy || null,
          status: 'Active',
          assignee: entityAssignmentService.toAssigneeCard(fallbackUser),
          assignedByUser: null,
        };
        if (!assignments.length) assignments = [assignment];
      }
    }

    const [specifications, amenities] = await Promise.all([
      this.loadSpecificationValues(plain.id),
      this.loadAmenityValues(plain.id),
    ]);

    const assignee = this.mapAssigneeForResponse(assignment?.assignee, baseUrl);
    const normalizedAssignments = assignments.map((item) => ({
      ...item,
      assignee: this.mapAssigneeForResponse(item.assignee, baseUrl),
      assignedByUser: item.assignedByUser
        ? this.mapAssigneeForResponse(item.assignedByUser, baseUrl)
        : item.assignedByUser,
    }));
    const normalizedAssignment = assignment
      ? {
          ...assignment,
          assignee,
          assignedByUser: assignment.assignedByUser
            ? this.mapAssigneeForResponse(assignment.assignedByUser, baseUrl)
            : assignment.assignedByUser,
        }
      : null;

    let builder = null;
    if (plain.builderId) {
      const builderRecord = await Builder.findByPk(plain.builderId);
      if (builderRecord) {
        const b = builderRecord.get({ plain: true });
        builder = {
          ...b,
          logo: resolveMediaUrl(baseUrl, b.logo),
          coverImage: resolveMediaUrl(baseUrl, b.coverImage),
        };
      }
    }

    const documents = this.normalizeDocuments(plain.documents).map((doc) => ({
      ...doc,
      url: resolveMediaUrl(baseUrl, doc.url),
    }));

    return {
      ...plain,
      specifications,
      amenities: amenities.map((item) => item.name).filter(Boolean),
      amenityItems: amenities,
      amenityIds: amenities.map((item) => item.id).filter(Boolean),
      documents,
      thumbnail: resolveMediaUrl(baseUrl, plain.thumbnail),
      bannerImage: resolveMediaUrl(baseUrl, plain.bannerImage),
      galleryImages: (plain.galleryImages || []).map((item) => resolveMediaUrl(baseUrl, item)).filter(Boolean),
      assigneeUserId: normalizedAssignment?.assigneeUserId || plain.assigneeUserId || null,
      assignment: normalizedAssignment,
      assignments: normalizedAssignments,
      assignee,
      assignedUser: assignee,
      builderId: plain.builderId || null,
      builder,
      ...this.buildListedByMeta(plain, builder),
    };
  }

  toWebsiteListItem(property, baseUrl = '', assignmentMeta = {}) {
    const plain = property.get ? property.get({ plain: true }) : property;
    const typeDefinition = plain.typeDefinition || {};
    const typeSlug = (typeDefinition.name || plain.category || '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
    const image = resolveMediaUrl(baseUrl, plain.thumbnail || plain.bannerImage);
    const builderName = plain.builder?.builderName || null;
    const listedByMeta = this.buildListedByMeta(plain, plain.builder || (builderName ? { builderName } : null));

    return {
      id: plain.id,
      uuid: plain.uuid,
      propertyCode: plain.propertyCode,
      title: plain.propertyTitle,
      propertyTitle: plain.propertyTitle,
      type: typeSlug || CATEGORY_WEBSITE_TYPE_MAP[plain.category] || 'property',
      propertyTypeId: plain.propertyTypeId,
      propertyTypeName: typeDefinition.name || plain.category,
      category: plain.category,
      propertyType: plain.propertyType,
      location: [plain.locality, plain.city, plain.state].filter(Boolean).join(', '),
      state: plain.state,
      district: plain.district,
      city: plain.city,
      locality: plain.locality,
      price: formatCurrency(plain.price),
      priceValue: Number(plain.price),
      area: formatArea(plain),
      builtUpArea: plain.builtUpArea ? `${plain.builtUpArea} ${plain.unit || 'Sq.Ft'}` : null,
      areaValue: Number(plain.totalArea || 0),
      bedrooms: plain.bedrooms,
      bathrooms: plain.bathrooms,
      facing: plain.facing,
      listingPurpose: plain.listingPurpose,
      possessionStatus: plain.possessionStatus,
      image,
      thumbnail: resolveMediaUrl(baseUrl, plain.thumbnail),
      bannerImage: resolveMediaUrl(baseUrl, plain.bannerImage),
      featured: plain.featuredProperty,
      shortDescription: plain.shortDescription,
      status: plain.status,
      assignedArea: assignmentMeta.areaLabel || null,
      assignmentSource: assignmentMeta.source || null,
      propertyListedBy: listedByMeta.propertyListedBy,
      listedByLabel: listedByMeta.listedByLabel,
      listedByDetail: listedByMeta.listedByDetail,
      listedByDisplay: listedByMeta.listedByDisplay,
      listedByListValue: listedByMeta.listedByListValue,
      builderName: listedByMeta.builderName,
    };
  }

  toWebsiteDetail(enriched, baseUrl = '') {
    const publicDocuments = (enriched.documents || []).filter((doc) => doc.isPublic);

    return {
      ...enriched,
      thumbnail: resolveMediaUrl(baseUrl, enriched.thumbnail),
      bannerImage: resolveMediaUrl(baseUrl, enriched.bannerImage),
      galleryImages: (enriched.galleryImages || []).map((item) => resolveMediaUrl(baseUrl, item)),
      priceFormatted: formatCurrency(enriched.price),
      areaFormatted: formatArea(enriched),
      websiteType: CATEGORY_WEBSITE_TYPE_MAP[enriched.category] || (enriched.category || '').toLowerCase(),
      assignedUser: enriched.assignedUser,
      publicDocuments,
    };
  }

  async createProperty(req) {
    const transaction = await sequelize.transaction();
    try {
      const rawBody = this.mapUploadedFiles(req, req.body);
      const assignmentInput = this.extractAssignmentIds(rawBody);
      const specificationValues = this.extractSpecificationValues(rawBody);
      const amenityIds = this.extractAmenityIds(rawBody);
      const typeFields = await this.resolveTypeFields(rawBody);
      const payload = this.sanitizePayload({ ...rawBody, ...typeFields });

      const propertyCode = await this.generatePropertyCode(transaction);
      const record = await Property.create({
        ...payload,
        propertyCode,
        assigneeUserId: assignmentInput.hasAssignmentInput ? assignmentInput.assigneeUserId : null,
        status: payload.status || 'AVAILABLE',
        isPublished: payload.isPublished ?? false,
        featuredProperty: payload.featuredProperty ?? false,
        createdBy: req.user.id,
        updatedBy: req.user.id,
      }, { transaction });

      await this.saveSpecificationValues(record.id, specificationValues, transaction);
      await this.saveAmenityValues(record.id, amenityIds, transaction);

      if (assignmentInput.hasAssignmentInput) {
        await entityAssignmentService.assign(
          'PROPERTY',
          record.id,
          assignmentInput.assigneeUserId,
          req.user.id,
          transaction
        );
        await salesAssignmentService.syncPropertyAssignmentRecord(
          record.id,
          assignmentInput.assigneeUserId,
          req.user.id,
          transaction
        );
      }

      await transaction.commit();
      const baseUrl = `${req.protocol}://${req.get('host')}`;
      return this.enrichWithAssignment(record, baseUrl);
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  }

  async updateProperty(id, req) {
    const transaction = await sequelize.transaction();
    try {
      const rawBody = this.mapUploadedFiles(req, req.body);
      const assignmentInput = this.extractAssignmentIds(rawBody);
      const specificationValues = this.extractSpecificationValues(rawBody);
      const amenityIds = this.extractAmenityIds(rawBody);
      const typeFields = rawBody.propertyTypeId
        ? await this.resolveTypeFields(rawBody)
        : {};
      const payload = this.sanitizePayload({ ...rawBody, ...typeFields });
      delete payload.propertyCode;
      delete payload.uuid;

      const record = await Property.findByPk(id, { transaction });
      if (!record) {
        await transaction.rollback();
        throw new Error('PROPERTY_NOT_FOUND');
      }

      await record.update({
        ...payload,
        ...(assignmentInput.hasAssignmentInput
          ? { assigneeUserId: assignmentInput.assigneeUserId }
          : {}),
        updatedBy: req.user.id,
      }, { transaction });

      if (Object.prototype.hasOwnProperty.call(rawBody, 'specificationValues')
        || Object.prototype.hasOwnProperty.call(rawBody, 'specifications')) {
        await this.saveSpecificationValues(record.id, specificationValues, transaction);
      }
      if (Object.prototype.hasOwnProperty.call(rawBody, 'amenityIds')) {
        await this.saveAmenityValues(record.id, amenityIds, transaction);
      }

      if (assignmentInput.hasAssignmentInput) {
        await entityAssignmentService.assign(
          'PROPERTY',
          record.id,
          assignmentInput.assigneeUserId,
          req.user.id,
          transaction
        );
        await salesAssignmentService.syncPropertyAssignmentRecord(
          record.id,
          assignmentInput.assigneeUserId,
          req.user.id,
          transaction
        );
      }

      await transaction.commit();
      const baseUrl = `${req.protocol}://${req.get('host')}`;
      return this.enrichWithAssignment(record, baseUrl);
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  }

  async setAssignment(id, body, userId, baseUrl = '') {
    const record = await Property.findByPk(id);
    if (!record) throw new Error('PROPERTY_NOT_FOUND');

    const assigneeUserId = body.assigneeUserId ?? body.assignedUserId ?? body.assignedPartnerId ?? null;
    const normalizedAssigneeId = assigneeUserId ? Number(assigneeUserId) : null;

    await record.update({
      assigneeUserId: normalizedAssigneeId,
    });

    await entityAssignmentService.assign(
      'PROPERTY',
      record.id,
      normalizedAssigneeId,
      userId
    );
    await salesAssignmentService.syncPropertyAssignmentRecord(
      record.id,
      normalizedAssigneeId,
      userId
    );

    return this.enrichWithAssignment(record, baseUrl);
  }

  async removeAssignment(id, baseUrl = '') {
    const record = await Property.findByPk(id);
    if (!record) throw new Error('PROPERTY_NOT_FOUND');
    await record.update({ assigneeUserId: null });
    await entityAssignmentService.unassign('PROPERTY', record.id);
    await salesAssignmentService.syncPropertyAssignmentRecord(record.id, null, null);
    return this.enrichWithAssignment(record, baseUrl);
  }

  async deleteProperty(id) {
    const record = await Property.findByPk(id);
    if (!record) throw new Error('PROPERTY_NOT_FOUND');
    await record.update({ assigneeUserId: null });
    await entityAssignmentService.unassign('PROPERTY', record.id);
    await salesAssignmentService.syncPropertyAssignmentRecord(record.id, null, null);
    await record.destroy();
    return { id: record.id, uuid: record.uuid };
  }

  async getPropertyById(id, baseUrl = '') {
    const record = await Property.findByPk(id);
    if (!record) throw new Error('PROPERTY_NOT_FOUND');
    return this.enrichWithAssignment(record, baseUrl);
  }

  async listAdminProperties(query = {}, baseUrl = '') {
    const filters = {
      page: query.page,
      pageSize: query.pageSize,
      search: query.search,
      propertyTypeId: query.propertyTypeId ? Number(query.propertyTypeId) : undefined,
      propertyType: query.propertyType,
      category: query.category,
      status: query.status,
      featuredProperty: query.featured === 'true' ? true : query.featured === 'false' ? false : undefined,
      isPublished: query.published === 'true' ? true : query.published === 'false' ? false : undefined,
      city: query.city,
    };

    if (query.assigneeUserId || query.assignedUserId || query.assignedPartnerId) {
      filters.ids = await entityAssignmentService.listEntityIdsForUser(
        'PROPERTY',
        Number(query.assigneeUserId || query.assignedUserId || query.assignedPartnerId)
      );
    }

    const result = await this.findAndCount(filters);
    const items = await Promise.all(result.rows.map((item) => this.enrichWithAssignment(item, baseUrl)));

    return {
      items,
      meta: result.meta,
    };
  }

  buildWebsiteFilters(query = {}) {
    const budget = this.parseBudgetRange(query.budget);
    return {
      page: query.page,
      pageSize: query.pageSize,
      search: query.search,
      category: query.category,
      propertyTypeId: query.propertyTypeId ? Number(query.propertyTypeId) : undefined,
      propertyType: query.propertyType,
      typeName: query.typeName,
      state: query.state,
      district: query.district,
      city: query.city,
      locality: query.locality,
      status: query.status || (query.publicOnly === false ? undefined : 'AVAILABLE'),
      listingPurpose: query.purpose || query.listingPurpose,
      possessionStatus: query.possession,
      bedrooms: query.bedrooms ? Number(query.bedrooms) : undefined,
      bathrooms: query.bathrooms ? Number(query.bathrooms) : undefined,
      facing: query.facing,
      minPrice: query.minPrice !== undefined ? Number(query.minPrice) : budget.minPrice,
      maxPrice: query.maxPrice !== undefined ? Number(query.maxPrice) : budget.maxPrice,
      minPlotSize: query.minPlotSize ? Number(query.minPlotSize) : undefined,
      maxPlotSize: query.maxPlotSize ? Number(query.maxPlotSize) : undefined,
      minBuiltUpArea: query.minBuiltUpArea ? Number(query.minBuiltUpArea) : undefined,
      maxBuiltUpArea: query.maxBuiltUpArea ? Number(query.maxBuiltUpArea) : undefined,
      amenityIds: query.amenityIds
        ? String(query.amenityIds).split(',').map((id) => Number(id)).filter(Boolean)
        : undefined,
      sortBy: query.sortBy || query.sort || 'newest',
      featuredProperty: query.featured === 'true' ? true : undefined,
      isPublished: query.published === 'false' ? false : true,
      publicOnly: query.publicOnly !== 'false',
    };
  }

  async listWebsiteProperties(query = {}, baseUrl = '') {
    const filters = this.buildWebsiteFilters(query);
    if (filters.publicOnly) {
      filters.status = filters.status || 'AVAILABLE';
      filters.isPublished = true;
    }

    if (query.type && query.type !== 'all') {
      const types = await propertyCatalogService.listTypes();
      const match = types.find((row) => {
        const slug = String(row.name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
        return slug === query.type || String(row.id) === String(query.type);
      });
      if (match) filters.propertyTypeId = match.id;
    }

    const result = await this.findAndCount(filters);
    const builderIds = [...new Set(result.rows.map((row) => row.builderId).filter(Boolean))];
    const builderRows = builderIds.length
      ? await Builder.findAll({ where: { id: builderIds }, attributes: ['id', 'builderName', 'builderCode'] })
      : [];
    const builderMap = new Map(builderRows.map((row) => [row.id, row.get({ plain: true })]));

    const items = await Promise.all(result.rows.map(async (item) => {
      const assignment = await salesAssignmentService.resolvePropertyAssignee(item);
      const plain = item.get({ plain: true });
      if (plain.builderId && builderMap.has(plain.builderId)) {
        plain.builder = builderMap.get(plain.builderId);
      }
      return this.toWebsiteListItem(plain, baseUrl, assignment);
    }));

    return {
      items,
      meta: result.meta,
    };
  }

  async getWebsiteFilterOptions() {
    const publishedWhere = { isPublished: true, status: 'AVAILABLE' };
    const [types, states, districts, cities, localities, amenities] = await Promise.all([
      propertyCatalogService.listTypes(),
      Property.findAll({
        where: publishedWhere,
        attributes: [[sequelize.fn('DISTINCT', sequelize.col('state')), 'state']],
        raw: true,
      }),
      Property.findAll({
        where: publishedWhere,
        attributes: [[sequelize.fn('DISTINCT', sequelize.col('district')), 'district']],
        raw: true,
      }),
      Property.findAll({
        where: publishedWhere,
        attributes: [[sequelize.fn('DISTINCT', sequelize.col('city')), 'city']],
        raw: true,
      }),
      Property.findAll({
        where: publishedWhere,
        attributes: [[sequelize.fn('DISTINCT', sequelize.col('locality')), 'locality']],
        raw: true,
      }),
      PropertyAmenityMaster.findAll({
        attributes: ['id', 'name', 'propertyTypeId'],
        order: [['name', 'ASC']],
      }),
    ]);

    return {
      propertyTypes: types.map((row) => {
        const plain = row.get ? row.get({ plain: true }) : row;
        return {
          id: plain.id,
          name: plain.name,
          category: plain.category,
          slug: String(plain.name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''),
        };
      }),
      states: states.map((row) => row.state).filter(Boolean).sort(),
      districts: districts.map((row) => row.district).filter(Boolean).sort(),
      cities: cities.map((row) => row.city).filter(Boolean).sort(),
      localities: localities.map((row) => row.locality).filter(Boolean).sort(),
      statuses: Property.STATUSES,
      purposes: LISTING_PURPOSES,
      possessionStatuses: POSSESSION_STATUSES,
      sortOptions: SORT_OPTIONS,
      budgetRanges: [
        { value: 'all', label: 'Any Budget' },
        { value: '0-50', label: 'Under ₹50 Lakhs' },
        { value: '50-100', label: '₹50L – ₹1 Cr' },
        { value: '100-200', label: '₹1 Cr – ₹2 Cr' },
        { value: '200+', label: 'Above ₹2 Cr' },
      ],
      amenities: amenities.map((row) => {
        const plain = row.get ? row.get({ plain: true }) : row;
        return { id: plain.id, name: plain.name, propertyTypeId: plain.propertyTypeId };
      }),
    };
  }

  async getWebsitePropertyByUuid(uuid, baseUrl = '') {
    const record = await Property.findOne({ where: { uuid } });
    if (!record || !record.isPublished || record.status === 'INACTIVE') {
      throw new Error('PROPERTY_NOT_FOUND');
    }
    const enriched = await this.enrichWithAssignment(record, baseUrl);
    return this.toWebsiteDetail(enriched, baseUrl);
  }
}

module.exports = new PropertyService();
