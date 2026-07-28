'use strict';

/**
 * Plot Module API validation (lightweight, no express-validator dependency).
 */

const {
  PROPERTY_TYPES,
  LIFECYCLE_STATUSES,
  OWNERSHIP_TYPES,
  AREA_UNITS,
  SHAPE_TYPES,
  LEGACY_PLOT_STATUSES,
} = require('../../constants/plot');
const { isValidEnum } = require('../../utils/plotDomainHelpers');

function validationError(errors, message = 'Validation failed.') {
  const error = new Error(message);
  error.status = 400;
  error.code = 'VALIDATION_ERROR';
  error.errors = errors;
  return error;
}

function asOptionalNumber(value, field, errors) {
  if (value === undefined || value === null || value === '') return undefined;
  const n = Number(value);
  if (!Number.isFinite(n)) {
    errors.push({ field, message: `${field} must be a number` });
    return undefined;
  }
  return n;
}

function asOptionalBoolean(value, field, errors) {
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value === 'boolean') return value;
  if (value === 'true' || value === '1') return true;
  if (value === 'false' || value === '0') return false;
  errors.push({ field, message: `${field} must be a boolean` });
  return undefined;
}

function asOptionalEnum(value, allowed, field, errors) {
  if (value === undefined || value === null || value === '') return undefined;
  if (!isValidEnum(value, allowed)) {
    errors.push({ field, message: `${field} must be one of: ${allowed.join(', ')}` });
    return undefined;
  }
  // Prefer canonical UPPER form when allowed set is uppercase
  const upper = String(value).trim().toUpperCase();
  const match = allowed.find((item) => String(item).toUpperCase() === upper);
  return match;
}

function validateCreatePlot(body = {}) {
  const errors = [];
  const data = {};

  const layoutRef = String(body.layoutRef || body.layoutId || '').trim();
  const plotNumber = String(body.plotNumber || '').trim();
  if (!layoutRef) errors.push({ field: 'layoutRef', message: 'layoutRef is required' });
  if (!plotNumber) errors.push({ field: 'plotNumber', message: 'plotNumber is required' });

  data.layoutRef = layoutRef || undefined;
  data.plotNumber = plotNumber || undefined;
  data.layoutName = body.layoutName != null ? String(body.layoutName).trim() : undefined;
  data.ventureRef = body.ventureRef || body.ventureId || undefined;
  data.ventureName = body.ventureName != null ? String(body.ventureName).trim() : undefined;
  data.unitCode = body.unitCode != null ? String(body.unitCode).trim() : undefined;
  data.displayName = body.displayName != null ? String(body.displayName).trim() : undefined;
  data.description = body.description != null ? String(body.description) : undefined;

  data.areaSqYards = asOptionalNumber(body.areaSqYards ?? body.area, 'areaSqYards', errors);
  if (data.areaSqYards == null) {
    errors.push({ field: 'areaSqYards', message: 'areaSqYards is required' });
  }
  data.ratePerSqYard = asOptionalNumber(body.ratePerSqYard, 'ratePerSqYard', errors);
  if (data.ratePerSqYard == null) {
    errors.push({ field: 'ratePerSqYard', message: 'ratePerSqYard is required' });
  }
  data.totalPrice = asOptionalNumber(body.totalPrice, 'totalPrice', errors);

  data.propertyType = asOptionalEnum(body.propertyType, PROPERTY_TYPES, 'propertyType', errors);
  data.propertySubtype = body.propertySubtype != null ? String(body.propertySubtype).trim() : undefined;
  data.customTypeLabel = body.customTypeLabel != null ? String(body.customTypeLabel).trim() : undefined;
  data.areaUnit = asOptionalEnum(body.areaUnit, AREA_UNITS, 'areaUnit', errors);
  data.shapeType = asOptionalEnum(body.shapeType, SHAPE_TYPES, 'shapeType', errors);
  data.ownershipType = asOptionalEnum(body.ownershipType, OWNERSHIP_TYPES, 'ownershipType', errors);

  data.length = asOptionalNumber(body.length, 'length', errors);
  data.width = asOptionalNumber(body.width, 'width', errors);
  data.front = asOptionalNumber(body.front, 'front', errors);
  data.back = asOptionalNumber(body.back, 'back', errors);
  data.left = asOptionalNumber(body.left, 'left', errors);
  data.right = asOptionalNumber(body.right, 'right', errors);
  data.area = asOptionalNumber(body.area ?? body.areaSqYards, 'area', errors);
  data.roadWidth = asOptionalNumber(body.roadWidth, 'roadWidth', errors);
  data.facing = body.facing != null ? String(body.facing).trim() : undefined;

  data.basePrice = asOptionalNumber(body.basePrice, 'basePrice', errors);
  data.launchPrice = asOptionalNumber(body.launchPrice, 'launchPrice', errors);
  data.currentPrice = asOptionalNumber(body.currentPrice ?? body.totalPrice, 'currentPrice', errors);
  data.offerPrice = asOptionalNumber(body.offerPrice, 'offerPrice', errors);
  data.estimatedTaxes = asOptionalNumber(body.estimatedTaxes, 'estimatedTaxes', errors);
  data.estimatedRegistrationCharges = asOptionalNumber(
    body.estimatedRegistrationCharges,
    'estimatedRegistrationCharges',
    errors
  );

  data.latitude = asOptionalNumber(body.latitude, 'latitude', errors);
  data.longitude = asOptionalNumber(body.longitude, 'longitude', errors);
  data.polygonPoints = Array.isArray(body.polygonPoints) ? body.polygonPoints : [];

  if (body.status != null && body.status !== '') {
    if (!LEGACY_PLOT_STATUSES.includes(body.status)
      && !isValidEnum(body.status, LEGACY_PLOT_STATUSES)) {
      errors.push({
        field: 'status',
        message: `status must be one of: ${LEGACY_PLOT_STATUSES.join(', ')}`,
      });
    } else {
      data.status = LEGACY_PLOT_STATUSES.find(
        (s) => s.toUpperCase() === String(body.status).trim().toUpperCase()
      ) || body.status;
    }
  }

  data.isCorner = asOptionalBoolean(body.isCorner, 'isCorner', errors);
  data.isPremium = asOptionalBoolean(body.isPremium, 'isPremium', errors);
  data.isFeatured = asOptionalBoolean(body.isFeatured, 'isFeatured', errors);
  data.isVerified = asOptionalBoolean(body.isVerified, 'isVerified', errors);

  data.metadata = body.metadata && typeof body.metadata === 'object' ? body.metadata : {};
  data.attributes = body.attributes && typeof body.attributes === 'object' ? body.attributes : {};

  if (errors.length) throw validationError(errors);
  return data;
}

function validateUpdatePlot(body = {}) {
  const errors = [];
  const data = {};

  const assignIfPresent = (key, transform) => {
    if (!Object.prototype.hasOwnProperty.call(body, key)) return;
    data[key] = transform(body[key]);
  };

  assignIfPresent('plotNumber', (v) => {
    const text = String(v || '').trim();
    if (!text) errors.push({ field: 'plotNumber', message: 'plotNumber cannot be empty' });
    return text;
  });
  assignIfPresent('unitCode', (v) => (v == null ? null : String(v).trim()));
  assignIfPresent('displayName', (v) => (v == null ? null : String(v).trim()));
  assignIfPresent('layoutName', (v) => (v == null ? null : String(v).trim()));
  assignIfPresent('ventureName', (v) => (v == null ? null : String(v).trim()));
  assignIfPresent('facing', (v) => (v == null ? null : String(v).trim()));
  assignIfPresent('propertySubtype', (v) => (v == null ? null : String(v).trim()));
  assignIfPresent('customTypeLabel', (v) => (v == null ? null : String(v).trim()));
  assignIfPresent('currentOwnerRef', (v) => (v == null ? null : String(v).trim()));

  if (Object.prototype.hasOwnProperty.call(body, 'propertyType')) {
    data.propertyType = asOptionalEnum(body.propertyType, PROPERTY_TYPES, 'propertyType', errors);
  }
  if (Object.prototype.hasOwnProperty.call(body, 'areaUnit')) {
    data.areaUnit = asOptionalEnum(body.areaUnit, AREA_UNITS, 'areaUnit', errors);
  }
  if (Object.prototype.hasOwnProperty.call(body, 'shapeType')) {
    data.shapeType = asOptionalEnum(body.shapeType, SHAPE_TYPES, 'shapeType', errors);
  }
  if (Object.prototype.hasOwnProperty.call(body, 'ownershipType')) {
    data.ownershipType = asOptionalEnum(body.ownershipType, OWNERSHIP_TYPES, 'ownershipType', errors);
  }

  [
    'areaSqYards', 'ratePerSqYard', 'totalPrice', 'area', 'length', 'width', 'front', 'back',
    'left', 'right', 'roadWidth', 'basePrice', 'launchPrice', 'currentPrice', 'offerPrice',
    'negotiatedPrice', 'finalSalePrice', 'estimatedTaxes', 'estimatedRegistrationCharges',
    'latitude', 'longitude',
  ].forEach((field) => {
    if (Object.prototype.hasOwnProperty.call(body, field)) {
      data[field] = asOptionalNumber(body[field], field, errors);
    }
  });

  [
    'isCorner', 'isPremium', 'isFeatured', 'isVerified', 'isBlocked',
    'isLitigation', 'isMortgaged',
  ].forEach((field) => {
    if (Object.prototype.hasOwnProperty.call(body, field)) {
      data[field] = asOptionalBoolean(body[field], field, errors);
    }
  });

  if (Object.prototype.hasOwnProperty.call(body, 'polygonPoints')) {
    if (body.polygonPoints != null && !Array.isArray(body.polygonPoints)) {
      errors.push({ field: 'polygonPoints', message: 'polygonPoints must be an array' });
    } else {
      data.polygonPoints = body.polygonPoints || [];
    }
  }

  if (Object.prototype.hasOwnProperty.call(body, 'metadata')) {
    if (body.metadata != null && typeof body.metadata !== 'object') {
      errors.push({ field: 'metadata', message: 'metadata must be an object' });
    } else {
      data.metadata = body.metadata || {};
    }
  }

  if (Object.prototype.hasOwnProperty.call(body, 'attributes')) {
    if (body.attributes != null && typeof body.attributes !== 'object') {
      errors.push({ field: 'attributes', message: 'attributes must be an object' });
    } else {
      data.attributes = body.attributes || {};
    }
  }

  // Lifecycle must go through dedicated endpoint
  if (Object.prototype.hasOwnProperty.call(body, 'lifecycleStatus')
    || Object.prototype.hasOwnProperty.call(body, 'status')) {
    errors.push({
      field: 'lifecycleStatus',
      message: 'Use POST /plots/:id/lifecycle to change lifecycle/status',
    });
  }

  if (errors.length) throw validationError(errors);
  return data;
}

function validateLifecycleChange(body = {}) {
  const errors = [];
  const toStatus = body.toStatus || body.lifecycleStatus || body.status;
  if (!toStatus) {
    errors.push({ field: 'toStatus', message: 'toStatus is required' });
  } else if (!isValidEnum(toStatus, LIFECYCLE_STATUSES)
    && !LEGACY_PLOT_STATUSES.includes(toStatus)
    && !isValidEnum(toStatus, LEGACY_PLOT_STATUSES)) {
    errors.push({
      field: 'toStatus',
      message: `toStatus must be a lifecycle or legacy status`,
    });
  }

  const forceOverride = asOptionalBoolean(body.forceOverride, 'forceOverride', errors) || false;
  const reason = body.reason != null ? String(body.reason).trim() : null;
  if (forceOverride && !reason) {
    errors.push({ field: 'reason', message: 'reason is required when forceOverride is true' });
  }

  if (errors.length) throw validationError(errors);

  return {
    toStatus,
    reason,
    forceOverride,
    metadata: body.metadata && typeof body.metadata === 'object' ? body.metadata : {},
  };
}

function validateNoteCreate(body = {}) {
  const errors = [];
  const note = {
    noteType: body.noteType ? String(body.noteType).trim() : 'GENERAL',
    title: body.title != null ? String(body.title).trim() : null,
    body: body.body != null ? String(body.body) : '',
    isPinned: Boolean(body.isPinned),
    visibleToCustomer: Boolean(body.visibleToCustomer),
    metadata: body.metadata && typeof body.metadata === 'object' ? body.metadata : {},
  };
  if (!note.body.trim()) {
    errors.push({ field: 'body', message: 'body is required' });
  }
  if (errors.length) throw validationError(errors);
  return note;
}

function validateDocumentCreate(body = {}) {
  const errors = [];
  const doc = {
    documentType: body.documentType ? String(body.documentType).trim() : '',
    title: body.title ? String(body.title).trim() : '',
    fileUrl: body.fileUrl ? String(body.fileUrl).trim() : '',
    mimeType: body.mimeType != null ? String(body.mimeType).trim() : null,
    fileSizeBytes: asOptionalNumber(body.fileSizeBytes, 'fileSizeBytes', errors),
    isPrimary: Boolean(body.isPrimary),
    visibleToCustomer: Boolean(body.visibleToCustomer),
    metadata: body.metadata && typeof body.metadata === 'object' ? body.metadata : {},
  };
  if (!doc.documentType) errors.push({ field: 'documentType', message: 'documentType is required' });
  if (!doc.title) errors.push({ field: 'title', message: 'title is required' });
  if (!doc.fileUrl) errors.push({ field: 'fileUrl', message: 'fileUrl is required' });
  if (errors.length) throw validationError(errors);
  return doc;
}

function validateOwnershipCreate(body = {}) {
  const errors = [];
  const record = {
    ownershipType: asOptionalEnum(body.ownershipType, OWNERSHIP_TYPES, 'ownershipType', errors)
      || 'COMPANY',
    ownerRef: body.ownerRef != null ? String(body.ownerRef).trim() : null,
    ownerName: body.ownerName != null ? String(body.ownerName).trim() : null,
    sharePercent: asOptionalNumber(body.sharePercent, 'sharePercent', errors),
    isCurrent: body.isCurrent === undefined ? true : Boolean(body.isCurrent),
    notes: body.notes != null ? String(body.notes) : null,
    metadata: body.metadata && typeof body.metadata === 'object' ? body.metadata : {},
  };
  if (errors.length) throw validationError(errors);
  return record;
}

function validatePriceHistoryCreate(body = {}) {
  const errors = [];
  const row = {
    priceField: body.priceField ? String(body.priceField).trim() : '',
    fromAmount: asOptionalNumber(body.fromAmount, 'fromAmount', errors),
    toAmount: asOptionalNumber(body.toAmount, 'toAmount', errors),
    currency: body.currency ? String(body.currency).trim() : 'INR',
    reason: body.reason != null ? String(body.reason).trim() : null,
    notes: body.notes != null ? String(body.notes) : null,
    metadata: body.metadata && typeof body.metadata === 'object' ? body.metadata : {},
  };
  if (!row.priceField) errors.push({ field: 'priceField', message: 'priceField is required' });
  if (row.toAmount == null) errors.push({ field: 'toAmount', message: 'toAmount is required' });
  if (errors.length) throw validationError(errors);
  return row;
}

module.exports = {
  validationError,
  validateCreatePlot,
  validateUpdatePlot,
  validateLifecycleChange,
  validateNoteCreate,
  validateDocumentCreate,
  validateOwnershipCreate,
  validatePriceHistoryCreate,
};
