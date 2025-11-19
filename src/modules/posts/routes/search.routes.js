const express = require('express');
const authMiddleware = require('../../../middlewares/authMiddleware');
const {
  searchPostsHandler
} = require('../controllers/postController');
const {
  tenantContextMiddleware
} = require('../middlewares/tenantContext');
const { validateSearchQuery } = require('../validations/postValidation');

const router = express.Router();

router.use(authMiddleware);
router.use(tenantContextMiddleware);

router.get('/', validateSearchQuery, searchPostsHandler);

module.exports = router;

