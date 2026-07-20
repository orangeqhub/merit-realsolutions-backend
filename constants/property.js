'use strict';

const PROPERTY_CATEGORIES = [
  'Apartment',
  'Villa',
  'Independent House',
  'Farm Land',
  'Agricultural Land',
  'Commercial Land',
  'Commercial Building / Office',
];

const PROPERTY_CATEGORY_GROUPS = [
  'Residential',
  'Agricultural',
  'Commercial',
];

const PROPERTY_STATUSES = ['AVAILABLE', 'BOOKED', 'RESERVED', 'REGISTERED', 'SOLD', 'INACTIVE'];

const AREA_UNITS = ['Sq.Ft', 'Sq.Yds', 'Acres', 'Sq.M'];

const FURNISHING_OPTIONS = ['Unfurnished', 'Semi-Furnished', 'Fully-Furnished'];

const CATEGORY_WEBSITE_TYPE_MAP = {
  Apartment: 'apartments',
  Villa: 'villas',
  'Independent House': 'villas',
  'Farm Land': 'farm',
  'Agricultural Land': 'agricultural',
  'Commercial Land': 'commercial',
  'Commercial Building / Office': 'commercial',
};

const PROPERTY_LISTED_BY = {
  BUILDER_DEVELOPER: 'BUILDER_DEVELOPER',
  INDIVIDUAL_OWNER: 'INDIVIDUAL_OWNER',
  COMPANY: 'COMPANY',
  BANK: 'BANK',
  GOVERNMENT: 'GOVERNMENT',
  AGENCY_BROKER: 'AGENCY_BROKER',
  OTHER: 'OTHER',
};

const PROPERTY_LISTED_BY_VALUES = Object.values(PROPERTY_LISTED_BY);

const PROPERTY_LISTED_BY_LABELS = {
  [PROPERTY_LISTED_BY.BUILDER_DEVELOPER]: 'Builder / Developer',
  [PROPERTY_LISTED_BY.INDIVIDUAL_OWNER]: 'Individual Owner',
  [PROPERTY_LISTED_BY.COMPANY]: 'Company',
  [PROPERTY_LISTED_BY.BANK]: 'Bank',
  [PROPERTY_LISTED_BY.GOVERNMENT]: 'Government',
  [PROPERTY_LISTED_BY.AGENCY_BROKER]: 'Agency / Broker',
  [PROPERTY_LISTED_BY.OTHER]: 'Other',
};

function formatPropertyListedByDisplay(propertyListedBy, builderName = null, listedByName = null) {
  const label = PROPERTY_LISTED_BY_LABELS[propertyListedBy] || propertyListedBy || '—';
  const detail = formatListedByDetail(propertyListedBy, builderName, listedByName);
  if (detail) return `${label} · ${detail}`;
  return label;
}

function formatListedByDetail(propertyListedBy, builderName = null, listedByName = null) {
  if (propertyListedBy === PROPERTY_LISTED_BY.BUILDER_DEVELOPER) {
    return builderName || null;
  }
  return listedByName || null;
}

function formatListedByListValue(propertyListedBy, builderName = null, listedByName = null) {
  const detail = formatListedByDetail(propertyListedBy, builderName, listedByName);
  if (detail) return detail;
  return PROPERTY_LISTED_BY_LABELS[propertyListedBy] || propertyListedBy || '—';
}

function inferPropertyListedBy(record = {}) {
  if (record.propertyListedBy) return record.propertyListedBy;
  if (record.builderId) return PROPERTY_LISTED_BY.BUILDER_DEVELOPER;
  return PROPERTY_LISTED_BY.INDIVIDUAL_OWNER;
}

module.exports = {
  PROPERTY_CATEGORIES,
  PROPERTY_CATEGORY_GROUPS,
  PROPERTY_STATUSES,
  AREA_UNITS,
  FURNISHING_OPTIONS,
  CATEGORY_WEBSITE_TYPE_MAP,
  PROPERTY_LISTED_BY,
  PROPERTY_LISTED_BY_VALUES,
  PROPERTY_LISTED_BY_LABELS,
  formatPropertyListedByDisplay,
  formatListedByDetail,
  formatListedByListValue,
  inferPropertyListedBy,
};
