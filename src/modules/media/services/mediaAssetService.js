const { Op } = require('sequelize');
const sequelize = require('../../../config/database');
const { MediaAsset, User } = require('../../../models');

const SORTABLE_FIELDS = ['created_at', 'rights_expiry', 'title'];
const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 100;

const normalizeTags = (tagsInput) => {
  if (!tagsInput) {
    return [];
  }

  if (Array.isArray(tagsInput)) {
    return tagsInput
      .map((tag) => (typeof tag === 'string' ? tag.trim() : ''))
      .filter(Boolean);
  }

  if (typeof tagsInput === 'string') {
    return tagsInput
      .split(',')
      .map((tag) => tag.trim())
      .filter(Boolean);
  }

  return [];
};

const parseDate = (value) => {
  if (!value) return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
};

const ensureAsset = async (assetId, tenantId, transaction) => {
  const asset = await MediaAsset.findOne({
    where: {
      asset_id: assetId,
      tenant_id: tenantId
    },
    transaction
  });

  if (!asset) {
    const error = new Error('Media asset not found');
    error.statusCode = 404;
    throw error;
  }

  return asset;
};

const formatAsset = (asset) => asset;

const createMediaAsset = async (metadata, context) => {
  if (!metadata.file_url) {
    const error = new Error('file_url is required');
    error.statusCode = 400;
    throw error;
  }

  const asset = await MediaAsset.create({
    tenant_id: context.tenantId,
    uploaded_by: context.userId,
    file_url: metadata.file_url,
    storage_provider: metadata.storage_provider || 'remote',
    file_type: metadata.file_type || 'application/octet-stream',
    file_size:
      typeof metadata.file_size === 'number' && metadata.file_size >= 0
        ? metadata.file_size
        : 0,
    original_name: metadata.original_name || null,
    title: metadata.title || null,
    description: metadata.description || null,
    tags: normalizeTags(metadata.tags),
    rights_expiry: parseDate(metadata.rights_expiry)
  });

  return getMediaAssetById(asset.asset_id, context.tenantId);
};

const buildListFilters = (query = {}) => {
  const page = Math.max(parseInt(query.page, 10) || 1, 1);
  const limitCandidate = parseInt(query.limit, 10) || DEFAULT_LIMIT;
  const limit = Math.min(Math.max(limitCandidate, 1), MAX_LIMIT);
  const offset = (page - 1) * limit;

  const sortField = SORTABLE_FIELDS.includes(query.sort_by) ? query.sort_by : 'created_at';
  const sortOrder =
    typeof query.sort_order === 'string' && query.sort_order.toUpperCase() === 'ASC'
      ? 'ASC'
      : 'DESC';

  const tags = normalizeTags(query.tags);
  const expiringBefore = parseDate(query.expiring_before);
  const expiringAfter = parseDate(query.expiring_after);

  return {
    page,
    limit,
    offset,
    sort: [sortField, sortOrder],
    tags,
    search: typeof query.search === 'string' ? query.search.trim() : null,
    expiringBefore,
    expiringAfter
  };
};

const listMediaAssets = async (query, tenantId) => {
  const filters = buildListFilters(query);
  const where = { tenant_id: tenantId };

  if (filters.tags.length) {
    where.tags = {
      [Op.contains]: filters.tags
    };
  }

  if (filters.search) {
    where[Op.or] = [
      { title: { [Op.iLike]: `%${filters.search}%` } },
      { description: { [Op.iLike]: `%${filters.search}%` } },
      { original_name: { [Op.iLike]: `%${filters.search}%` } }
    ];
  }

  if (filters.expiringBefore || filters.expiringAfter) {
    where.rights_expiry = {};
    if (filters.expiringBefore) {
      where.rights_expiry[Op.lte] = filters.expiringBefore;
    }
    if (filters.expiringAfter) {
      where.rights_expiry[Op.gte] = filters.expiringAfter;
    }
  }

  const { rows, count } = await MediaAsset.findAndCountAll({
    where,
    limit: filters.limit,
    offset: filters.offset,
    order: [filters.sort],
    include: [
      {
        model: User,
        as: 'uploader',
        attributes: ['id', 'name', 'email']
      }
    ]
  });

  return {
    data: rows.map(formatAsset),
    meta: {
      page: filters.page,
      limit: filters.limit,
      total: count,
      totalPages: Math.ceil(count / filters.limit) || 1
    }
  };
};

const getMediaAssetById = async (assetId, tenantId) => {
  const asset = await MediaAsset.findOne({
    where: {
      asset_id: assetId,
      tenant_id: tenantId
    },
    include: [
      {
        model: User,
        as: 'uploader',
        attributes: ['id', 'name', 'email']
      }
    ]
  });

  if (!asset) {
    const error = new Error('Media asset not found');
    error.statusCode = 404;
    throw error;
  }

  return formatAsset(asset);
};

const updateMediaAsset = async (assetId, metadata, context) => {
  const asset = await ensureAsset(assetId, context.tenantId);

  const updatePayload = {
    title: metadata.title ?? asset.title,
    description: metadata.description ?? asset.description,
    tags: metadata.tags ? normalizeTags(metadata.tags) : asset.tags,
    rights_expiry:
      metadata.rights_expiry !== undefined
        ? parseDate(metadata.rights_expiry)
        : asset.rights_expiry
  };

  await asset.update(updatePayload);

  return getMediaAssetById(assetId, context.tenantId);
};

const deleteMediaAsset = async (assetId, context) => {
  await ensureAsset(assetId, context.tenantId);

  await sequelize.transaction(async (transaction) => {
    await MediaAsset.destroy({
      where: {
        asset_id: assetId,
        tenant_id: context.tenantId
      },
      transaction
    });
  });

  return { success: true };
};

module.exports = {
  createMediaAsset,
  listMediaAssets,
  getMediaAssetById,
  updateMediaAsset,
  deleteMediaAsset
};

