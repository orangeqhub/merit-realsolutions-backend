'use strict';

const { Op } = require('sequelize');
const { Property } = require('../models');

/**
 * In development, E2E booking tests can mark every published property SOLD/RESERVED.
 * The public website and customer browse views only list AVAILABLE + published inventory.
 * When none remain, restore published inventory so local UI keeps working.
 */
async function ensureMarketplaceInventory() {
  const isProduction = process.env.NODE_ENV === 'production';
  if (isProduction && process.env.ALLOW_MARKETPLACE_RESTORE !== 'true') {
    return { restored: 0, skipped: true, reason: 'production' };
  }

  const availableCount = await Property.count({
    where: { isPublished: true, status: 'AVAILABLE' },
  });

  if (availableCount > 0) {
    return { restored: 0, availableCount, skipped: true, reason: 'inventory_exists' };
  }

  const [restored] = await Property.update(
    { status: 'AVAILABLE' },
    {
      where: {
        isPublished: true,
        status: { [Op.in]: ['SOLD', 'RESERVED', 'BOOKED'] },
      },
    }
  );

  if (restored > 0) {
    console.warn(
      `[startup] Restored ${restored} published propert${restored === 1 ? 'y' : 'ies'} to AVAILABLE `
      + '(no browseable inventory remained).'
    );
  }

  const finalCount = await Property.count({
    where: { isPublished: true, status: 'AVAILABLE' },
  });

  return { restored, availableCount: finalCount, skipped: false };
}

module.exports = {
  ensureMarketplaceInventory,
};
