'use strict';

function parsePagination(query = {}) {
  const page = Math.max(parseInt(query.page, 10) || 1, 1);
  const limit = Math.min(Math.max(parseInt(query.limit || query.pageSize, 10) || 10, 1), 100);
  const offset = (page - 1) * limit;
  return { page, limit, offset };
}

function buildPaginationMeta(total, page, limit) {
  const totalPages = Math.ceil(total / limit) || 1;
  const from = total === 0 ? 0 : (page - 1) * limit + 1;
  const to = Math.min(page * limit, total);
  return { page, limit, total, totalPages, from, to };
}

function parseSort(query = {}, defaultOrder = 'DESC') {
  const sort = String(query.sort || query.sortBy || '').toLowerCase();
  if (sort === 'oldest' || sort === 'asc') return 'ASC';
  if (sort === 'newest' || sort === 'desc') return 'DESC';
  return defaultOrder;
}

module.exports = {
  parsePagination,
  buildPaginationMeta,
  parseSort,
};
