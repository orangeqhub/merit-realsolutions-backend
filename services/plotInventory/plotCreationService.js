'use strict';

const { sequelize, PlotInventoryPlot } = require('../../models');
const plotValidationService = require('./plotValidationService');
const layoutStatisticsService = require('./layoutStatisticsService');
const mapRefreshService = require('./mapRefreshService');
const layoutLockService = require('./layoutLockService');
const layoutValidationService = require('./layoutValidationService');

const PLOT_STATUSES = ['Available', 'Reserved', 'Booked', 'Sold', 'Blocked'];

const SOURCES = {
  GENERATOR: 'generator',
  EXCEL: 'excel',
};

const MODES = {
  APPEND: 'append',
  REPLACE: 'replace',
};

function computeCentroid(points = []) {
  if (!points.length) return { latitude: null, longitude: null };
  const sum = points.reduce(
    (acc, point) => ({
      lat: acc.lat + Number(point.lat),
      lng: acc.lng + Number(point.lng),
    }),
    { lat: 0, lng: 0 }
  );
  return {
    latitude: sum.lat / points.length,
    longitude: sum.lng / points.length,
  };
}

function buildPlotRef(index) {
  return `PLT-${String(100001 + index).padStart(6, '0')}`;
}

function resolveBlockName(raw = {}) {
  if (raw.blockName) return String(raw.blockName).trim();
  const match = String(raw.plotNumber || '').match(/^([A-Za-z]+)/);
  return match?.[1]?.toUpperCase() || null;
}

function normalizeStatus(value) {
  const key = String(value ?? '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '_');
  const map = {
    AVAILABLE: 'Available',
    RESERVED: 'Reserved',
    BOOKED: 'Booked',
    SOLD: 'Sold',
    BLOCKED: 'Blocked',
  };
  if (map[key]) return map[key];
  if (PLOT_STATUSES.includes(value)) return value;
  return 'Available';
}

/**
 * Canonical plot input DTO shared by generator and excel import.
 */
function normalizePlotInput(raw = {}, source = SOURCES.EXCEL) {
  const polygonPoints = Array.isArray(raw.polygonPoints)
    ? raw.polygonPoints
    : Array.isArray(raw.coordinates)
      ? raw.coordinates
      : [];

  const areaSqYards = Number(raw.areaSqYards) || 0;
  const ratePerSqYard = Number(raw.ratePerSqYard) || 0;
  const latitude = raw.latitude != null ? Number(raw.latitude) : null;
  const longitude = raw.longitude != null ? Number(raw.longitude) : null;
  const centroid =
    latitude != null && longitude != null
      ? { latitude, longitude }
      : computeCentroid(polygonPoints);

  return {
    plotNumber: String(raw.plotNumber || '').trim(),
    areaSqYards,
    ratePerSqYard,
    totalPrice: raw.totalPrice != null ? Number(raw.totalPrice) : areaSqYards * ratePerSqYard,
    status: normalizeStatus(raw.status),
    facing: String(raw.facing || 'East').trim() || 'East',
    shapeType: raw.shapeType || 'POLYGON',
    polygonPoints,
    latitude: centroid.latitude,
    longitude: centroid.longitude,
    metadata: {
      blockName: resolveBlockName(raw),
      row: raw.row ?? raw.metadata?.row ?? null,
      col: raw.col ?? raw.metadata?.col ?? null,
      rowNumber: raw.rowNumber ?? raw.metadata?.rowNumber ?? null,
      columnNumber: raw.columnNumber ?? raw.metadata?.columnNumber ?? null,
      dimensions: raw.dimensions ?? raw.metadata?.dimensions ?? null,
      roadWidthFeet: raw.roadWidthFeet ?? raw.metadata?.roadWidthFeet ?? null,
      plcType: raw.plcType ?? raw.metadata?.plcType ?? 'Open',
      cornerPlot: Boolean(raw.cornerPlot ?? raw.metadata?.cornerPlot),
      source: raw.metadata?.source || source,
    },
  };
}

class PlotCreationService {
  get SOURCES() {
    return SOURCES;
  }

  get MODES() {
    return MODES;
  }

  normalizePlotInput(raw, source) {
    return normalizePlotInput(raw, source);
  }

  normalizePlotBatch(rawPlots = [], source = SOURCES.EXCEL) {
    return rawPlots.map((plot) => normalizePlotInput(plot, source));
  }

  validatePlots(normalizedPlots = [], existingPlots = []) {
    return plotValidationService.validateImportRows(normalizedPlots, existingPlots);
  }

  buildDatabaseRecords(normalizedPlots = [], context = {}) {
    const {
      layoutRef,
      layoutName,
      ventureRef,
      ventureName,
      createdBy = null,
      baseIndex = 0,
      source = SOURCES.EXCEL,
    } = context;

    const {
      mapLegacyStatusToLifecycle,
      mapLegacyStatusToBookingState,
      defaultPlotModuleFields,
    } = require('../../utils/plotDomainHelpers');

    return normalizedPlots.map((plot, index) => {
      const polygonPoints = plot.polygonPoints || [];
      const centroid =
        plot.latitude != null && plot.longitude != null
          ? { latitude: plot.latitude, longitude: plot.longitude }
          : computeCentroid(polygonPoints);

      const areaSqYards = Number(plot.areaSqYards) || 0;
      const ratePerSqYard = Number(plot.ratePerSqYard) || 0;
      const status = plot.status || 'Available';
      const defaults = defaultPlotModuleFields({
        lifecycleStatus: mapLegacyStatusToLifecycle(status),
        bookingState: mapLegacyStatusToBookingState(status),
        area: areaSqYards,
        currentPrice: Number(plot.totalPrice) || areaSqYards * ratePerSqYard,
        basePrice: Number(plot.totalPrice) || areaSqYards * ratePerSqYard,
        isCorner: Boolean(plot.metadata?.cornerPlot),
        roadWidth: plot.metadata?.roadWidthFeet != null
          ? Number(plot.metadata.roadWidthFeet)
          : undefined,
      });

      return {
        plotRef: buildPlotRef(baseIndex + index),
        plotNumber: plot.plotNumber,
        layoutRef,
        layoutName: layoutName || null,
        ventureRef: ventureRef || null,
        ventureName: ventureName || null,
        areaSqYards,
        ratePerSqYard,
        totalPrice: Number(plot.totalPrice) || areaSqYards * ratePerSqYard,
        status,
        facing: plot.facing || 'East',
        shapeType: plot.shapeType || 'POLYGON',
        polygonPoints,
        latitude: centroid.latitude,
        longitude: centroid.longitude,
        metadata: {
          ...(plot.metadata || {}),
          source: plot.metadata?.source || source,
        },
        // Plot Module V1 dual-write on create (additive; legacy status retained).
        propertyType: defaults.propertyType,
        areaUnit: defaults.areaUnit,
        area: defaults.area,
        lifecycleStatus: defaults.lifecycleStatus,
        bookingState: defaults.bookingState,
        ownershipType: defaults.ownershipType,
        currentPrice: defaults.currentPrice,
        basePrice: defaults.basePrice,
        isCorner: defaults.isCorner,
        isPremium: defaults.isPremium,
        isBlocked: defaults.isBlocked,
        isLitigation: defaults.isLitigation,
        isMortgaged: defaults.isMortgaged,
        isVerified: defaults.isVerified,
        isFeatured: defaults.isFeatured,
        isDeleted: defaults.isDeleted,
        attributes: defaults.attributes,
        roadWidth: defaults.roadWidth,
        createdBy,
        updatedBy: createdBy,
      };
    });
  }

  mapToClient(records = []) {
    return records.map((plot) => {
      const plain = plot.get ? plot.get({ plain: true }) : plot;
      return {
        id: plain.plotRef,
        plotNumber: plain.plotNumber,
        layoutId: plain.layoutRef,
        layoutName: plain.layoutName,
        ventureId: plain.ventureRef,
        ventureName: plain.ventureName,
        areaSqYards: Number(plain.areaSqYards),
        ratePerSqYard: Number(plain.ratePerSqYard),
        totalPrice: Number(plain.totalPrice),
        finalPrice: Number(plain.totalPrice),
        status: plain.status,
        facing: plain.facing,
        shapeType: plain.shapeType,
        polygonPoints: plain.polygonPoints || [],
        latitude: plain.latitude != null ? Number(plain.latitude) : null,
        longitude: plain.longitude != null ? Number(plain.longitude) : null,
        blockName: plain.metadata?.blockName || null,
        row: plain.metadata?.row ?? null,
        col: plain.metadata?.col ?? null,
        rowNumber: plain.metadata?.rowNumber ?? null,
        columnNumber: plain.metadata?.columnNumber ?? null,
        dimensions: plain.metadata?.dimensions ?? null,
        roadWidthFeet: plain.metadata?.roadWidthFeet ?? null,
        plcType: plain.metadata?.plcType ?? null,
        cornerPlot: Boolean(plain.metadata?.cornerPlot),
        metadata: plain.metadata || {},
        source: plain.metadata?.source || null,
      };
    });
  }

  async createPlots(options = {}) {
    const {
      layoutId,
      layoutName,
      ventureId,
      ventureName,
      plots: rawPlots = [],
      source = SOURCES.EXCEL,
      mode = MODES.APPEND,
      createdBy = null,
      transaction: externalTransaction = null,
      validateExisting = true,
    } = options;

    if (!layoutId) {
      const error = new Error('layoutId is required');
      error.status = 400;
      throw error;
    }

    if (!Array.isArray(rawPlots) || !rawPlots.length) {
      const error = new Error('At least one plot is required');
      error.status = 400;
      throw error;
    }

    const layoutRef = layoutValidationService.requireLayoutRef(layoutId);

    // REPLACE wipes existing plot geometry — enforce layout lock.
    if (mode === MODES.REPLACE) {
      await layoutLockService.syncAutoLockFromSales(layoutRef, { userId: createdBy });
      await layoutLockService.assertDestructiveAllowed(layoutRef, 'replace_geometry');
    }

    const normalizedPlots = this.normalizePlotBatch(rawPlots, source);

    const run = async (transaction) => {
      if (mode === MODES.REPLACE) {
        await PlotInventoryPlot.destroy({ where: { layoutRef: layoutId }, transaction });
      }

      const existingPlots = validateExisting
        ? await PlotInventoryPlot.findAll({
            where: { layoutRef: layoutId },
            attributes: ['plotNumber'],
            transaction,
          })
        : [];

      const validation = this.validatePlots(normalizedPlots, existingPlots);
      if (!validation.validRows.length) {
        const error = new Error('No valid plots to create');
        error.status = 400;
        error.details = validation;
        throw error;
      }

      const metadataByNumber = new Map(
        normalizedPlots.map((plot) => [plot.plotNumber.toLowerCase(), plot.metadata])
      );

      const plotsToCreate = validation.validRows.map((row) => ({
        ...row,
        metadata: metadataByNumber.get(row.plotNumber.toLowerCase()) || { source },
      }));

      const baseCount =
        mode === MODES.REPLACE
          ? 0
          : await PlotInventoryPlot.count({ transaction });

      const dbRecords = this.buildDatabaseRecords(plotsToCreate, {
        layoutRef: layoutId,
        layoutName,
        ventureRef: ventureId,
        ventureName,
        createdBy,
        baseIndex: baseCount,
        source,
      });

      const created = await PlotInventoryPlot.bulkCreate(dbRecords, { transaction });
      const plainPlots = created.map((plot) => plot.get({ plain: true }));
      const statistics = layoutStatisticsService.computeFromPlots(plainPlots);

      const summary = {
        imported: plainPlots.length,
        failed: validation.summary.invalid,
        duplicates: validation.summary.duplicates,
        skipped: validation.summary.invalid,
        total: validation.summary.total,
        mode,
        source,
      };

      return {
        plots: plainPlots,
        clientPlots: this.mapToClient(created),
        summary,
        statistics,
        refresh: mapRefreshService.buildRefreshPayload({
          layoutId,
          ventureId,
          summary: { ...summary, ...statistics },
        }),
      };
    };

    if (externalTransaction) {
      return run(externalTransaction);
    }

    const transaction = await sequelize.transaction();
    try {
      const result = await run(transaction);
      await transaction.commit();
      return result;
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  }
}

module.exports = new PlotCreationService();
