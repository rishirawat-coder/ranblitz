const express = require('express');
const authMiddleware = require('../../../middlewares/authMiddleware');
const { requirePermission } = require('../../../middlewares/rbacMiddleware');
const { PERMISSIONS } = require('../../../constants/permissions');
const {
  tenantContextMiddleware
} = require('../middlewares/tenantContext');
const { validateCommentIdParam } = require('../validations/postValidation');
const {
  deleteCommentHandler
} = require('../controllers/postController');

const router = express.Router();

router.use(authMiddleware);
router.use(tenantContextMiddleware);

router.delete(
  '/:commentId',
  requirePermission(PERMISSIONS.comments.delete.code),
  validateCommentIdParam,
  deleteCommentHandler
);

module.exports = router;

