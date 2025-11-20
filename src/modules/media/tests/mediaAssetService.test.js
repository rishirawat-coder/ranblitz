const {
  listMediaAssets
} = require('../services/mediaAssetService');

jest.mock('../../../models', () => {
  const mockMediaAsset = {
    findAndCountAll: jest.fn()
  };

  return {
    MediaAsset: mockMediaAsset,
    User: {}
  };
});

const { MediaAsset } = require('../../../models');

describe('MediaAssetService', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('lists assets with pagination metadata', async () => {
    MediaAsset.findAndCountAll.mockResolvedValue({
      rows: [{ asset_id: 1 }],
      count: 1
    });

    const result = await listMediaAssets({ page: '1', limit: '5' }, 10);

    expect(MediaAsset.findAndCountAll).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ tenant_id: 10 })
      })
    );
    expect(result.meta.page).toBe(1);
    expect(result.data).toHaveLength(1);
  });

  it('applies search filters', async () => {
    MediaAsset.findAndCountAll.mockResolvedValue({
      rows: [],
      count: 0
    });

    await listMediaAssets({ search: 'banner' }, 10);

    expect(MediaAsset.findAndCountAll).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          [Symbol.for('or')]: expect.any(Array)
        })
      })
    );
  });
});



