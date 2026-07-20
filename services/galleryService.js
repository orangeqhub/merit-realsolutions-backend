'use strict';

const {
  Gallery,
  GalleryMedia,
  GalleryCategory,
  sequelize,
} = require('../models');
const { Op } = require('sequelize');
const GALLERY_CATEGORY_SEED = require('../seeds/galleryCategorySeed');

function slugify(value = '') {
  return String(value)
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function resolveMediaUrl(baseUrl, filePath) {
  if (!filePath) return null;
  if (filePath.startsWith('http://') || filePath.startsWith('https://')) return filePath;
  const path = filePath.startsWith('/') ? filePath : `/${filePath}`;
  if (!baseUrl) return path;
  return `${baseUrl.replace(/\/$/, '')}${path}`;
}

class GalleryService {
  async seedCategories() {
    for (const [index, name] of GALLERY_CATEGORY_SEED.entries()) {
      const slug = slugify(name);
      await GalleryCategory.findOrCreate({
        where: { slug },
        defaults: { name, slug, sortOrder: index, isActive: true },
      });
    }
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

  mapUploadedFiles(req, body) {
    const mapped = { ...body };

    if (req.files?.coverImage?.[0]) {
      mapped.coverImage = `/uploads/gallery/${req.files.coverImage[0].filename}`;
    }

    const uploadedImages = (req.files?.galleryImages || []).map(
      (file) => `/uploads/gallery/${file.filename}`
    );
    const uploadedVideos = (req.files?.galleryVideos || []).map(
      (file) => `/uploads/gallery/${file.filename}`
    );

    mapped._uploadedImages = uploadedImages;
    mapped._uploadedVideos = uploadedVideos;

    const existingImages = this.normalizeGalleryImages(mapped.existingImages);
    mapped._existingImages = existingImages;

    const existingVideos = this.parseJsonField(mapped.existingVideos, []);
    mapped._existingVideos = Array.isArray(existingVideos) ? existingVideos : [];

    return mapped;
  }

  async resolveCategory(categoryId, categoryName) {
    if (categoryId) {
      const category = await GalleryCategory.findByPk(Number(categoryId));
      if (!category) throw new Error('GALLERY_CATEGORY_NOT_FOUND');
      return category;
    }

    if (categoryName) {
      const slug = slugify(categoryName);
      let category = await GalleryCategory.findOne({ where: { slug } });
      if (!category) {
        category = await GalleryCategory.create({
          name: categoryName.trim(),
          slug,
          sortOrder: 999,
          isActive: true,
        });
      }
      return category;
    }

    throw new Error('GALLERY_CATEGORY_REQUIRED');
  }

  sanitizePayload(body = {}) {
    const data = { ...body };
    delete data._uploadedImages;
    delete data._uploadedVideos;
    delete data._existingImages;
    delete data._existingVideos;
    delete data.existingImages;
    delete data.existingVideos;
    delete data.mediaItems;
    delete data.removedMediaIds;

    if (data.displayOrder !== undefined && data.displayOrder !== '') {
      data.displayOrder = Number(data.displayOrder);
    } else if (data.displayOrder === '') {
      data.displayOrder = 0;
    }

    return data;
  }

  buildMediaItemsFromPayload(mapped = {}) {
    const items = [];
    let order = 0;

    (mapped._existingImages || []).forEach((url) => {
      if (typeof url === 'string' && url.trim()) {
        items.push({ mediaType: 'IMAGE', imageUrl: url.trim(), videoUrl: null, sortOrder: order++ });
      }
    });

    (mapped._uploadedImages || []).forEach((url) => {
      items.push({ mediaType: 'IMAGE', imageUrl: url, videoUrl: null, sortOrder: order++ });
    });

    (mapped._existingVideos || []).forEach((entry) => {
      const url = typeof entry === 'string' ? entry : entry?.videoUrl;
      if (url) {
        items.push({ mediaType: 'VIDEO', imageUrl: null, videoUrl: url, sortOrder: order++ });
      }
    });

    (mapped._uploadedVideos || []).forEach((url) => {
      items.push({ mediaType: 'VIDEO', imageUrl: null, videoUrl: url, sortOrder: order++ });
    });

    const parsedMedia = this.parseJsonField(mapped.mediaItems, null);
    if (Array.isArray(parsedMedia) && parsedMedia.length) {
      return parsedMedia.map((item, index) => ({
        mediaType: item.mediaType === 'VIDEO' ? 'VIDEO' : 'IMAGE',
        imageUrl: item.imageUrl || null,
        videoUrl: item.videoUrl || null,
        sortOrder: item.sortOrder ?? index,
      }));
    }

    return items;
  }

  async saveMediaItems(galleryId, mediaItems = [], transaction) {
    await GalleryMedia.destroy({ where: { galleryId }, transaction });
    if (!mediaItems.length) return;

    await GalleryMedia.bulkCreate(
      mediaItems.map((item, index) => ({
        galleryId,
        mediaType: item.mediaType,
        imageUrl: item.imageUrl,
        videoUrl: item.videoUrl,
        sortOrder: item.sortOrder ?? index,
      })),
      { transaction }
    );
  }

  mapGalleryResponse(record, baseUrl = '') {
    const plain = record.get ? record.get({ plain: true }) : record;
    const media = (plain.media || []).map((item) => ({
      ...item,
      imageUrl: resolveMediaUrl(baseUrl, item.imageUrl),
      videoUrl: resolveMediaUrl(baseUrl, item.videoUrl),
    }));

    const coverImage = resolveMediaUrl(baseUrl, plain.coverImage)
      || media.find((m) => m.mediaType === 'IMAGE')?.imageUrl
      || null;

    return {
      ...plain,
      coverImage,
      media,
      imageCount: media.filter((m) => m.mediaType === 'IMAGE').length,
      videoCount: media.filter((m) => m.mediaType === 'VIDEO').length,
    };
  }

  async getById(id, baseUrl = '') {
    const record = await Gallery.findByPk(id, {
      include: [
        {
          model: GalleryMedia,
          as: 'media',
          separate: true,
          order: [['sortOrder', 'ASC'], ['id', 'ASC']],
        },
        { model: GalleryCategory, as: 'categoryRef', attributes: ['id', 'name', 'slug'] },
      ],
    });
    if (!record) throw new Error('GALLERY_NOT_FOUND');
    return this.mapGalleryResponse(record, baseUrl);
  }

  async listAdmin(query = {}, baseUrl = '') {
    const page = parseInt(query.page, 10) || 1;
    const pageSize = parseInt(query.pageSize, 10) || 12;
    const offset = (page - 1) * pageSize;
    const where = {};

    if (query.search) {
      const term = `%${query.search}%`;
      where[Op.or] = [
        { title: { [Op.iLike]: term } },
        { category: { [Op.iLike]: term } },
        { description: { [Op.iLike]: term } },
      ];
    }

    if (query.status) where.status = query.status;
    if (query.categoryId) where.categoryId = Number(query.categoryId);
    if (query.category) where.category = query.category;

    const { count, rows } = await Gallery.findAndCountAll({
      where,
      include: [{
        model: GalleryMedia,
        as: 'media',
        separate: true,
        order: [['sortOrder', 'ASC']],
      }],
      order: [['displayOrder', 'ASC'], ['createdAt', 'DESC']],
      limit: pageSize,
      offset,
    });

    return {
      items: rows.map((row) => this.mapGalleryResponse(row, baseUrl)),
      meta: {
        total: count,
        page,
        pageSize,
        totalPages: Math.ceil(count / pageSize) || 1,
      },
    };
  }

  async createGallery(req) {
    const transaction = await sequelize.transaction();
    try {
      const mapped = this.mapUploadedFiles(req, req.body);
      const category = await this.resolveCategory(mapped.categoryId, mapped.category);
      const payload = this.sanitizePayload(mapped);
      const mediaItems = this.buildMediaItemsFromPayload(mapped);

      const coverImage = payload.coverImage
        || mediaItems.find((m) => m.mediaType === 'IMAGE')?.imageUrl
        || null;

      const record = await Gallery.create({
        title: payload.title,
        categoryId: category.id,
        category: category.name,
        description: payload.description || '',
        coverImage,
        status: payload.status || 'DRAFT',
        displayOrder: payload.displayOrder ?? 0,
        createdBy: req.user.id,
        updatedBy: req.user.id,
      }, { transaction });

      await this.saveMediaItems(record.id, mediaItems, transaction);

      if (!payload.coverImage && coverImage) {
        await record.update({ coverImage }, { transaction });
      }

      await transaction.commit();
      return this.getById(record.id, `${req.protocol}://${req.get('host')}`);
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  }

  async updateGallery(id, req) {
    const transaction = await sequelize.transaction();
    try {
      const record = await Gallery.findByPk(id, { transaction });
      if (!record) {
        await transaction.rollback();
        throw new Error('GALLERY_NOT_FOUND');
      }

      const mapped = this.mapUploadedFiles(req, req.body);
      const payload = this.sanitizePayload(mapped);
      let category = null;

      if (mapped.categoryId || mapped.category) {
        category = await this.resolveCategory(mapped.categoryId, mapped.category);
      }

      const hasMediaInput = mapped._uploadedImages?.length
        || mapped._uploadedVideos?.length
        || mapped._existingImages?.length
        || mapped._existingVideos?.length
        || mapped.mediaItems;

      const updateData = {
        ...(payload.title !== undefined ? { title: payload.title } : {}),
        ...(payload.description !== undefined ? { description: payload.description } : {}),
        ...(payload.status !== undefined ? { status: payload.status } : {}),
        ...(payload.displayOrder !== undefined ? { displayOrder: payload.displayOrder } : {}),
        ...(payload.coverImage !== undefined ? { coverImage: payload.coverImage } : {}),
        ...(category ? { categoryId: category.id, category: category.name } : {}),
        updatedBy: req.user.id,
      };

      await record.update(updateData, { transaction });

      if (hasMediaInput) {
        const mediaItems = this.buildMediaItemsFromPayload(mapped);
        await this.saveMediaItems(record.id, mediaItems, transaction);

        if (!updateData.coverImage) {
          const firstImage = mediaItems.find((m) => m.mediaType === 'IMAGE')?.imageUrl;
          if (firstImage) {
            await record.update({ coverImage: firstImage }, { transaction });
          }
        }
      }

      await transaction.commit();
      return this.getById(record.id, `${req.protocol}://${req.get('host')}`);
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  }

  async deleteGallery(id) {
    const record = await Gallery.findByPk(id);
    if (!record) throw new Error('GALLERY_NOT_FOUND');
    await GalleryMedia.destroy({ where: { galleryId: id } });
    await record.destroy();
    return { id: record.id };
  }

  async listCategories() {
    return GalleryCategory.findAll({
      where: { isActive: true },
      order: [['sortOrder', 'ASC'], ['name', 'ASC']],
    });
  }

  async createCategory(name) {
    const trimmed = String(name || '').trim();
    if (!trimmed) throw new Error('GALLERY_CATEGORY_NAME_REQUIRED');
    const slug = slugify(trimmed);
    const existing = await GalleryCategory.findOne({ where: { slug } });
    if (existing) return existing;

    return GalleryCategory.create({
      name: trimmed,
      slug,
      sortOrder: 999,
      isActive: true,
    });
  }

  async listWebsite(query = {}, baseUrl = '') {
    const where = { status: 'PUBLISHED' };
    if (query.category) {
      const slug = slugify(query.category);
      const category = await GalleryCategory.findOne({ where: { slug } });
      if (category) where.categoryId = category.id;
      else where.category = { [Op.iLike]: query.category };
    }

    const rows = await Gallery.findAll({
      where,
      include: [{
        model: GalleryMedia,
        as: 'media',
        separate: true,
        order: [['sortOrder', 'ASC']],
      }],
      order: [['displayOrder', 'ASC'], ['createdAt', 'DESC']],
    });

    return rows.map((row) => this.mapGalleryResponse(row, baseUrl));
  }

  async listWebsiteByCategory(categoryParam, baseUrl = '') {
    return this.listWebsite({ category: categoryParam }, baseUrl);
  }

  async getWebsiteById(id, baseUrl = '') {
    const record = await Gallery.findOne({
      where: { id, status: 'PUBLISHED' },
      include: [{
        model: GalleryMedia,
        as: 'media',
        separate: true,
        order: [['sortOrder', 'ASC'], ['id', 'ASC']],
      }],
    });
    if (!record) throw new Error('GALLERY_NOT_FOUND');
    return this.mapGalleryResponse(record, baseUrl);
  }

  async getPreviewImages(limit = 8, baseUrl = '') {
    const mediaRows = await GalleryMedia.findAll({
      where: { mediaType: 'IMAGE' },
      include: [{
        model: Gallery,
        as: 'gallery',
        where: { status: 'PUBLISHED' },
        attributes: ['id', 'title', 'category', 'uuid', 'coverImage'],
      }],
      order: [['createdAt', 'DESC']],
      limit: Math.min(Number(limit) || 8, 24),
    });

    return mediaRows.map((row) => {
      const plain = row.get({ plain: true });
      return {
        id: plain.id,
        galleryId: plain.galleryId,
        galleryTitle: plain.gallery?.title,
        galleryUuid: plain.gallery?.uuid,
        category: plain.gallery?.category,
        imageUrl: resolveMediaUrl(baseUrl, plain.imageUrl),
      };
    });
  }
}

module.exports = new GalleryService();
