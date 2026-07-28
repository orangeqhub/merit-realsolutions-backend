'use strict';

/**
 * Phase 3 Plot Module — Milestone 1 database foundation.
 *
 * Additive only:
 * - Extends plot_inventory_plots with typed V1 columns
 * - Creates plot_price_history, plot_ownership_records, plot_documents, plot_notes
 * - Extends existing plot_status_history + plot_timeline_events (do not recreate)
 *
 * Does NOT rename/drop existing columns.
 * Does NOT replace existing status ENUM on plot_inventory_plots.
 * New typed enums are VARCHAR (Hostinger-safe), same approach as Layout Module V2.
 *
 * Documented VARCHAR enum sets (application-enforced later):
 * - lifecycleStatus: AVAILABLE|HOLD|RESERVED|BOOKED|PARTIALLY_PAID|SOLD|REGISTERED|COMPLETED|BLOCKED|CANCELLED_SALE
 * - bookingState: NONE|AVAILABLE|RESERVED|BOOKED|PAYMENT_PENDING|PAYMENT_PARTIAL|PAYMENT_COMPLETED|EXPIRED|CANCELLED
 * - ownershipType: COMPANY|PARTNER|JOINT_VENTURE|EXTERNAL|TRANSFERRED|RESALE
 * - propertyType: RESIDENTIAL_PLOT|COMMERCIAL_PLOT|VILLA|FARM_LAND|APARTMENT|INDEPENDENT_HOUSE|CUSTOM
 * - areaUnit: SQ_YARDS|SQ_METERS|SQ_FEET|ACRES|CENTS|HECTARES
 * - shapeType (additive values; existing STRING column kept): POLYGON|RECTANGLE|IRREGULAR|POINT|MULTI_POLYGON
 */

module.exports = {
  async up(queryInterface, Sequelize) {
    const table = 'plot_inventory_plots';
    const desc = await queryInterface.describeTable(table).catch(() => null);
    if (!desc) return;

    const add = async (column, definition) => {
      if (desc[column]) return;
      await queryInterface.addColumn(table, column, definition);
      desc[column] = true;
    };

    // Identity (plotRef / plotNumber already exist)
    await add('unitCode', { type: Sequelize.STRING(64), allowNull: true });
    await add('displayName', { type: Sequelize.STRING(255), allowNull: true });

    // Classification
    await add('propertyType', {
      type: Sequelize.STRING(32),
      allowNull: true,
      defaultValue: 'RESIDENTIAL_PLOT',
    });
    await add('propertySubtype', { type: Sequelize.STRING(64), allowNull: true });
    await add('customTypeLabel', { type: Sequelize.STRING(128), allowNull: true });

    // Dimensions (facing / shapeType / polygonPoints / lat / lng already exist)
    await add('length', { type: Sequelize.DECIMAL(12, 4), allowNull: true });
    await add('width', { type: Sequelize.DECIMAL(12, 4), allowNull: true });
    await add('front', { type: Sequelize.DECIMAL(12, 4), allowNull: true });
    await add('back', { type: Sequelize.DECIMAL(12, 4), allowNull: true });
    // Reserved SQL words — stored as quoted identifiers "left" / "right"
    await add('left', { type: Sequelize.DECIMAL(12, 4), allowNull: true });
    await add('right', { type: Sequelize.DECIMAL(12, 4), allowNull: true });
    await add('area', { type: Sequelize.DECIMAL(14, 4), allowNull: true });
    await add('areaUnit', {
      type: Sequelize.STRING(32),
      allowNull: true,
      defaultValue: 'SQ_YARDS',
    });
    await add('roadWidth', { type: Sequelize.DECIMAL(10, 4), allowNull: true });

    // Pricing (areaSqYards / ratePerSqYard / totalPrice kept for BC)
    await add('basePrice', { type: Sequelize.DECIMAL(15, 2), allowNull: true });
    await add('launchPrice', { type: Sequelize.DECIMAL(15, 2), allowNull: true });
    await add('currentPrice', { type: Sequelize.DECIMAL(15, 2), allowNull: true });
    await add('offerPrice', { type: Sequelize.DECIMAL(15, 2), allowNull: true });
    await add('negotiatedPrice', { type: Sequelize.DECIMAL(15, 2), allowNull: true });
    await add('finalSalePrice', { type: Sequelize.DECIMAL(15, 2), allowNull: true });
    await add('estimatedTaxes', { type: Sequelize.DECIMAL(15, 2), allowNull: true });
    await add('estimatedRegistrationCharges', { type: Sequelize.DECIMAL(15, 2), allowNull: true });

    // Lifecycle (existing `status` ENUM untouched)
    await add('lifecycleStatus', { type: Sequelize.STRING(32), allowNull: true });

    // Booking summary (activeReservationId / activeBookingId already exist)
    await add('bookingState', {
      type: Sequelize.STRING(32),
      allowNull: true,
      defaultValue: 'NONE',
    });

    // Ownership
    await add('ownershipType', {
      type: Sequelize.STRING(32),
      allowNull: true,
      defaultValue: 'COMPANY',
    });
    await add('currentOwnerRef', { type: Sequelize.STRING(128), allowNull: true });

    // Flags
    await add('isCorner', { type: Sequelize.BOOLEAN, allowNull: true, defaultValue: false });
    await add('isPremium', { type: Sequelize.BOOLEAN, allowNull: true, defaultValue: false });
    await add('isBlocked', { type: Sequelize.BOOLEAN, allowNull: true, defaultValue: false });
    await add('isLitigation', { type: Sequelize.BOOLEAN, allowNull: true, defaultValue: false });
    await add('isMortgaged', { type: Sequelize.BOOLEAN, allowNull: true, defaultValue: false });
    await add('isVerified', { type: Sequelize.BOOLEAN, allowNull: true, defaultValue: false });
    await add('isFeatured', { type: Sequelize.BOOLEAN, allowNull: true, defaultValue: false });
    await add('isDeleted', { type: Sequelize.BOOLEAN, allowNull: true, defaultValue: false });

    // Audit (createdBy / updatedBy already exist)
    await add('approvedBy', { type: Sequelize.INTEGER, allowNull: true });
    await add('blockedBy', { type: Sequelize.INTEGER, allowNull: true });
    await add('transferredBy', { type: Sequelize.INTEGER, allowNull: true });
    await add('approvedAt', { type: Sequelize.DATE, allowNull: true });
    await add('blockedAt', { type: Sequelize.DATE, allowNull: true });
    await add('transferredAt', { type: Sequelize.DATE, allowNull: true });

    // Extensibility bag for future property-type attributes (apartments, etc.)
    await add('attributes', {
      type: Sequelize.JSONB,
      allowNull: true,
      defaultValue: {},
    });

    await queryInterface.sequelize.query(`
      CREATE INDEX IF NOT EXISTS plot_inv_property_type_idx
        ON plot_inventory_plots ("propertyType");
      CREATE INDEX IF NOT EXISTS plot_inv_lifecycle_idx
        ON plot_inventory_plots ("lifecycleStatus");
      CREATE INDEX IF NOT EXISTS plot_inv_booking_state_idx
        ON plot_inventory_plots ("bookingState");
      CREATE INDEX IF NOT EXISTS plot_inv_current_price_idx
        ON plot_inventory_plots ("currentPrice");
      CREATE INDEX IF NOT EXISTS plot_inv_current_owner_idx
        ON plot_inventory_plots ("currentOwnerRef");
      CREATE INDEX IF NOT EXISTS plot_inv_facing_idx
        ON plot_inventory_plots (facing);
      CREATE INDEX IF NOT EXISTS plot_inv_area_idx
        ON plot_inventory_plots (area);
      CREATE INDEX IF NOT EXISTS plot_inv_layout_lifecycle_idx
        ON plot_inventory_plots ("layoutRef", "lifecycleStatus");
      CREATE INDEX IF NOT EXISTS plot_inv_venture_lifecycle_idx
        ON plot_inventory_plots ("ventureRef", "lifecycleStatus");
      CREATE INDEX IF NOT EXISTS plot_inv_is_deleted_idx
        ON plot_inventory_plots ("isDeleted");
    `);

    // Soft-map existing inventory (fill nulls only; never overwrite status / prices in use)
    await queryInterface.sequelize.query(`
      UPDATE plot_inventory_plots
      SET
        area = COALESCE(area, "areaSqYards"),
        "areaUnit" = COALESCE(NULLIF("areaUnit", ''), 'SQ_YARDS'),
        "propertyType" = COALESCE(NULLIF("propertyType", ''), 'RESIDENTIAL_PLOT'),
        "basePrice" = COALESCE("basePrice", "totalPrice"),
        "currentPrice" = COALESCE("currentPrice", "totalPrice"),
        "launchPrice" = COALESCE("launchPrice", "totalPrice"),
        "ownershipType" = COALESCE(NULLIF("ownershipType", ''), 'COMPANY'),
        "displayName" = COALESCE(NULLIF("displayName", ''), "plotNumber"),
        "roadWidth" = COALESCE(
          "roadWidth",
          NULLIF(metadata->>'roadWidthFeet', '')::numeric
        ),
        "isCorner" = COALESCE(
          "isCorner",
          CASE
            WHEN lower(COALESCE(metadata->>'cornerPlot', metadata->>'isCorner', 'false'))
              IN ('true', '1', 'yes') THEN true
            ELSE false
          END
        ),
        "isPremium" = COALESCE("isPremium", false),
        "isLitigation" = COALESCE("isLitigation", false),
        "isMortgaged" = COALESCE("isMortgaged", false),
        "isVerified" = COALESCE("isVerified", false),
        "isFeatured" = COALESCE("isFeatured", false),
        "isBlocked" = COALESCE(
          "isBlocked",
          CASE WHEN status::text = 'Blocked' THEN true ELSE false END
        ),
        "isDeleted" = COALESCE(
          "isDeleted",
          CASE WHEN "deletedAt" IS NOT NULL THEN true ELSE false END
        ),
        "lifecycleStatus" = COALESCE(
          NULLIF("lifecycleStatus", ''),
          CASE status::text
            WHEN 'Available' THEN 'AVAILABLE'
            WHEN 'Reserved' THEN 'RESERVED'
            WHEN 'Booked' THEN 'BOOKED'
            WHEN 'Sold' THEN 'SOLD'
            WHEN 'Registered' THEN 'REGISTERED'
            WHEN 'Blocked' THEN 'BLOCKED'
            ELSE 'AVAILABLE'
          END
        ),
        "bookingState" = COALESCE(
          NULLIF("bookingState", ''),
          CASE status::text
            WHEN 'Available' THEN 'NONE'
            WHEN 'Reserved' THEN 'RESERVED'
            WHEN 'Booked' THEN 'BOOKED'
            WHEN 'Sold' THEN 'PAYMENT_COMPLETED'
            WHEN 'Registered' THEN 'PAYMENT_COMPLETED'
            WHEN 'Blocked' THEN 'NONE'
            ELSE 'NONE'
          END
        ),
        attributes = COALESCE(attributes, '{}'::jsonb)
    `).catch(() => undefined);

    await extendStatusHistory(queryInterface, Sequelize);
    await extendTimelineEvents(queryInterface, Sequelize);
    await createPriceHistory(queryInterface, Sequelize);
    await createOwnershipRecords(queryInterface, Sequelize);
    await createDocuments(queryInterface, Sequelize);
    await createNotes(queryInterface, Sequelize);
  },

  async down(queryInterface) {
    // Additive migration: down drops only newly introduced artifacts.
    const dropTable = async (name) => {
      await queryInterface.dropTable(name).catch(() => undefined);
    };
    await dropTable('plot_notes');
    await dropTable('plot_documents');
    await dropTable('plot_ownership_records');
    await dropTable('plot_price_history');

    const table = 'plot_inventory_plots';
    const desc = await queryInterface.describeTable(table).catch(() => null);
    if (!desc) return;

    const columns = [
      'unitCode', 'displayName',
      'propertyType', 'propertySubtype', 'customTypeLabel',
      'length', 'width', 'front', 'back', 'left', 'right',
      'area', 'areaUnit', 'roadWidth',
      'basePrice', 'launchPrice', 'currentPrice', 'offerPrice',
      'negotiatedPrice', 'finalSalePrice',
      'estimatedTaxes', 'estimatedRegistrationCharges',
      'lifecycleStatus', 'bookingState',
      'ownershipType', 'currentOwnerRef',
      'isCorner', 'isPremium', 'isBlocked', 'isLitigation',
      'isMortgaged', 'isVerified', 'isFeatured', 'isDeleted',
      'approvedBy', 'blockedBy', 'transferredBy',
      'approvedAt', 'blockedAt', 'transferredAt',
      'attributes',
    ];
    for (const column of columns) {
      if (desc[column]) {
        await queryInterface.removeColumn(table, column).catch(() => undefined);
      }
    }
  },
};

async function tableExists(queryInterface, tableName) {
  const tables = await queryInterface.showAllTables();
  const names = tables.map((t) => (typeof t === 'string' ? t : t.tableName || t.table_name));
  return names.includes(tableName);
}

async function extendStatusHistory(queryInterface, Sequelize) {
  if (!(await tableExists(queryInterface, 'plot_status_history'))) return;
  const desc = await queryInterface.describeTable('plot_status_history');
  const add = async (column, definition) => {
    if (desc[column]) return;
    await queryInterface.addColumn('plot_status_history', column, definition);
    desc[column] = true;
  };

  await add('uuid', {
    type: Sequelize.UUID,
    allowNull: true,
    defaultValue: Sequelize.literal('gen_random_uuid()'),
  });
  await add('createdBy', { type: Sequelize.INTEGER, allowNull: true });
  await add('updatedBy', { type: Sequelize.INTEGER, allowNull: true });
  await add('transitionType', {
    type: Sequelize.STRING(32),
    allowNull: true,
    defaultValue: 'LEGACY_STATUS',
  });
  await add('fromLifecycleStatus', { type: Sequelize.STRING(32), allowNull: true });
  await add('toLifecycleStatus', { type: Sequelize.STRING(32), allowNull: true });
  await add('deletedAt', { type: Sequelize.DATE, allowNull: true });

  await queryInterface.sequelize.query(`
    CREATE INDEX IF NOT EXISTS plot_status_history_plot_ref_idx
      ON plot_status_history ("plotRef");
    CREATE INDEX IF NOT EXISTS plot_status_history_created_idx
      ON plot_status_history ("createdAt");
  `);
}

async function extendTimelineEvents(queryInterface, Sequelize) {
  if (!(await tableExists(queryInterface, 'plot_timeline_events'))) return;
  const desc = await queryInterface.describeTable('plot_timeline_events');
  const add = async (column, definition) => {
    if (desc[column]) return;
    await queryInterface.addColumn('plot_timeline_events', column, definition);
    desc[column] = true;
  };

  await add('uuid', {
    type: Sequelize.UUID,
    allowNull: true,
    defaultValue: Sequelize.literal('gen_random_uuid()'),
  });
  await add('createdBy', { type: Sequelize.INTEGER, allowNull: true });
  await add('updatedBy', { type: Sequelize.INTEGER, allowNull: true });
  await add('deletedAt', { type: Sequelize.DATE, allowNull: true });

  await queryInterface.sequelize.query(`
    CREATE INDEX IF NOT EXISTS plot_timeline_events_plot_ref_idx
      ON plot_timeline_events ("plotRef");
    CREATE INDEX IF NOT EXISTS plot_timeline_events_type_idx
      ON plot_timeline_events ("eventType");
  `);
}

async function createPriceHistory(queryInterface, Sequelize) {
  if (await tableExists(queryInterface, 'plot_price_history')) return;

  await queryInterface.createTable('plot_price_history', {
    id: {
      type: Sequelize.INTEGER,
      primaryKey: true,
      autoIncrement: true,
      allowNull: false,
    },
    uuid: {
      type: Sequelize.UUID,
      allowNull: false,
      unique: true,
      defaultValue: Sequelize.literal('gen_random_uuid()'),
    },
    plotRef: { type: Sequelize.STRING(128), allowNull: false },
    plotId: { type: Sequelize.INTEGER, allowNull: true },
    priceField: { type: Sequelize.STRING(64), allowNull: false },
    fromAmount: { type: Sequelize.DECIMAL(15, 2), allowNull: true },
    toAmount: { type: Sequelize.DECIMAL(15, 2), allowNull: false },
    currency: {
      type: Sequelize.STRING(8),
      allowNull: false,
      defaultValue: 'INR',
    },
    reason: { type: Sequelize.STRING(64), allowNull: true },
    notes: { type: Sequelize.TEXT, allowNull: true },
    effectiveFrom: {
      type: Sequelize.DATE,
      allowNull: false,
      defaultValue: Sequelize.literal('CURRENT_TIMESTAMP'),
    },
    effectiveTo: { type: Sequelize.DATE, allowNull: true },
    approvedBy: { type: Sequelize.INTEGER, allowNull: true },
    approvedAt: { type: Sequelize.DATE, allowNull: true },
    createdBy: { type: Sequelize.INTEGER, allowNull: true },
    updatedBy: { type: Sequelize.INTEGER, allowNull: true },
    metadata: {
      type: Sequelize.JSONB,
      allowNull: false,
      defaultValue: {},
    },
    createdAt: {
      allowNull: false,
      type: Sequelize.DATE,
      defaultValue: Sequelize.literal('CURRENT_TIMESTAMP'),
    },
    updatedAt: {
      allowNull: false,
      type: Sequelize.DATE,
      defaultValue: Sequelize.literal('CURRENT_TIMESTAMP'),
    },
    deletedAt: { type: Sequelize.DATE, allowNull: true },
  });

  await queryInterface.sequelize.query(`
    CREATE INDEX IF NOT EXISTS plot_price_history_plot_ref_idx
      ON plot_price_history ("plotRef");
    CREATE INDEX IF NOT EXISTS plot_price_history_plot_id_idx
      ON plot_price_history ("plotId");
    CREATE INDEX IF NOT EXISTS plot_price_history_field_idx
      ON plot_price_history ("priceField");
    CREATE INDEX IF NOT EXISTS plot_price_history_effective_idx
      ON plot_price_history ("effectiveFrom");
  `);
}

async function createOwnershipRecords(queryInterface, Sequelize) {
  if (await tableExists(queryInterface, 'plot_ownership_records')) return;

  await queryInterface.createTable('plot_ownership_records', {
    id: {
      type: Sequelize.INTEGER,
      primaryKey: true,
      autoIncrement: true,
      allowNull: false,
    },
    uuid: {
      type: Sequelize.UUID,
      allowNull: false,
      unique: true,
      defaultValue: Sequelize.literal('gen_random_uuid()'),
    },
    plotRef: { type: Sequelize.STRING(128), allowNull: false },
    plotId: { type: Sequelize.INTEGER, allowNull: true },
    ownershipType: {
      type: Sequelize.STRING(32),
      allowNull: false,
      defaultValue: 'COMPANY',
    },
    ownerRef: { type: Sequelize.STRING(128), allowNull: true },
    ownerName: { type: Sequelize.STRING(255), allowNull: true },
    sharePercent: { type: Sequelize.DECIMAL(7, 4), allowNull: true },
    isCurrent: {
      type: Sequelize.BOOLEAN,
      allowNull: false,
      defaultValue: true,
    },
    startedAt: {
      type: Sequelize.DATE,
      allowNull: false,
      defaultValue: Sequelize.literal('CURRENT_TIMESTAMP'),
    },
    endedAt: { type: Sequelize.DATE, allowNull: true },
    transferredBy: { type: Sequelize.INTEGER, allowNull: true },
    transferredAt: { type: Sequelize.DATE, allowNull: true },
    notes: { type: Sequelize.TEXT, allowNull: true },
    createdBy: { type: Sequelize.INTEGER, allowNull: true },
    updatedBy: { type: Sequelize.INTEGER, allowNull: true },
    metadata: {
      type: Sequelize.JSONB,
      allowNull: false,
      defaultValue: {},
    },
    createdAt: {
      allowNull: false,
      type: Sequelize.DATE,
      defaultValue: Sequelize.literal('CURRENT_TIMESTAMP'),
    },
    updatedAt: {
      allowNull: false,
      type: Sequelize.DATE,
      defaultValue: Sequelize.literal('CURRENT_TIMESTAMP'),
    },
    deletedAt: { type: Sequelize.DATE, allowNull: true },
  });

  await queryInterface.sequelize.query(`
    CREATE INDEX IF NOT EXISTS plot_ownership_plot_ref_idx
      ON plot_ownership_records ("plotRef");
    CREATE INDEX IF NOT EXISTS plot_ownership_owner_ref_idx
      ON plot_ownership_records ("ownerRef");
    CREATE INDEX IF NOT EXISTS plot_ownership_type_idx
      ON plot_ownership_records ("ownershipType");
    CREATE INDEX IF NOT EXISTS plot_ownership_current_idx
      ON plot_ownership_records ("plotRef", "isCurrent");
  `);
}

async function createDocuments(queryInterface, Sequelize) {
  if (await tableExists(queryInterface, 'plot_documents')) return;

  await queryInterface.createTable('plot_documents', {
    id: {
      type: Sequelize.INTEGER,
      primaryKey: true,
      autoIncrement: true,
      allowNull: false,
    },
    uuid: {
      type: Sequelize.UUID,
      allowNull: false,
      unique: true,
      defaultValue: Sequelize.literal('gen_random_uuid()'),
    },
    plotRef: { type: Sequelize.STRING(128), allowNull: false },
    plotId: { type: Sequelize.INTEGER, allowNull: true },
    documentType: { type: Sequelize.STRING(64), allowNull: false },
    title: { type: Sequelize.STRING(255), allowNull: false },
    fileUrl: { type: Sequelize.STRING(1024), allowNull: false },
    mimeType: { type: Sequelize.STRING(128), allowNull: true },
    fileSizeBytes: { type: Sequelize.INTEGER, allowNull: true },
    isPrimary: {
      type: Sequelize.BOOLEAN,
      allowNull: false,
      defaultValue: false,
    },
    visibleToCustomer: {
      type: Sequelize.BOOLEAN,
      allowNull: false,
      defaultValue: false,
    },
    uploadedBy: { type: Sequelize.INTEGER, allowNull: true },
    approvedBy: { type: Sequelize.INTEGER, allowNull: true },
    approvedAt: { type: Sequelize.DATE, allowNull: true },
    createdBy: { type: Sequelize.INTEGER, allowNull: true },
    updatedBy: { type: Sequelize.INTEGER, allowNull: true },
    metadata: {
      type: Sequelize.JSONB,
      allowNull: false,
      defaultValue: {},
    },
    createdAt: {
      allowNull: false,
      type: Sequelize.DATE,
      defaultValue: Sequelize.literal('CURRENT_TIMESTAMP'),
    },
    updatedAt: {
      allowNull: false,
      type: Sequelize.DATE,
      defaultValue: Sequelize.literal('CURRENT_TIMESTAMP'),
    },
    deletedAt: { type: Sequelize.DATE, allowNull: true },
  });

  await queryInterface.sequelize.query(`
    CREATE INDEX IF NOT EXISTS plot_documents_plot_ref_idx
      ON plot_documents ("plotRef");
    CREATE INDEX IF NOT EXISTS plot_documents_type_idx
      ON plot_documents ("documentType");
  `);
}

async function createNotes(queryInterface, Sequelize) {
  if (await tableExists(queryInterface, 'plot_notes')) return;

  await queryInterface.createTable('plot_notes', {
    id: {
      type: Sequelize.INTEGER,
      primaryKey: true,
      autoIncrement: true,
      allowNull: false,
    },
    uuid: {
      type: Sequelize.UUID,
      allowNull: false,
      unique: true,
      defaultValue: Sequelize.literal('gen_random_uuid()'),
    },
    plotRef: { type: Sequelize.STRING(128), allowNull: false },
    plotId: { type: Sequelize.INTEGER, allowNull: true },
    noteType: {
      type: Sequelize.STRING(32),
      allowNull: false,
      defaultValue: 'GENERAL',
    },
    title: { type: Sequelize.STRING(255), allowNull: true },
    body: { type: Sequelize.TEXT, allowNull: false },
    isPinned: {
      type: Sequelize.BOOLEAN,
      allowNull: false,
      defaultValue: false,
    },
    visibleToCustomer: {
      type: Sequelize.BOOLEAN,
      allowNull: false,
      defaultValue: false,
    },
    createdBy: { type: Sequelize.INTEGER, allowNull: true },
    updatedBy: { type: Sequelize.INTEGER, allowNull: true },
    metadata: {
      type: Sequelize.JSONB,
      allowNull: false,
      defaultValue: {},
    },
    createdAt: {
      allowNull: false,
      type: Sequelize.DATE,
      defaultValue: Sequelize.literal('CURRENT_TIMESTAMP'),
    },
    updatedAt: {
      allowNull: false,
      type: Sequelize.DATE,
      defaultValue: Sequelize.literal('CURRENT_TIMESTAMP'),
    },
    deletedAt: { type: Sequelize.DATE, allowNull: true },
  });

  await queryInterface.sequelize.query(`
    CREATE INDEX IF NOT EXISTS plot_notes_plot_ref_idx
      ON plot_notes ("plotRef");
    CREATE INDEX IF NOT EXISTS plot_notes_type_idx
      ON plot_notes ("noteType");
  `);
}
