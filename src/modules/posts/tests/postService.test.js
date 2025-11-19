jest.mock('../../../models', () => {
  const mockPost = {
    findAndCountAll: jest.fn(),
    findAll: jest.fn()
  };

  return {
    Post: mockPost,
    PostAttachment: {},
    PostAssignment: {},
    Comment: {},
    PostChangeLog: {},
    ScheduledPost: {},
    User: {}
  };
});

const { listPosts, searchPosts } = require('../services/postService');
const { Post } = require('../../../models');

describe('Post Service', () => {
  beforeEach(() => {
    Post.findAndCountAll.mockReset();
    Post.findAll.mockReset();
  });

  it('lists posts with pagination metadata', async () => {
    Post.findAndCountAll.mockResolvedValue({
      rows: [{ post_id: 1, post_name: 'Test Post' }],
      count: 1
    });

    const result = await listPosts({ page: '1', limit: '5' }, 99);

    expect(Post.findAndCountAll).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ tenant_id: 99 })
      })
    );
    expect(result.data).toHaveLength(1);
    expect(result.meta).toMatchObject({ page: 1, limit: 5, total: 1 });
  });

  it('skips search query when term missing', async () => {
    const result = await searchPosts('', 101);
    expect(result).toEqual([]);
    expect(Post.findAll).not.toHaveBeenCalled();
  });

  it('searches posts when query provided', async () => {
    Post.findAll.mockResolvedValue([{ post_id: 7 }]);

    const result = await searchPosts('launch', 101);

    expect(Post.findAll).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ tenant_id: 101 }),
        limit: 10
      })
    );
    expect(result).toHaveLength(1);
  });
});

