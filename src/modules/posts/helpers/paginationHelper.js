const { Op } = require('sequelize');
const sequelize = require('../../../config/database');
const { POST_SORT_FIELDS, SEARCHABLE_FIELDS } = require('../constants');

const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 100;

const normalizeArray = (value) => {
  if (!value) return [];
  if (Array.isArray(value)) return value.filter(Boolean);
  if (typeof value === 'string') {
    return value
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean);
  }
  return [];
};

const buildPostListQuery = (query = {}, tenantId) => {
  const page = Math.max(parseInt(query.page, 10) || 1, 1);
  const limitCandidate = parseInt(query.limit, 10) || DEFAULT_LIMIT;
  const limit = Math.min(Math.max(limitCandidate, 1), MAX_LIMIT);
  const offset = (page - 1) * limit;

  const filters = { tenant_id: tenantId };

  const statuses = normalizeArray(query.status);
  if (statuses.length) {
    filters.status = {
      [Op.in]: statuses.map((status) => status.toLowerCase())
    };
  }

  const postTypes = normalizeArray(query.post_type);
  if (postTypes.length) {
    filters.post_type = {
      [Op.in]: postTypes.map((type) => type.toLowerCase())
    };
  }

  const contentTypes = normalizeArray(query.content_type);
  if (contentTypes.length) {
    filters.content_type = {
      [Op.in]: contentTypes.map((type) => type.toLowerCase())
    };
  }

  const platforms = normalizeArray(query.platforms).map((p) => p.toLowerCase());
  if (platforms.length) {
    const inList = platforms.map((p) => `'${p.replace(/'/g, "''")}'`).join(', ');
    const stringMatches = platforms.map((p) => `'"${p}"'`).join(', ');
    const clause = `EXISTS (
      SELECT 1
      FROM jsonb_array_elements("Post"."platforms") AS elem
      WHERE (
        jsonb_typeof(elem) = 'string' AND lower((elem)::text) IN (${stringMatches})
      ) OR (
        jsonb_typeof(elem) = 'object' AND (
          lower(elem->>'platform') IN (${inList})
          OR EXISTS (SELECT 1 FROM jsonb_object_keys(elem) AS k WHERE lower(k) IN (${inList}))
        )
      )
    )`;
    if (!filters[Op.and]) filters[Op.and] = [];
    filters[Op.and].push(sequelize.literal(clause));
  }

  if (query.created_from || query.created_to) {
    const createdFilter = {};
    if (query.created_from) {
      const fromDate = new Date(query.created_from);
      if (!Number.isNaN(fromDate.getTime())) {
        createdFilter[Op.gte] = fromDate;
      }
    }
    if (query.created_to) {
      const toDate = new Date(query.created_to);
      if (!Number.isNaN(toDate.getTime())) {
        createdFilter[Op.lte] = toDate;
      }
    }
    if (Object.keys(createdFilter).length) {
      filters.created_at = createdFilter;
    }
  }

  if (query.scheduled_from || query.scheduled_to) {
    const scheduledFilter = {};
    if (query.scheduled_from) {
      const fromDate = new Date(query.scheduled_from);
      if (!Number.isNaN(fromDate.getTime())) {
        scheduledFilter[Op.gte] = fromDate;
      }
    }
    if (query.scheduled_to) {
      const toDate = new Date(query.scheduled_to);
      if (!Number.isNaN(toDate.getTime())) {
        scheduledFilter[Op.lte] = toDate;
      }
    }
    if (Object.keys(scheduledFilter).length) {
      filters.scheduled_time = scheduledFilter;
    }
  }

  const sortField = POST_SORT_FIELDS.includes(query.sort_by)
    ? query.sort_by
    : 'created_at';
  const sortOrder =
    typeof query.sort_order === 'string' &&
    query.sort_order.toUpperCase() === 'ASC'
      ? 'ASC'
      : 'DESC';

  const searchTerm =
    typeof query.search === 'string' && query.search.trim().length
      ? query.search.trim()
      : null;

  return {
    page,
    limit,
    offset,
    filters,
    order: [[sortField, sortOrder]],
    searchTerm
  };
};

const buildSearchWhere = (term, tenantId) => {
  if (!term) {
    return null;
  }

  const likeTerm = `%${term.toLowerCase()}%`;

  return {
    tenant_id: tenantId,
    [Op.or]: SEARCHABLE_FIELDS.map((field) => ({
      [field]: {
        [Op.iLike]: likeTerm
      }
    }))
  };
};

module.exports = {
  buildPostListQuery,
  buildSearchWhere
};

