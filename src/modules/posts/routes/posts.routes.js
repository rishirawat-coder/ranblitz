const express = require('express');
const authMiddleware = require('../../../middlewares/authMiddleware');
const {
  validateCreatePost,
  validateUpdatePost,
  validateListPosts,
  validatePostIdParam,
  validatePostAction,
  validateAttachmentBody,
  validateAttachmentParams,
  validateCommentPayload,
  validateCommentIdParam
} = require('../validations/postValidation');
const {
  tenantContextMiddleware
} = require('../middlewares/tenantContext');
const {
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
  getLogsHandler
} = require('../controllers/postController');

const router = express.Router();

router.use(authMiddleware);
router.use(tenantContextMiddleware);

router.post('/', validateCreatePost, createPostHandler);
router.get('/', validateListPosts, listPostsHandler);
router.get('/:id', validatePostIdParam, getPostHandler);
router.put('/:id', validatePostIdParam, validateUpdatePost, updatePostHandler);
router.delete('/:id', validatePostIdParam, deletePostHandler);

router.post(
  '/:id/action',
  validatePostIdParam,
  validatePostAction,
  handleAction
);

router.post(
  '/:id/attachments',
  validatePostIdParam,
  validateAttachmentBody,
  uploadAttachmentHandler
);

router.delete(
  '/:id/attachments/:attachmentId',
  validateAttachmentParams,
  deleteAttachmentHandler
);

router.post(
  '/:id/comments',
  validatePostIdParam,
  validateCommentPayload,
  createCommentHandler
);

router.get('/:id/comments', validatePostIdParam, getCommentsHandler);
router.delete('/comments/:commentId', validateCommentIdParam, deleteCommentHandler);
router.get('/:id/logs', validatePostIdParam, getLogsHandler);

module.exports = router;

