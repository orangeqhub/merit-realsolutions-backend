'use strict';

const { Model } = require('sequelize');
const {
  LEGACY_PLOT_STATUSES,
  DEFAULT_PROPERTY_TYPE,
  DEFAULT_LIFECYCLE_STATUS,
  DEFAULT_BOOKING_STATE,
  DEFAULT_OWNERSHIP_TYPE,
  DEFAULT_AREA_UNIT,
  DEFAULT_SHAPE_TYPE,
  DEFAULT_LEGACY_STATUS,
} = require('../constants/plot');

module.exports = (sequelize, DataTypes) => {
  class PlotInventoryPlot extends Model {
    static associate(models) {
      PlotInventoryPlot.belongsTo(models.User, {
        foreignKey: 'createdBy',
        as: 'creator',
      });
      PlotInventoryPlot.belongsTo(models.User, {
        foreignKey: 'updatedBy',
        as: 'updater',
      });
      PlotInventoryPlot.belongsTo(models.User, {
        foreignKey: 'approvedBy',
        as: 'approver',
      });
      PlotInventoryPlot.belongsTo(models.User, {
        foreignKey: 'blockedBy',
        as: 'blocker',
      });
      PlotInventoryPlot.belongsTo(models.User, {
        foreignKey: 'transferredBy',
        as: 'transferrer',
      });

      PlotInventoryPlot.hasMany(models.PlotPriceHistory, {
        foreignKey: 'plotId',
        sourceKey: 'id',
        as: 'priceHistory',
      });
      PlotInventoryPlot.hasMany(models.PlotOwnershipRecord, {
        foreignKey: 'plotId',
        sourceKey: 'id',
        as: 'ownershipRecords',
      });
      PlotInventoryPlot.hasMany(models.PlotDocument, {
        foreignKey: 'plotId',
        sourceKey: 'id',
        as: 'documents',
      });
      PlotInventoryPlot.hasMany(models.PlotNote, {
        foreignKey: 'plotId',
        sourceKey: 'id',
        as: 'notes',
      });
      PlotInventoryPlot.hasMany(models.PlotStatusHistory, {
        foreignKey: 'plotId',
        sourceKey: 'id',
        as: 'statusHistory',
      });
      PlotInventoryPlot.hasMany(models.PlotTimelineEvent, {
        foreignKey: 'plotId',
        sourceKey: 'id',
        as: 'timelineEvents',
      });
      if (models.PlotReservation) {
        PlotInventoryPlot.hasMany(models.PlotReservation, {
          foreignKey: 'plotId',
          sourceKey: 'id',
          as: 'reservations',
        });
      }
      if (models.Booking) {
        PlotInventoryPlot.hasMany(models.Booking, {
          foreignKey: 'plotId',
          sourceKey: 'id',
          as: 'bookings',
        });
      }
    }
  }

  PlotInventoryPlot.init(
    {
      uuid: {
        type: DataTypes.UUID,
        allowNull: false,
        unique: true,
        defaultValue: DataTypes.UUIDV4,
      },
      plotRef: {
        type: DataTypes.STRING,
        allowNull: false,
        unique: true,
      },
      plotNumber: {
        type: DataTypes.STRING,
        allowNull: false,
      },
      unitCode: DataTypes.STRING(64),
      displayName: DataTypes.STRING(255),
      layoutRef: {
        type: DataTypes.STRING,
        allowNull: false,
      },
      layoutName: DataTypes.STRING,
      ventureRef: DataTypes.STRING,
      ventureName: DataTypes.STRING,

      // Classification
      propertyType: {
        type: DataTypes.STRING(32),
        allowNull: true,
        defaultValue: DEFAULT_PROPERTY_TYPE,
      },
      propertySubtype: DataTypes.STRING(64),
      customTypeLabel: DataTypes.STRING(128),

      // Legacy pricing / area (BC — do not remove)
      areaSqYards: {
        type: DataTypes.DECIMAL(12, 2),
        allowNull: false,
      },
      ratePerSqYard: {
        type: DataTypes.DECIMAL(12, 2),
        allowNull: false,
      },
      totalPrice: {
        type: DataTypes.DECIMAL(15, 2),
        allowNull: false,
        defaultValue: 0,
      },

      // Typed dimensions
      length: DataTypes.DECIMAL(12, 4),
      width: DataTypes.DECIMAL(12, 4),
      front: DataTypes.DECIMAL(12, 4),
      back: DataTypes.DECIMAL(12, 4),
      left: { type: DataTypes.DECIMAL(12, 4), field: 'left' },
      right: { type: DataTypes.DECIMAL(12, 4), field: 'right' },
      area: DataTypes.DECIMAL(14, 4),
      areaUnit: {
        type: DataTypes.STRING(32),
        allowNull: true,
        defaultValue: DEFAULT_AREA_UNIT,
      },
      roadWidth: DataTypes.DECIMAL(10, 4),

      // Legacy status ENUM (sales engine BC)
      status: {
        type: DataTypes.ENUM(...LEGACY_PLOT_STATUSES),
        allowNull: false,
        defaultValue: DEFAULT_LEGACY_STATUS,
      },

      facing: DataTypes.STRING,
      shapeType: {
        type: DataTypes.STRING,
        allowNull: false,
        defaultValue: DEFAULT_SHAPE_TYPE,
      },
      polygonPoints: {
        type: DataTypes.JSONB,
        allowNull: false,
        defaultValue: [],
      },
      latitude: DataTypes.DECIMAL(10, 7),
      longitude: DataTypes.DECIMAL(10, 7),

      // Inventory pricing layers
      basePrice: DataTypes.DECIMAL(15, 2),
      launchPrice: DataTypes.DECIMAL(15, 2),
      currentPrice: DataTypes.DECIMAL(15, 2),
      offerPrice: DataTypes.DECIMAL(15, 2),
      negotiatedPrice: DataTypes.DECIMAL(15, 2),
      finalSalePrice: DataTypes.DECIMAL(15, 2),
      estimatedTaxes: DataTypes.DECIMAL(15, 2),
      estimatedRegistrationCharges: DataTypes.DECIMAL(15, 2),

      // Lifecycle / booking summary (VARCHAR — separate from legacy status)
      lifecycleStatus: {
        type: DataTypes.STRING(32),
        allowNull: true,
        defaultValue: DEFAULT_LIFECYCLE_STATUS,
      },
      bookingState: {
        type: DataTypes.STRING(32),
        allowNull: true,
        defaultValue: DEFAULT_BOOKING_STATE,
      },

      ownershipType: {
        type: DataTypes.STRING(32),
        allowNull: true,
        defaultValue: DEFAULT_OWNERSHIP_TYPE,
      },
      currentOwnerRef: DataTypes.STRING(128),

      // Flags
      isCorner: { type: DataTypes.BOOLEAN, allowNull: true, defaultValue: false },
      isPremium: { type: DataTypes.BOOLEAN, allowNull: true, defaultValue: false },
      isBlocked: { type: DataTypes.BOOLEAN, allowNull: true, defaultValue: false },
      isLitigation: { type: DataTypes.BOOLEAN, allowNull: true, defaultValue: false },
      isMortgaged: { type: DataTypes.BOOLEAN, allowNull: true, defaultValue: false },
      isVerified: { type: DataTypes.BOOLEAN, allowNull: true, defaultValue: false },
      isFeatured: { type: DataTypes.BOOLEAN, allowNull: true, defaultValue: false },
      isDeleted: { type: DataTypes.BOOLEAN, allowNull: true, defaultValue: false },

      metadata: {
        type: DataTypes.JSONB,
        allowNull: false,
        defaultValue: {},
      },
      attributes: {
        type: DataTypes.JSONB,
        allowNull: true,
        defaultValue: {},
      },

      activeReservationId: DataTypes.INTEGER,
      activeBookingId: DataTypes.INTEGER,
      statusChangedAt: DataTypes.DATE,

      createdBy: DataTypes.INTEGER,
      updatedBy: DataTypes.INTEGER,
      approvedBy: DataTypes.INTEGER,
      blockedBy: DataTypes.INTEGER,
      transferredBy: DataTypes.INTEGER,
      approvedAt: DataTypes.DATE,
      blockedAt: DataTypes.DATE,
      transferredAt: DataTypes.DATE,
      deletedAt: DataTypes.DATE,
    },
    {
      sequelize,
      modelName: 'PlotInventoryPlot',
      tableName: 'plot_inventory_plots',
      paranoid: false,
      indexes: [
        {
          unique: true,
          fields: ['layoutRef', 'plotNumber'],
          name: 'plot_inventory_plots_layout_plot_number_unique',
        },
        { fields: ['layoutRef'] },
        { fields: ['ventureRef'] },
        { fields: ['propertyType'], name: 'plot_inv_property_type_idx' },
        { fields: ['lifecycleStatus'], name: 'plot_inv_lifecycle_idx' },
        { fields: ['bookingState'], name: 'plot_inv_booking_state_idx' },
        { fields: ['currentPrice'], name: 'plot_inv_current_price_idx' },
        { fields: ['currentOwnerRef'], name: 'plot_inv_current_owner_idx' },
        { fields: ['facing'], name: 'plot_inv_facing_idx' },
        { fields: ['area'], name: 'plot_inv_area_idx' },
      ],
    }
  );

  return PlotInventoryPlot;
};
