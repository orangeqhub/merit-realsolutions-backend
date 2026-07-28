'use strict';

/**
 * Plot Module API service — CRUD + related reads/writes.
 * Lifecycle changes delegate to plotLifecycleEngine.
 */

const { Op } = require('sequelize');
const {
  sequelize,
  PlotInventoryPlot,
  PlotStatusHistory,
  PlotTimelineEvent,
  PlotPriceHistory,
  PlotOwnershipRecord,
  PlotDocument,
  PlotNote,
  PlotLayoutConfiguration,
} = require('../../models');
const plotLifecycleEngine = require('./plotLifecycleEngine');
const {
  validateCreatePlot,
  validateUpdatePlot,
  validateLifecycleChange,
  validateNoteCreate,
  validateDocumentCreate,
  validateOwnershipCreate,
  validatePriceHistoryCreate,
} = require('./plotApiValidation');
const {
  mapLegacyStatusToLifecycle,
  mapLegacyStatusToBookingState,
  defaultPlotModuleFields,
  normalizeLifecycleStatus,
  readPlotModuleFields,
  isValidLifecycleStatus,
} = require('../../utils/plotDomainHelpers');
const { LEGACY_PLOT_STATUSES } = require('../../constants/plot');

function notFound(identifier) {
  const error = new Error(`Plot not found: ${identifier}`);
  error.status = 404;
  error.code = 'PLOT_NOT_FOUND';
  return error;
}

function conflict(message, code = 'PLOT_CONFLICT') {
  const error = new Error(message);
  error.status = 409;
  error.code = code;
  return error;
}

async function nextPlotRef(transaction) {
  const latest = await PlotInventoryPlot.findOne({
    attributes: ['plotRef'],
    order: [['id', 'DESC']],
    transaction,
  });
  let next = 100001;
  if (latest?.plotRef) {
    const match = String(latest.plotRef).match(/(\d+)$/);
    if (match) next = Number(match[1]) + 1;
  }
  return `PLT-${String(next).padStart(6, '0')}`;
}

function toDto(plot) {
  if (!plot) return null;
  const plain = typeof plot.get === 'function' ? plot.get({ plain: true }) : plot;
  const moduleFields = readPlotModuleFields(plain);
  return {
    id: plain.id,
    uuid: plain.uuid,
    plotRef: plain.plotRef,
    plotNumber: plain.plotNumber,
    unitCode: plain.unitCode,
    displayName: plain.displayName || plain.plotNumber,
    layoutRef: plain.layoutRef,
    layoutId: plain.layoutRef,
    layoutName: plain.layoutName,
    ventureRef: plain.ventureRef,
    ventureId: plain.ventureRef,
    ventureName: plain.ventureName,
    propertyType: moduleFields.propertyType,
    propertySubtype: plain.propertySubtype,
    customTypeLabel: plain.customTypeLabel,
    areaSqYards: plain.areaSqYards != null ? Number(plain.areaSqYards) : null,
    ratePerSqYard: plain.ratePerSqYard != null ? Number(plain.ratePerSqYard) : null,
    totalPrice: plain.totalPrice != null ? Number(plain.totalPrice) : null,
    area: moduleFields.area,
    areaUnit: moduleFields.areaUnit,
    length: plain.length != null ? Number(plain.length) : null,
    width: plain.width != null ? Number(plain.width) : null,
    front: plain.front != null ? Number(plain.front) : null,
    back: plain.back != null ? Number(plain.back) : null,
    left: plain.left != null ? Number(plain.left) : null,
    right: plain.right != null ? Number(plain.right) : null,
    roadWidth: plain.roadWidth != null ? Number(plain.roadWidth) : null,
    facing: plain.facing,
    shapeType: moduleFields.shapeType,
    polygonPoints: plain.polygonPoints || [],
    latitude: plain.latitude != null ? Number(plain.latitude) : null,
    longitude: plain.longitude != null ? Number(plain.longitude) : null,
    basePrice: plain.basePrice != null ? Number(plain.basePrice) : null,
    launchPrice: plain.launchPrice != null ? Number(plain.launchPrice) : null,
    currentPrice: moduleFields.currentPrice,
    offerPrice: plain.offerPrice != null ? Number(plain.offerPrice) : null,
    negotiatedPrice: plain.negotiatedPrice != null ? Number(plain.negotiatedPrice) : null,
    finalSalePrice: plain.finalSalePrice != null ? Number(plain.finalSalePrice) : null,
    estimatedTaxes: plain.estimatedTaxes != null ? Number(plain.estimatedTaxes) : null,
    estimatedRegistrationCharges: plain.estimatedRegistrationCharges != null
      ? Number(plain.estimatedRegistrationCharges)
      : null,
    status: plain.status,
    lifecycleStatus: moduleFields.lifecycleStatus,
    bookingState: moduleFields.bookingState,
    ownershipType: moduleFields.ownershipType,
    currentOwnerRef: plain.currentOwnerRef,
    isCorner: moduleFields.isCorner,
    isPremium: moduleFields.isPremium,
    isBlocked: moduleFields.isBlocked,
    isLitigation: moduleFields.isLitigation,
    isMortgaged: moduleFields.isMortgaged,
    isVerified: moduleFields.isVerified,
    isFeatured: moduleFields.isFeatured,
    isDeleted: moduleFields.isDeleted,
    activeReservationId: plain.activeReservationId,
    activeBookingId: plain.activeBookingId,
    statusChangedAt: plain.statusChangedAt,
    metadata: plain.metadata || {},
    attributes: moduleFields.attributes,
    createdBy: plain.createdBy,
    updatedBy: plain.updatedBy,
    approvedBy: plain.approvedBy,
    blockedBy: plain.blockedBy,
    transferredBy: plain.transferredBy,
    createdAt: plain.createdAt,
    updatedAt: plain.updatedAt,
    deletedAt: plain.deletedAt,
  };
}

function resolveIdentifier(idOrRef) {
  const raw = String(idOrRef || '').trim();
  if (!raw) return { type: 'invalid' };
  if (/^\d+$/.test(raw)) return { type: 'id', value: Number(raw) };
  return { type: 'ref', value: raw };
}

class PlotApiService {
  async findPlotOrThrow(idOrRef, { transaction = null, includeDeleted = false } = {}) {
    const resolved = resolveIdentifier(idOrRef);
    let plot = null;
    if (resolved.type === 'id') {
      plot = await PlotInventoryPlot.findByPk(resolved.value, { transaction });
    } else if (resolved.type === 'ref') {
      plot = await PlotInventoryPlot.findOne({
        where: { plotRef: resolved.value },
        transaction,
      });
    }
    if (!plot || (!includeDeleted && plot.isDeleted)) {
      throw notFound(idOrRef);
    }
    return plot;
  }

  async createPlot(payload, actorUserId = null) {
    const data = validateCreatePlot(payload);

    return sequelize.transaction(async (transaction) => {
      const layout = await PlotLayoutConfiguration.findOne({
        where: { layoutRef: data.layoutRef },
        transaction,
      });
      if (!layout) {
        throw conflict(`Layout not found: ${data.layoutRef}`, 'LAYOUT_NOT_FOUND');
      }

      const existing = await PlotInventoryPlot.findOne({
        where: { layoutRef: data.layoutRef, plotNumber: data.plotNumber },
        transaction,
      });
      if (existing && !existing.isDeleted) {
        throw conflict(
          `Plot number ${data.plotNumber} already exists on layout ${data.layoutRef}`,
          'PLOT_NUMBER_EXISTS'
        );
      }

      const status = data.status || 'Available';
      const defaults = defaultPlotModuleFields({
        propertyType: data.propertyType,
        areaUnit: data.areaUnit,
        ownershipType: data.ownershipType,
        shapeType: data.shapeType || 'POLYGON',
        lifecycleStatus: mapLegacyStatusToLifecycle(status),
        bookingState: mapLegacyStatusToBookingState(status),
        area: data.area ?? data.areaSqYards,
        currentPrice: data.currentPrice ?? data.totalPrice
          ?? (Number(data.areaSqYards) * Number(data.ratePerSqYard)),
        basePrice: data.basePrice ?? data.totalPrice
          ?? (Number(data.areaSqYards) * Number(data.ratePerSqYard)),
        isCorner: data.isCorner,
        isPremium: data.isPremium,
        isFeatured: data.isFeatured,
        isVerified: data.isVerified,
      });

      const plotRef = await nextPlotRef(transaction);
      const totalPrice = data.totalPrice != null
        ? data.totalPrice
        : Number(data.areaSqYards) * Number(data.ratePerSqYard);

      const created = await PlotInventoryPlot.create({
        plotRef,
        plotNumber: data.plotNumber,
        unitCode: data.unitCode || null,
        displayName: data.displayName || data.plotNumber,
        layoutRef: data.layoutRef,
        layoutName: data.layoutName || layout.layoutName || null,
        ventureRef: data.ventureRef || layout.ventureRef || null,
        ventureName: data.ventureName || layout.ventureName || null,
        areaSqYards: data.areaSqYards,
        ratePerSqYard: data.ratePerSqYard,
        totalPrice,
        status,
        facing: data.facing || 'East',
        shapeType: defaults.shapeType,
        polygonPoints: data.polygonPoints,
        latitude: data.latitude ?? null,
        longitude: data.longitude ?? null,
        metadata: data.metadata,
        attributes: data.attributes || {},
        propertyType: defaults.propertyType,
        propertySubtype: data.propertySubtype || null,
        customTypeLabel: data.customTypeLabel || null,
        length: data.length ?? null,
        width: data.width ?? null,
        front: data.front ?? null,
        back: data.back ?? null,
        left: data.left ?? null,
        right: data.right ?? null,
        area: defaults.area,
        areaUnit: defaults.areaUnit,
        roadWidth: data.roadWidth ?? null,
        basePrice: defaults.basePrice,
        launchPrice: data.launchPrice ?? null,
        currentPrice: defaults.currentPrice,
        offerPrice: data.offerPrice ?? null,
        estimatedTaxes: data.estimatedTaxes ?? null,
        estimatedRegistrationCharges: data.estimatedRegistrationCharges ?? null,
        lifecycleStatus: defaults.lifecycleStatus,
        bookingState: defaults.bookingState,
        ownershipType: defaults.ownershipType,
        isCorner: Boolean(defaults.isCorner),
        isPremium: Boolean(defaults.isPremium),
        isFeatured: Boolean(defaults.isFeatured),
        isVerified: Boolean(defaults.isVerified),
        isBlocked: false,
        isLitigation: false,
        isMortgaged: false,
        isDeleted: false,
        createdBy: actorUserId,
        updatedBy: actorUserId,
      }, { transaction });

      await PlotTimelineEvent.create({
        plotId: created.id,
        plotRef: created.plotRef,
        eventType: 'PLOT_CREATED',
        title: 'Plot created',
        description: `Plot ${created.plotNumber} created via Plot Module API`,
        actorUserId,
        createdBy: actorUserId,
        visibleToCustomer: false,
        metadata: { source: 'plotModuleApi' },
      }, { transaction });

      return toDto(created);
    });
  }

  async getPlot(idOrRef) {
    const plot = await this.findPlotOrThrow(idOrRef);
    return toDto(plot);
  }

  async listPlots(query = {}) {
    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(query.limit) || 20));
    const offset = (page - 1) * limit;

    const where = {};
    if (query.layoutRef || query.layoutId) {
      where.layoutRef = query.layoutRef || query.layoutId;
    }
    if (query.ventureRef || query.ventureId) {
      where.ventureRef = query.ventureRef || query.ventureId;
    }
    if (query.propertyType) where.propertyType = String(query.propertyType).toUpperCase();
    if (query.lifecycleStatus) {
      where.lifecycleStatus = String(query.lifecycleStatus).toUpperCase();
    }
    if (query.bookingState) where.bookingState = String(query.bookingState).toUpperCase();
    if (query.status) where.status = query.status;
    if (query.facing) where.facing = query.facing;

    const includeDeleted = String(query.includeDeleted || '').toLowerCase() === 'true';
    if (!includeDeleted) {
      where.isDeleted = { [Op.or]: [false, null] };
    }

    if (query.search) {
      const term = `%${String(query.search).trim()}%`;
      where[Op.or] = [
        { plotNumber: { [Op.iLike]: term } },
        { plotRef: { [Op.iLike]: term } },
        { displayName: { [Op.iLike]: term } },
        { unitCode: { [Op.iLike]: term } },
      ];
    }

    const { rows, count } = await PlotInventoryPlot.findAndCountAll({
      where,
      order: [['updatedAt', 'DESC'], ['id', 'DESC']],
      limit,
      offset,
    });

    return {
      items: rows.map(toDto),
      pagination: {
        page,
        limit,
        total: count,
        totalPages: Math.ceil(count / limit) || 1,
      },
    };
  }

  async updatePlot(idOrRef, payload, actorUserId = null) {
    const data = validateUpdatePlot(payload);
    const plot = await this.findPlotOrThrow(idOrRef);

    if (data.plotNumber && data.plotNumber !== plot.plotNumber) {
      const clash = await PlotInventoryPlot.findOne({
        where: {
          layoutRef: plot.layoutRef,
          plotNumber: data.plotNumber,
          id: { [Op.ne]: plot.id },
          isDeleted: { [Op.or]: [false, null] },
        },
      });
      if (clash) {
        throw conflict(
          `Plot number ${data.plotNumber} already exists on layout ${plot.layoutRef}`,
          'PLOT_NUMBER_EXISTS'
        );
      }
    }

    const updates = { ...data, updatedBy: actorUserId };
    if (updates.areaSqYards != null && updates.area == null) {
      updates.area = updates.areaSqYards;
    }
    if (updates.totalPrice != null && updates.currentPrice == null) {
      updates.currentPrice = updates.totalPrice;
    }

    await plot.update(updates);
    return toDto(await plot.reload());
  }

  async softDeletePlot(idOrRef, actorUserId = null) {
    const plot = await this.findPlotOrThrow(idOrRef);

    return sequelize.transaction(async (transaction) => {
      await plot.update({
        isDeleted: true,
        deletedAt: new Date(),
        updatedBy: actorUserId,
      }, { transaction });

      await PlotTimelineEvent.create({
        plotId: plot.id,
        plotRef: plot.plotRef,
        eventType: 'PLOT_DELETED',
        title: 'Plot soft-deleted',
        description: `Plot ${plot.plotNumber} marked deleted`,
        actorUserId,
        createdBy: actorUserId,
        visibleToCustomer: false,
        metadata: { source: 'plotModuleApi' },
      }, { transaction });

      await plot.reload({ transaction });
      return toDto(plot);
    });
  }

  async changeLifecycle(idOrRef, payload, actorUserId = null) {
    const input = validateLifecycleChange(payload);
    const plot = await this.findPlotOrThrow(idOrRef);

    let toStatus = String(input.toStatus).trim();
    if (LEGACY_PLOT_STATUSES.includes(toStatus)
      || LEGACY_PLOT_STATUSES.some((s) => s.toUpperCase() === toStatus.toUpperCase())) {
      toStatus = mapLegacyStatusToLifecycle(toStatus);
    } else {
      toStatus = normalizeLifecycleStatus(toStatus);
    }

    if (!isValidLifecycleStatus(toStatus)) {
      const error = new Error(`Invalid lifecycle status: ${input.toStatus}`);
      error.status = 400;
      error.code = 'INVALID_LIFECYCLE_STATUS';
      throw error;
    }

    const result = await plotLifecycleEngine.transition({
      plotId: plot.id,
      toStatus,
      reason: input.reason,
      forceOverride: input.forceOverride,
      actorUserId,
      metadata: {
        ...input.metadata,
        source: 'plotModuleApi',
      },
      callerModule: 'plotModuleApi.changeLifecycle',
      enforceRestrictions: true,
    });
    return {
      plot: toDto(result.plot),
      from: result.from,
      to: result.to,
      noop: result.noop,
      override: result.override,
    };
  }

  async getTimeline(idOrRef, query = {}) {
    const plot = await this.findPlotOrThrow(idOrRef, { includeDeleted: true });
    const where = { plotRef: plot.plotRef };
    if (String(query.customerVisibleOnly || '').toLowerCase() === 'true') {
      where.visibleToCustomer = true;
    }
    const rows = await PlotTimelineEvent.findAll({
      where,
      order: [['createdAt', 'ASC'], ['id', 'ASC']],
    });
    return rows.map((row) => row.get({ plain: true }));
  }

  async getStatusHistory(idOrRef) {
    const plot = await this.findPlotOrThrow(idOrRef, { includeDeleted: true });
    const rows = await PlotStatusHistory.findAll({
      where: { plotRef: plot.plotRef },
      order: [['createdAt', 'ASC'], ['id', 'ASC']],
    });
    return rows.map((row) => row.get({ plain: true }));
  }

  async getPriceHistory(idOrRef) {
    const plot = await this.findPlotOrThrow(idOrRef, { includeDeleted: true });
    const rows = await PlotPriceHistory.findAll({
      where: { plotRef: plot.plotRef },
      order: [['effectiveFrom', 'DESC'], ['id', 'DESC']],
    });
    return rows.map((row) => row.get({ plain: true }));
  }

  async addPriceHistory(idOrRef, payload, actorUserId = null) {
    const plot = await this.findPlotOrThrow(idOrRef);
    const data = validatePriceHistoryCreate(payload);
    const row = await PlotPriceHistory.create({
      plotRef: plot.plotRef,
      plotId: plot.id,
      ...data,
      createdBy: actorUserId,
      updatedBy: actorUserId,
    });
    return row.get({ plain: true });
  }

  async getOwnershipRecords(idOrRef) {
    const plot = await this.findPlotOrThrow(idOrRef, { includeDeleted: true });
    const rows = await PlotOwnershipRecord.findAll({
      where: { plotRef: plot.plotRef },
      order: [['isCurrent', 'DESC'], ['startedAt', 'DESC'], ['id', 'DESC']],
    });
    return rows.map((row) => row.get({ plain: true }));
  }

  async addOwnershipRecord(idOrRef, payload, actorUserId = null) {
    const plot = await this.findPlotOrThrow(idOrRef);
    const data = validateOwnershipCreate(payload);

    return sequelize.transaction(async (transaction) => {
      if (data.isCurrent) {
        await PlotOwnershipRecord.update(
          { isCurrent: false, endedAt: new Date(), updatedBy: actorUserId },
          { where: { plotRef: plot.plotRef, isCurrent: true }, transaction }
        );
      }

      const row = await PlotOwnershipRecord.create({
        plotRef: plot.plotRef,
        plotId: plot.id,
        ...data,
        createdBy: actorUserId,
        updatedBy: actorUserId,
      }, { transaction });

      if (data.isCurrent) {
        await plot.update({
          ownershipType: data.ownershipType,
          currentOwnerRef: data.ownerRef,
          updatedBy: actorUserId,
        }, { transaction });
      }

      return row.get({ plain: true });
    });
  }

  async getDocuments(idOrRef) {
    const plot = await this.findPlotOrThrow(idOrRef, { includeDeleted: true });
    const rows = await PlotDocument.findAll({
      where: { plotRef: plot.plotRef },
      order: [['isPrimary', 'DESC'], ['createdAt', 'DESC']],
    });
    return rows.map((row) => row.get({ plain: true }));
  }

  async addDocument(idOrRef, payload, actorUserId = null) {
    const plot = await this.findPlotOrThrow(idOrRef);
    const data = validateDocumentCreate(payload);
    const row = await PlotDocument.create({
      plotRef: plot.plotRef,
      plotId: plot.id,
      ...data,
      uploadedBy: actorUserId,
      createdBy: actorUserId,
      updatedBy: actorUserId,
    });
    return row.get({ plain: true });
  }

  async getNotes(idOrRef) {
    const plot = await this.findPlotOrThrow(idOrRef, { includeDeleted: true });
    const rows = await PlotNote.findAll({
      where: { plotRef: plot.plotRef },
      order: [['isPinned', 'DESC'], ['createdAt', 'DESC']],
    });
    return rows.map((row) => row.get({ plain: true }));
  }

  async addNote(idOrRef, payload, actorUserId = null) {
    const plot = await this.findPlotOrThrow(idOrRef);
    const data = validateNoteCreate(payload);
    const row = await PlotNote.create({
      plotRef: plot.plotRef,
      plotId: plot.id,
      ...data,
      createdBy: actorUserId,
      updatedBy: actorUserId,
    });
    return row.get({ plain: true });
  }
}

module.exports = new PlotApiService();
module.exports.toDto = toDto;
