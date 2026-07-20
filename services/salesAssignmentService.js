'use strict';

const { Op } = require('sequelize');
const {
  sequelize,
  Property,
  User,
  EntityAssignment,
  SalesAreaAssignment,
  SalesPropertyAssignment,
  SalesVentureAssignment,
  PartnerPropertyAssignment,
  PartnerVentureAssignment,
  CompanyVenture,
} = require('../models');
const entityAssignmentService = require('./entityAssignmentService');
const ventureCatalogService = require('./ventureCatalogService');
const appNotificationService = require('./appNotificationService');
const { ROLES, SALES_ROLES } = require('../constants/hierarchy');
const { ASSIGNMENT_SOURCES } = require('../constants/salesAssignment');

const ASSIGNEE_ATTRS = ['id', 'name', 'employeeCode', 'role', 'username', 'mobile'];
const PROPERTY_ATTRS = [
  'id', 'uuid', 'propertyTitle', 'propertyCode', 'state', 'city', 'locality', 'status',
  'price', 'propertyType', 'category', 'totalArea', 'unit', 'thumbnail',
  'bannerImage', 'shortDescription', 'description', 'isPublished',
];

class SalesAssignmentService {
  normalizeLocation(value) {
    return String(value || '').trim().toLowerCase();
  }

  async deactivateActiveAssignments(Model, where, transaction) {
    await Model.update(
      { isActive: false, unassignedAt: new Date() },
      { where: { ...where, isActive: true }, transaction }
    );
  }

  formatPropertyCard(property, source, meta = {}) {
    const plain = property?.get ? property.get({ plain: true }) : property;
    if (!plain) return null;
    return {
      id: plain.id,
      uuid: plain.uuid,
      title: plain.propertyTitle,
      propertyTitle: plain.propertyTitle,
      propertyCode: plain.propertyCode,
      location: [plain.locality, plain.city, plain.state].filter(Boolean).join(', '),
      city: plain.city,
      state: plain.state,
      locality: plain.locality,
      price: plain.price,
      type: plain.propertyType || plain.category,
      area: plain.totalArea ? `${plain.totalArea} ${plain.unit || 'sq.ft'}` : null,
      status: plain.status,
      image: plain.thumbnail || plain.bannerImage || null,
      description: plain.shortDescription || plain.description,
      assignmentSource: source,
      ...meta,
    };
  }

  formatVentureCard(venture, source, meta = {}) {
    const plain = venture?.get ? venture.get({ plain: true }) : venture;
    return {
      id: plain.id || plain.refId,
      refId: plain.refId || plain.ventureRef,
      ventureRef: plain.refId || plain.ventureRef,
      name: plain.name || plain.ventureName,
      ventureName: plain.name || plain.ventureName,
      code: plain.code || plain.ventureCode,
      location: [plain.locality, plain.city, plain.state].filter(Boolean).join(', '),
      state: plain.state,
      city: plain.city,
      locality: plain.locality,
      status: plain.isActive === false ? 'Inactive' : 'Active',
      assignmentSource: source,
      ...meta,
    };
  }

  formatAreaAssignment(row) {
    const plain = row.get ? row.get({ plain: true }) : row;
    return {
      id: plain.id,
      assigneeUserId: plain.assigneeUserId,
      state: plain.state,
      city: plain.city,
      locality: plain.locality,
      assignedAt: plain.assignedAt,
      isActive: plain.isActive,
      notes: plain.notes,
      assignee: plain.assignee || null,
      label: [plain.locality, plain.city, plain.state].filter(Boolean).join(', '),
    };
  }

  async companyPropertyWhere() {
    return { isPublished: true };
  }

  propertyMatchesArea(property, area) {
    if (this.normalizeLocation(property.state) !== this.normalizeLocation(area.state)) return false;
    if (area.city && this.normalizeLocation(property.city) !== this.normalizeLocation(area.city)) return false;
    if (area.locality && this.normalizeLocation(property.locality) !== this.normalizeLocation(area.locality)) {
      return false;
    }
    return true;
  }

  async getActiveAreaAssignments(assigneeUserId) {
    return SalesAreaAssignment.findAll({
      where: { assigneeUserId, isActive: true },
      order: [['assignedAt', 'DESC']],
    });
  }

  async findPropertiesForAreas(areas) {
    if (!areas.length) return [];

    const where = await this.companyPropertyWhere();
    const properties = await Property.findAll({
      where,
      attributes: PROPERTY_ATTRS,
      include: [{
        model: User,
        as: 'creator',
        attributes: ['id', 'role'],
        required: false,
      }],
      order: [['createdAt', 'DESC']],
    });

    return properties.filter((property) => {
      const creatorRole = property.creator?.role;
      if (creatorRole && creatorRole !== ROLES.ADMIN) return false;
      return areas.some((area) => this.propertyMatchesArea(property, area));
    });
  }

  async findVenturesForAreas(areas) {
    if (!areas.length) return [];
    const ventures = await CompanyVenture.findAll({ where: { isActive: true } });
    return ventures.filter((venture) => areas.some((area) => ventureCatalogService.ventureMatchesArea(venture, area)));
  }

  async getDirectPropertyAssignments(assigneeUserId) {
    const userId = Number(assigneeUserId);
    if (!userId) return [];

    const entityRows = await EntityAssignment.findAll({
      where: { entityType: 'PROPERTY', assigneeUserId: userId },
      order: [['assignedAt', 'DESC']],
    });

    const legacyRows = await SalesPropertyAssignment.findAll({
      where: { assigneeUserId: userId, isActive: true },
      order: [['assignedAt', 'DESC']],
    });

    const assignmentMap = new Map();

    entityRows.forEach((row) => {
      const plain = row.get({ plain: true });
      assignmentMap.set(plain.entityId, {
        id: plain.id,
        propertyId: plain.entityId,
        assigneeUserId: plain.assigneeUserId,
        assignedAt: plain.assignedAt,
        assignedBy: plain.assignedBy,
        isActive: true,
        source: 'ENTITY_ASSIGNMENT',
      });
    });

    legacyRows.forEach((row) => {
      const plain = row.get({ plain: true });
      if (!assignmentMap.has(plain.propertyId)) {
        assignmentMap.set(plain.propertyId, {
          ...plain,
          source: 'SALES_PROPERTY_ASSIGNMENT',
        });
      }
    });

    const coveredIds = [...assignmentMap.keys()];
    const orphanProperties = await Property.findAll({
      where: {
        assigneeUserId: userId,
        ...(coveredIds.length ? { id: { [Op.notIn]: coveredIds } } : {}),
      },
      attributes: PROPERTY_ATTRS,
    });

    orphanProperties.forEach((property) => {
      const plain = property.get({ plain: true });
      assignmentMap.set(plain.id, {
        id: null,
        propertyId: plain.id,
        assigneeUserId: userId,
        assignedAt: plain.updatedAt || plain.createdAt,
        isActive: true,
        source: 'PROPERTY_ASSIGNEE',
        property,
      });
    });

    const propertyIds = [...assignmentMap.keys()].filter(Boolean);
    if (!propertyIds.length) {
      console.log('[SalesAssignment] getDirectPropertyAssignments', {
        assigneeUserId: userId,
        assignmentIds: [],
        propertyIds: [],
      });
      return [];
    }

    const properties = await Property.findAll({
      where: { id: propertyIds },
      attributes: PROPERTY_ATTRS,
    });
    const propertyById = new Map(properties.map((property) => [property.id, property]));

    const results = [...assignmentMap.values()]
      .map((assignment) => ({
        ...assignment,
        property: assignment.property || propertyById.get(assignment.propertyId) || null,
      }))
      .filter((row) => row.property);

    console.log('[SalesAssignment] getDirectPropertyAssignments', {
      assigneeUserId: userId,
      assignmentIds: results.map((row) => row.id).filter(Boolean),
      propertyIds: results.map((row) => row.propertyId),
      sources: results.map((row) => row.source),
    });

    return results;
  }

  async notifyPropertyAssigned(propertyId, assigneeUserId, assignedBy, transaction = null) {
    if (!assigneeUserId) return null;

    const property = await Property.findByPk(propertyId, {
      attributes: ['id', 'uuid', 'propertyTitle'],
      transaction,
    });
    if (!property) return null;

    const assignee = await User.findByPk(Number(assigneeUserId), {
      attributes: ['id', 'role'],
      transaction,
    });
    if (!assignee || !SALES_ROLES.includes(assignee.role)) return null;

    return appNotificationService.notify({
      eventType: 'PROPERTY_ASSIGNED',
      recipientUserId: assignee.id,
      recipientRole: assignee.role,
      senderUserId: assignedBy,
      title: 'Property Assigned',
      message: `Property "${property.propertyTitle}" has been assigned to you.`,
      level: 'SUCCESS',
      priority: 'HIGH',
      entityType: 'PROPERTY',
      entityId: propertyId,
      metadata: {
        propertyUuid: property.uuid,
        propertyTitle: property.propertyTitle,
      },
    }, transaction);
  }

  async syncPropertyAssignmentRecord(propertyId, assigneeUserId, assignedBy, transaction = null) {
    const ownTransaction = !transaction;
    const tx = transaction || await sequelize.transaction();

    try {
      await this.deactivateActiveAssignments(SalesPropertyAssignment, { propertyId }, tx);
      await this.deactivateActiveAssignments(PartnerPropertyAssignment, { propertyId }, tx);

      let record = null;
      if (assigneeUserId) {
        const userId = Number(assigneeUserId);
        record = await SalesPropertyAssignment.create({
          propertyId,
          assigneeUserId: userId,
          assignedBy,
          isActive: true,
        }, { transaction: tx });

        await PartnerPropertyAssignment.create({
          propertyId,
          assigneeUserId: userId,
          assignedBy,
          isActive: true,
        }, { transaction: tx });

        await this.notifyPropertyAssigned(propertyId, userId, assignedBy, tx);
      }

      if (ownTransaction) await tx.commit();
      return record;
    } catch (error) {
      if (ownTransaction) await tx.rollback();
      throw error;
    }
  }

  async getDirectVentureAssignments(assigneeUserId) {
    return SalesVentureAssignment.findAll({
      where: { assigneeUserId, isActive: true },
      include: [{ model: User, as: 'assignee', attributes: ASSIGNEE_ATTRS }],
      order: [['assignedAt', 'DESC']],
    });
  }

  async getAssignedInventory(assigneeUserId) {
    console.log('[SalesAssignment] getAssignedInventory', { assigneeUserId: Number(assigneeUserId) });

    const [areas, directProperties, directVentures] = await Promise.all([
      this.getActiveAreaAssignments(assigneeUserId),
      this.getDirectPropertyAssignments(assigneeUserId),
      this.getDirectVentureAssignments(assigneeUserId),
    ]);

    const [areaProperties, areaVentures] = await Promise.all([
      this.findPropertiesForAreas(areas),
      this.findVenturesForAreas(areas),
    ]);

    const directPropertyIds = new Set(
      directProperties.map((row) => row.propertyId).filter(Boolean)
    );
    const directVentureRefs = new Set(
      directVentures.map((row) => row.ventureRef).filter(Boolean)
    );

    const propertyMap = new Map();

    directProperties.forEach((row) => {
      if (!row.property) return;
      propertyMap.set(row.property.id, this.formatPropertyCard(row.property, ASSIGNMENT_SOURCES.DIRECT_PROPERTY, {
        assignmentId: row.id,
        assignedAt: row.assignedAt,
        priority: 1,
      }));
    });

    areaProperties.forEach((property) => {
      if (directPropertyIds.has(property.id) || propertyMap.has(property.id)) return;
      propertyMap.set(property.id, this.formatPropertyCard(property, ASSIGNMENT_SOURCES.AREA, {
        priority: 3,
      }));
    });

    const ventureMap = new Map();

    for (const row of directVentures) {
      const companyVenture = await CompanyVenture.findOne({ where: { refId: row.ventureRef } });
      ventureMap.set(row.ventureRef, this.formatVentureCard({
        refId: row.ventureRef,
        name: row.ventureName,
        code: row.ventureCode,
        state: row.state || companyVenture?.state,
        city: row.city || companyVenture?.city,
        locality: row.locality || companyVenture?.locality,
        isActive: true,
      }, ASSIGNMENT_SOURCES.DIRECT_VENTURE, {
        assignmentId: row.id,
        assignedAt: row.assignedAt,
        priority: 2,
      }));
    }

    areaVentures.forEach((venture) => {
      if (directVentureRefs.has(venture.refId) || ventureMap.has(venture.refId)) return;
      ventureMap.set(venture.refId, this.formatVentureCard(venture, ASSIGNMENT_SOURCES.AREA, {
        priority: 3,
      }));
    });

    console.log('[SalesAssignment] getAssignedInventory result', {
      assigneeUserId: Number(assigneeUserId),
      propertyIds: Array.from(propertyMap.keys()),
      propertyCount: propertyMap.size,
      directPropertyIds: Array.from(directPropertyIds),
    });

    return {
      areas: areas.map((row) => this.formatAreaAssignment(row)),
      properties: Array.from(propertyMap.values()).sort((a, b) => (a.priority || 99) - (b.priority || 99)),
      ventures: Array.from(ventureMap.values()).sort((a, b) => (a.priority || 99) - (b.priority || 99)),
      counts: {
        areas: areas.length,
        properties: propertyMap.size,
        ventures: ventureMap.size,
        directProperties: directPropertyIds.size,
        directVentures: directVentureRefs.size,
        areaProperties: propertyMap.size - directPropertyIds.size,
        areaVentures: ventureMap.size - directVentureRefs.size,
      },
    };
  }

  async assignArea(payload, assignedBy) {
    const { assigneeUserId, state, city, locality, notes } = payload;
    if (!assigneeUserId || !state) throw new Error('INVALID_AREA_ASSIGNMENT');

    const assignee = await User.findByPk(assigneeUserId);
    if (!assignee || !SALES_ROLES.includes(assignee.role)) throw new Error('INVALID_ASSIGNEE');

    const duplicate = await SalesAreaAssignment.findOne({
      where: {
        assigneeUserId,
        state,
        city: city || null,
        locality: locality || null,
        isActive: true,
      },
    });
    if (duplicate) throw new Error('DUPLICATE_AREA_ASSIGNMENT');

    const record = await SalesAreaAssignment.create({
      assigneeUserId,
      state,
      city: city || null,
      locality: locality || null,
      assignedBy,
      notes: notes || null,
      isActive: true,
    });

    await appNotificationService.notify({
      eventType: 'GENERAL',
      recipientUserId: assignee.id,
      recipientRole: assignee.role,
      senderUserId: assignedBy,
      title: 'Area Assigned',
      message: `You have been assigned the area: ${[locality, city, state].filter(Boolean).join(', ')}.`,
      level: 'SUCCESS',
      priority: 'HIGH',
      entityType: 'AREA',
      entityId: record.id,
    });

    return this.formatAreaAssignment(record);
  }

  async listAreaAssignments(query = {}) {
    const page = parseInt(query.page, 10) || 1;
    const pageSize = parseInt(query.pageSize || query.limit, 10) || 20;
    const where = {};
    if (query.assigneeUserId) where.assigneeUserId = Number(query.assigneeUserId);
    if (query.isActive !== undefined) where.isActive = query.isActive === 'true' || query.isActive === true;

    const { count, rows } = await SalesAreaAssignment.findAndCountAll({
      where,
      include: [
        { model: User, as: 'assignee', attributes: ASSIGNEE_ATTRS },
        { model: User, as: 'assigner', attributes: ['id', 'name'] },
      ],
      order: [['assignedAt', 'DESC']],
      limit: pageSize,
      offset: (page - 1) * pageSize,
    });

    return {
      items: rows.map((row) => this.formatAreaAssignment(row)),
      meta: { total: count, page, pageSize, totalPages: Math.ceil(count / pageSize) || 1 },
    };
  }

  async unassignArea(id, actorId) {
    const record = await SalesAreaAssignment.findByPk(id);
    if (!record || !record.isActive) throw new Error('AREA_ASSIGNMENT_NOT_FOUND');
    await record.update({ isActive: false, unassignedAt: new Date() });
    return this.formatAreaAssignment(record);
  }

  async assignProperty(propertyId, { assigneeUserId, notes }, assignedBy) {
    const property = await Property.findByPk(propertyId);
    if (!property) throw new Error('PROPERTY_NOT_FOUND');

    const assignee = await User.findByPk(assigneeUserId);
    if (!assignee || !SALES_ROLES.includes(assignee.role)) throw new Error('INVALID_ASSIGNEE');

    const tx = await sequelize.transaction();
    try {
      await entityAssignmentService.assign('PROPERTY', propertyId, assigneeUserId, assignedBy, tx);
      await property.update({ assigneeUserId }, { transaction: tx });

      if (notes) {
        await this.deactivateActiveAssignments(SalesPropertyAssignment, { propertyId }, tx);
        await this.deactivateActiveAssignments(PartnerPropertyAssignment, { propertyId }, tx);
        await SalesPropertyAssignment.create({
          propertyId,
          assigneeUserId,
          assignedBy,
          notes,
          isActive: true,
        }, { transaction: tx });
        await PartnerPropertyAssignment.create({
          propertyId,
          assigneeUserId,
          assignedBy,
          notes,
          isActive: true,
        }, { transaction: tx });
        await this.notifyPropertyAssigned(propertyId, assigneeUserId, assignedBy, tx);
      } else {
        await this.syncPropertyAssignmentRecord(propertyId, assigneeUserId, assignedBy, tx);
      }

      await tx.commit();
      return this.getPropertyAssignmentHistory(propertyId);
    } catch (error) {
      await tx.rollback();
      throw error;
    }
  }

  async getPropertyAssignmentHistory(propertyId) {
    const rows = await SalesPropertyAssignment.findAll({
      where: { propertyId },
      order: [['assignedAt', 'DESC']],
      include: [{ model: User, as: 'assignee', attributes: ASSIGNEE_ATTRS }],
    });
    const current = rows.find((row) => row.isActive) || null;
    return { current, history: rows };
  }

  async listPropertyAssignments(query = {}) {
    const page = parseInt(query.page, 10) || 1;
    const pageSize = parseInt(query.pageSize, 10) || 20;
    const where = { isActive: true };
    if (query.assigneeUserId) where.assigneeUserId = Number(query.assigneeUserId);

    const { count, rows } = await SalesPropertyAssignment.findAndCountAll({
      where,
      include: [
        { model: Property, as: 'property', attributes: ['id', 'propertyTitle', 'propertyCode', 'city', 'status'] },
        { model: User, as: 'assignee', attributes: ASSIGNEE_ATTRS },
      ],
      order: [['assignedAt', 'DESC']],
      limit: pageSize,
      offset: (page - 1) * pageSize,
    });

    return {
      items: rows,
      meta: { total: count, page, pageSize, totalPages: Math.ceil(count / pageSize) || 1 },
    };
  }

  async assignVenture(payload, assignedBy) {
    const { ventureRef, ventureName, ventureCode, assigneeUserId, notes, state, city, locality } = payload;
    if (!ventureRef || !ventureName || !assigneeUserId) throw new Error('INVALID_VENTURE_ASSIGNMENT');

    const assignee = await User.findByPk(assigneeUserId);
    if (!assignee || !SALES_ROLES.includes(assignee.role)) throw new Error('INVALID_ASSIGNEE');

    const catalogVenture = await CompanyVenture.findOne({ where: { refId: ventureRef } });

    const tx = await sequelize.transaction();
    try {
      await this.deactivateActiveAssignments(SalesVentureAssignment, { ventureRef }, tx);
      await this.deactivateActiveAssignments(PartnerVentureAssignment, { ventureRef }, tx);

      const record = await SalesVentureAssignment.create({
        ventureRef,
        ventureName,
        ventureCode: ventureCode || catalogVenture?.code || null,
        state: state || catalogVenture?.state || null,
        city: city || catalogVenture?.city || null,
        locality: locality || catalogVenture?.locality || null,
        assigneeUserId,
        assignedBy,
        notes: notes || null,
        isActive: true,
      }, { transaction: tx });

      await PartnerVentureAssignment.create({
        ventureRef,
        ventureName,
        ventureCode: ventureCode || catalogVenture?.code || null,
        assigneeUserId,
        assignedBy,
        notes: notes || null,
        isActive: true,
      }, { transaction: tx });

      await appNotificationService.notify({
        eventType: 'VENTURE_ASSIGNED',
        recipientUserId: assigneeUserId,
        recipientRole: assignee.role,
        senderUserId: assignedBy,
        title: 'Venture Assigned',
        message: `Venture "${ventureName}" has been assigned to you.`,
        level: 'SUCCESS',
        priority: 'HIGH',
        entityType: 'VENTURE',
        entityId: record.id,
        metadata: { ventureRef },
      }, tx);

      await tx.commit();
      return record;
    } catch (error) {
      await tx.rollback();
      throw error;
    }
  }

  async listVentureAssignments(query = {}) {
    const where = { isActive: true };
    if (query.assigneeUserId) where.assigneeUserId = Number(query.assigneeUserId);
    if (query.ventureRef) where.ventureRef = query.ventureRef;

    return SalesVentureAssignment.findAll({
      where,
      include: [{ model: User, as: 'assignee', attributes: ASSIGNEE_ATTRS }],
      order: [['assignedAt', 'DESC']],
    });
  }

  async migrateLegacyAssignments() {
    const legacyProperties = await PartnerPropertyAssignment.findAll({ where: { isActive: true } });
    for (const row of legacyProperties) {
      const exists = await SalesPropertyAssignment.findOne({
        where: {
          propertyId: row.propertyId,
          assigneeUserId: row.assigneeUserId,
          isActive: true,
        },
      });
      if (!exists) {
        await SalesPropertyAssignment.create({
          propertyId: row.propertyId,
          assigneeUserId: row.assigneeUserId,
          assignedBy: row.assignedBy,
          assignedAt: row.assignedAt,
          notes: row.notes,
          isActive: true,
        });
      }
    }

    const legacyVentures = await PartnerVentureAssignment.findAll({ where: { isActive: true } });
    for (const row of legacyVentures) {
      const exists = await SalesVentureAssignment.findOne({
        where: {
          ventureRef: row.ventureRef,
          assigneeUserId: row.assigneeUserId,
          isActive: true,
        },
      });
      if (!exists) {
        const catalogVenture = await CompanyVenture.findOne({ where: { refId: row.ventureRef } });
        await SalesVentureAssignment.create({
          ventureRef: row.ventureRef,
          ventureName: row.ventureName,
          ventureCode: row.ventureCode,
          state: catalogVenture?.state || null,
          city: catalogVenture?.city || null,
          locality: catalogVenture?.locality || null,
          assigneeUserId: row.assigneeUserId,
          assignedBy: row.assignedBy,
          assignedAt: row.assignedAt,
          notes: row.notes,
          isActive: true,
        });
      }
    }
  }

  async resolvePropertyAssignee(property) {
    const plain = property?.get ? property.get({ plain: true }) : property;
    if (!plain?.id) return { assigneeUserId: null, source: null, areaLabel: null };

    const directSales = await SalesPropertyAssignment.findOne({
      where: { propertyId: plain.id, isActive: true },
      order: [['assignedAt', 'DESC']],
    });
    if (directSales?.assigneeUserId) {
      return {
        assigneeUserId: directSales.assigneeUserId,
        source: ASSIGNMENT_SOURCES.DIRECT_PROPERTY,
        areaLabel: null,
      };
    }

    if (plain.assigneeUserId) {
      return {
        assigneeUserId: plain.assigneeUserId,
        source: ASSIGNMENT_SOURCES.DIRECT_PROPERTY,
        areaLabel: null,
      };
    }

    const entityAssignment = await entityAssignmentService.getForEntity('PROPERTY', plain.id);
    if (entityAssignment?.assigneeUserId) {
      return {
        assigneeUserId: entityAssignment.assigneeUserId,
        source: ASSIGNMENT_SOURCES.DIRECT_PROPERTY,
        areaLabel: null,
      };
    }

    const directVentureAssignments = await SalesVentureAssignment.findAll({
      where: { isActive: true },
      order: [['assignedAt', 'DESC']],
    });
    for (const ventureRow of directVentureAssignments) {
      const venture = await CompanyVenture.findOne({ where: { refId: ventureRow.ventureRef } });
      if (!venture) continue;
      if (
        this.normalizeLocation(venture.state) === this.normalizeLocation(plain.state)
        && (!venture.city || this.normalizeLocation(venture.city) === this.normalizeLocation(plain.city))
        && (!venture.locality || this.normalizeLocation(venture.locality) === this.normalizeLocation(plain.locality))
      ) {
        return {
          assigneeUserId: ventureRow.assigneeUserId,
          source: ASSIGNMENT_SOURCES.DIRECT_VENTURE,
          areaLabel: [venture.locality, venture.city, venture.state].filter(Boolean).join(', '),
        };
      }
    }

    const areaAssignments = await SalesAreaAssignment.findAll({
      where: { isActive: true },
      order: [['assignedAt', 'DESC']],
    });
    const areaMatch = areaAssignments.find((area) => this.propertyMatchesArea(plain, area));
    if (areaMatch) {
      return {
        assigneeUserId: areaMatch.assigneeUserId,
        source: ASSIGNMENT_SOURCES.AREA,
        areaLabel: [areaMatch.locality, areaMatch.city, areaMatch.state].filter(Boolean).join(', '),
      };
    }

    return { assigneeUserId: null, source: null, areaLabel: null };
  }
}

module.exports = new SalesAssignmentService();
