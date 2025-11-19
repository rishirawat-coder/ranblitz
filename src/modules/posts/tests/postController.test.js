jest.mock('../services/postService', () => ({
  listPosts: jest.fn(),
  createPost: jest.fn(),
  getPostById: jest.fn(),
  updatePost: jest.fn(),
  deletePost: jest.fn(),
  addAttachment: jest.fn(),
  removeAttachment: jest.fn(),
  createComment: jest.fn(),
  getCommentsTree: jest.fn(),
  deleteComment: jest.fn(),
  getPostLogs: jest.fn(),
  searchPosts: jest.fn(),
  getDashboardStats: jest.fn(),
  executePostAction: jest.fn()
}));

const {
  listPostsHandler,
  handleAction
} = require('../controllers/postController');
const postService = require('../services/postService');

const createResponse = () => {
  const res = {};
  res.status = jest.fn().mockReturnValue(res);
  res.json = jest.fn().mockReturnValue(res);
  res.send = jest.fn().mockReturnValue(res);
  return res;
};

describe('Post Controller', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('returns paginated posts from service', async () => {
    const mockPayload = { data: [{ post_id: 1 }], meta: { page: 1 } };
    postService.listPosts.mockResolvedValue(mockPayload);

    const req = { query: {}, context: { tenantId: 7 } };
    const res = createResponse();

    await listPostsHandler(req, res);

    expect(postService.listPosts).toHaveBeenCalledWith({}, 7);
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith(mockPayload);
  });

  it('handles action errors gracefully', async () => {
    const error = new Error('Invalid transition');
    error.statusCode = 400;
    postService.executePostAction.mockRejectedValue(error);

    const req = {
      params: { id: '55' },
      body: { action: 'update_status', payload: {} },
      context: {}
    };
    const res = createResponse();

    await handleAction(req, res);

    expect(postService.executePostAction).toHaveBeenCalledWith(
      '55',
      'update_status',
      {},
      {}
    );
    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({ message: 'Invalid transition' });
  });
});

