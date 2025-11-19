const express = require('express');
const authMiddleware = require('../../../middlewares/authMiddleware');
const {
  dashboardStatsHandler
} = require('../controllers/postController');
const {
  tenantContextMiddleware
} = require('../middlewares/tenantContext');

const router = express.Router();

router.use(authMiddleware);
router.use(tenantContextMiddleware);

router.get('/stats', dashboardStatsHandler);

module.exports = router;

