const express = require('express');
const authMiddleware = require('../../../middlewares/authMiddleware');
const {
  tenantContextMiddleware
} = require('../../posts/middlewares/tenantContext');
const {
  preprocessCreateMetadata,
  preprocessUpdateMetadata,
  preprocessListQuery,
  validateCreateMetadata,
  validateUpdateMetadata,
  validateListQuery,
  validateAssetIdParam
} = require('../validations/mediaAssetValidation');
const {
  createAssetHandler,
  listAssetsHandler,
  getAssetHandler,
  updateAssetHandler,
  deleteAssetHandler
} = require('../controllers/mediaAssetController');

const router = express.Router();

router.use(authMiddleware);
router.use(tenantContextMiddleware);

router.post('/', preprocessCreateMetadata, validateCreateMetadata, createAssetHandler);

router.get('/', preprocessListQuery, validateListQuery, listAssetsHandler);

router.get('/:assetId', validateAssetIdParam, getAssetHandler);

router.put(
  '/:assetId',
  validateAssetIdParam,
  preprocessUpdateMetadata,
  validateUpdateMetadata,
  updateAssetHandler
);

router.delete('/:assetId', validateAssetIdParam, deleteAssetHandler);

module.exports = router;

