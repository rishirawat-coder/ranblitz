const {
  listPosts,
  createPost,
  getPostById,
  updatePost,
  deletePost,
  addAttachment,
  removeAttachment,
  createComment,
  getCommentsTree,
  deleteComment,
  getPostLogs,
  searchPosts,
  getDashboardStats,
  executePostAction
} = require('../services/postService');

const handleError = (res, error) => {
  const status = error.statusCode || 500;
  const message =
    error.message || 'An unexpected error occurred while processing the request';
  console.error('[PostsModule]', message, error);
  return res.status(status).json({ message });
};

const createPostHandler = async (req, res) => {
  try {
    const post = await createPost(req.body, req.context);
    return res.status(201).json({ post });
  } catch (error) {
    return handleError(res, error);
  }
};

const listPostsHandler = async (req, res) => {
  try {
    const result = await listPosts(req.query, req.context.tenantId);
    return res.status(200).json(result);
  } catch (error) {
    return handleError(res, error);
  }
};

const getPostHandler = async (req, res) => {
  try {
    const post = await getPostById(req.params.id, req.context.tenantId);
    return res.status(200).json({ post });
  } catch (error) {
    return handleError(res, error);
  }
};

const updatePostHandler = async (req, res) => {
  try {
    const post = await updatePost(req.params.id, req.body, req.context);
    return res.status(200).json({ post });
  } catch (error) {
    return handleError(res, error);
  }
};

const deletePostHandler = async (req, res) => {
  try {
    await deletePost(req.params.id, req.context);
    return res.status(204).send();
  } catch (error) {
    return handleError(res, error);
  }
};

const handleAction = async (req, res) => {
  try {
    const post = await executePostAction(
      req.params.id,
      req.body.action,
      req.body.payload,
      req.context
    );
    return res.status(200).json({ post });
  } catch (error) {
    return handleError(res, error);
  }
};

const uploadAttachmentHandler = async (req, res) => {
  try {
    const attachment = await addAttachment(req.params.id, req.body, req.context);
    return res.status(201).json({ attachment });
  } catch (error) {
    return handleError(res, error);
  }
};

const deleteAttachmentHandler = async (req, res) => {
  try {
    await removeAttachment(req.params.id, req.params.attachmentId, req.context);
    return res.status(204).send();
  } catch (error) {
    return handleError(res, error);
  }
};

const createCommentHandler = async (req, res) => {
  try {
    const comment = await createComment(req.params.id, req.body, req.context);
    const comments = await getCommentsTree(req.params.id, req.context.tenantId);
    return res.status(201).json({ comment, comments });
  } catch (error) {
    return handleError(res, error);
  }
};

const getCommentsHandler = async (req, res) => {
  try {
    const comments = await getCommentsTree(req.params.id, req.context.tenantId);
    return res.status(200).json({ comments });
  } catch (error) {
    return handleError(res, error);
  }
};

const deleteCommentHandler = async (req, res) => {
  try {
    const cascade = req.query.cascade === 'true' || req.query.cascade === true;
    const result = await deleteComment(req.params.commentId, req.context.tenantId, cascade);
    return res.status(200).json(result);
  } catch (error) {
    return handleError(res, error);
  }
};

const getLogsHandler = async (req, res) => {
  try {
    const logs = await getPostLogs(req.params.id, req.context.tenantId);
    return res.status(200).json({ logs });
  } catch (error) {
    return handleError(res, error);
  }
};

const searchPostsHandler = async (req, res) => {
  try {
    const results = await searchPosts(req.query.query, req.context.tenantId);
    return res.status(200).json({ results });
  } catch (error) {
    return handleError(res, error);
  }
};

const dashboardStatsHandler = async (req, res) => {
  try {
    const stats = await getDashboardStats(req.context.tenantId);
    return res.status(200).json({ stats });
  } catch (error) {
    return handleError(res, error);
  }
};

module.exports = {
  createPostHandler,
  listPostsHandler,
  getPostHandler,
  updatePostHandler,
  deletePostHandler,
  handleAction,
  uploadAttachmentHandler,
  deleteAttachmentHandler,
  createCommentHandler,
  getCommentsHandler,
  deleteCommentHandler,
  getLogsHandler,
  searchPostsHandler,
  dashboardStatsHandler
};

