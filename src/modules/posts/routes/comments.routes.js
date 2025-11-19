const express = require('express');
const authMiddleware = require('../../../middlewares/authMiddleware');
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

router.delete('/:commentId', validateCommentIdParam, deleteCommentHandler);

module.exports = router;

