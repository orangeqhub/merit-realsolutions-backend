'use strict';

const LISTING_PURPOSES = ['Sale', 'Resale', 'New Launch', 'Ready to Move'];

const ENQUIRY_PURPOSES = ['BUY', 'INVESTMENT', 'COMMERCIAL', 'GENERAL'];

const POSSESSION_STATUSES = [
  'Immediate',
  'Within 3 Months',
  'Within 6 Months',
  'Under Construction',
  'Future Possession',
];

const SORT_OPTIONS = [
  { value: 'newest', label: 'Newest' },
  { value: 'latest', label: 'Latest' },
  { value: 'price_asc', label: 'Price Low to High' },
  { value: 'price_desc', label: 'Price High to Low' },
  { value: 'popular', label: 'Popular' },
];

module.exports = {
  LISTING_PURPOSES,
  ENQUIRY_PURPOSES,
  POSSESSION_STATUSES,
  SORT_OPTIONS,
};
