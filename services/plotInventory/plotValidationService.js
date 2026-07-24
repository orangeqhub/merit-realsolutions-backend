'use strict';

const PLOT_IMPORT_STATUSES = ['AVAILABLE', 'RESERVED', 'BOOKED', 'SOLD', 'BLOCKED'];

const STATUS_TO_DB = {
  AVAILABLE: 'Available',
  RESERVED: 'Reserved',
  BOOKED: 'Booked',
  SOLD: 'Sold',
  BLOCKED: 'Blocked',
};

function normalizeStatus(value) {
  return String(value ?? '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '_');
}

function isValidLatitude(lat) {
  return Number.isFinite(lat) && lat >= -90 && lat <= 90;
}

function isValidLongitude(lng) {
  return Number.isFinite(lng) && lng >= -180 && lng <= 180;
}

function validateRow(row, context) {
  const errors = [];
  const plotNumber = String(row.plotNumber ?? '').trim();

  if (!plotNumber) errors.push('Plot Number is required.');

  const area = Number(row.areaSqYards);
  if (!Number.isFinite(area) || area <= 0) errors.push('Area is required and must be greater than zero.');

  const rate = Number(row.ratePerSqYard);
  if (!Number.isFinite(rate) || rate < 0) errors.push('Price (Rate per sq.yd) is required.');

  const statusKey = normalizeStatus(row.status);
  if (!statusKey) {
    errors.push('Status is required.');
  } else if (!PLOT_IMPORT_STATUSES.includes(statusKey)) {
    errors.push(`Status must be one of: ${PLOT_IMPORT_STATUSES.join(', ')}.`);
  }

  const polygonPoints = Array.isArray(row.polygonPoints) ? row.polygonPoints : [];
  if (polygonPoints.length !== 4) {
    errors.push('Four coordinate pairs are required.');
  } else {
    polygonPoints.forEach((point, index) => {
      const lat = Number(point.lat);
      const lng = Number(point.lng);
      if (!isValidLatitude(lat)) errors.push(`Corner ${index + 1} latitude is invalid.`);
      if (!isValidLongitude(lng)) errors.push(`Corner ${index + 1} longitude is invalid.`);
    });
  }

  if (plotNumber && context.existingNumbers.has(plotNumber.toLowerCase())) {
    errors.push(`Plot Number "${plotNumber}" already exists in this layout.`);
  }

  if (plotNumber && context.fileNumbers.has(plotNumber.toLowerCase())) {
    errors.push(`Duplicate Plot Number "${plotNumber}" in upload batch.`);
  } else if (plotNumber) {
    context.fileNumbers.add(plotNumber.toLowerCase());
  }

  return {
    valid: errors.length === 0,
    errors,
    normalized: {
      plotNumber,
      areaSqYards: area,
      ratePerSqYard: rate,
      status: STATUS_TO_DB[statusKey] || 'Available',
      facing: String(row.facing ?? 'East').trim() || 'East',
      polygonPoints,
      latitude: row.latitude != null ? Number(row.latitude) : null,
      longitude: row.longitude != null ? Number(row.longitude) : null,
      shapeType: 'POLYGON',
    },
  };
}

class PlotValidationService {
  validateImportRows(rows, existingPlots = []) {
    const existingNumbers = new Set(
      existingPlots.map((plot) => String(plot.plotNumber).trim().toLowerCase()).filter(Boolean)
    );
    const fileNumbers = new Set();
    const results = rows.map((row, index) => {
      const checked = validateRow(row, { existingNumbers, fileNumbers });
      return {
        index,
        ...checked,
      };
    });

    const validRows = results.filter((row) => row.valid).map((row) => row.normalized);
    const invalidRows = results.filter((row) => !row.valid);

    return {
      validRows,
      invalidRows,
      summary: {
        total: rows.length,
        valid: validRows.length,
        invalid: invalidRows.length,
        duplicates: invalidRows.filter((row) =>
          row.errors.some((msg) => msg.includes('Duplicate') || msg.includes('already exists'))
        ).length,
      },
    };
  }
}

module.exports = new PlotValidationService();
