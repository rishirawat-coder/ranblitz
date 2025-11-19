const {
  createMediaAsset,
  listMediaAssets,
  getMediaAssetById,
  updateMediaAsset,
  deleteMediaAsset
} = require('../services/mediaAssetService');

const handleError = (res, error) => {
  const status = error.statusCode || 500;
  const message = error.message || 'An unexpected error occurred';
  console.error('[MediaAssetsModule]', message, error);
  return res.status(status).json({ message });
};

const createAssetHandler = async (req, res) => {
  try {
    const asset = await createMediaAsset(req.body, req.context);
    return res.status(201).json({ asset });
  } catch (error) {
    return handleError(res, error);
  }
};

const listAssetsHandler = async (req, res) => {
  try {
    const result = await listMediaAssets(req.query, req.context.tenantId);
    return res.status(200).json(result);
  } catch (error) {
    return handleError(res, error);
  }
};

const getAssetHandler = async (req, res) => {
  try {
    const asset = await getMediaAssetById(req.params.assetId, req.context.tenantId);
    return res.status(200).json({ asset });
  } catch (error) {
    return handleError(res, error);
  }
};

const updateAssetHandler = async (req, res) => {
  try {
    const asset = await updateMediaAsset(req.params.assetId, req.body, req.context);
    return res.status(200).json({ asset });
  } catch (error) {
    return handleError(res, error);
  }
};

const deleteAssetHandler = async (req, res) => {
  try {
    const result = await deleteMediaAsset(req.params.assetId, req.context);
    return res.status(200).json(result);
  } catch (error) {
    return handleError(res, error);
  }
};

module.exports = {
  createAssetHandler,
  listAssetsHandler,
  getAssetHandler,
  updateAssetHandler,
  deleteAssetHandler
};

