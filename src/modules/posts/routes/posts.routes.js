const express = require('express');
const authMiddleware = require('../../../middlewares/authMiddleware');
const { requirePermission } = require('../../../middlewares/rbacMiddleware');
const { PERMISSIONS } = require('../../../constants/permissions');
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

// Core post CRUD
router.post(
  '/',
  requirePermission(PERMISSIONS.posts.create.code),
  validateCreatePost,
  createPostHandler
);
router.get(
  '/',
  requirePermission(PERMISSIONS.posts.read.code),
  validateListPosts,
  listPostsHandler
);
router.get(
  '/:id',
  requirePermission(PERMISSIONS.posts.read.code),
  validatePostIdParam,
  getPostHandler
);
router.put(
  '/:id',
  requirePermission(PERMISSIONS.posts.update.code),
  validatePostIdParam,
  validateUpdatePost,
  updatePostHandler
);
router.delete(
  '/:id',
  requirePermission(PERMISSIONS.posts.delete.code),
  validatePostIdParam,
  deletePostHandler
);

// Workflow actions (approve / schedule / publish now / etc.)
router.post(
  '/:id/action',
  requirePermission(PERMISSIONS.posts.statusUpdate.code),
  validatePostIdParam,
  validatePostAction,
  handleAction
);

// Attachments
router.post(
  '/:id/attachments',
  requirePermission(PERMISSIONS.files.upload.code),
  validatePostIdParam,
  validateAttachmentBody,
  uploadAttachmentHandler
);

router.delete(
  '/:id/attachments/:attachmentId',
  requirePermission(PERMISSIONS.files.delete.code),
  validateAttachmentParams,
  deleteAttachmentHandler
);

// Comments
router.post(
  '/:id/comments',
  requirePermission(PERMISSIONS.comments.create.code),
  validatePostIdParam,
  validateCommentPayload,
  createCommentHandler
);

router.get(
  '/:id/comments',
  requirePermission(PERMISSIONS.comments.read.code),
  validatePostIdParam,
  getCommentsHandler
);
router.delete(
  '/comments/:commentId',
  requirePermission(PERMISSIONS.comments.delete.code),
  validateCommentIdParam,
  deleteCommentHandler
);

// Logs
router.get(
  '/:id/logs',
  requirePermission(PERMISSIONS.posts.read.code),
  validatePostIdParam,
  getLogsHandler
);

module.exports = router;

