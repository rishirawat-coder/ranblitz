jest.mock('../services/mediaAssetService', () => ({
  createMediaAsset: jest.fn(),
  listMediaAssets: jest.fn(),
  getMediaAssetById: jest.fn(),
  updateMediaAsset: jest.fn(),
  deleteMediaAsset: jest.fn()
}));

const {
  listAssetsHandler,
  deleteAssetHandler
} = require('../controllers/mediaAssetController');
const mediaService = require('../services/mediaAssetService');

const createResponse = () => {
  const res = {};
  res.status = jest.fn().mockReturnValue(res);
  res.json = jest.fn().mockReturnValue(res);
  res.send = jest.fn().mockReturnValue(res);
  return res;
};

describe('MediaAssetController', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('returns list results from service', async () => {
    const mockPayload = { data: [], meta: { page: 1 } };
    mediaService.listMediaAssets.mockResolvedValue(mockPayload);

    const req = { query: {}, context: { tenantId: 7 } };
    const res = createResponse();

    await listAssetsHandler(req, res);

    expect(mediaService.listMediaAssets).toHaveBeenCalledWith({}, 7);
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith(mockPayload);
  });

  it('handles errors on delete', async () => {
    const error = new Error('missing');
    error.statusCode = 404;
    mediaService.deleteMediaAsset.mockRejectedValue(error);

    const req = { params: { assetId: '1' }, context: { tenantId: 3 } };
    const res = createResponse();

    await deleteAssetHandler(req, res);

    expect(res.status).toHaveBeenCalledWith(404);
    expect(res.json).toHaveBeenCalledWith({ message: 'missing' });
  });
});



