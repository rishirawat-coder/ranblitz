const express = require('express');
const router = express.Router();
const usageController = require('../../controllers/usageController');
const authMiddleware = require('../../middlewares/authMiddleware');
const tenantScopeMiddleware = require('../../middlewares/tenantScopeMiddleware');
const { requirePermission } = require('../../middlewares/rbacMiddleware');
const { PERMISSIONS } = require('../../constants/permissions');
const { validateUpdateUsage, validateIncrementUsage, handleValidationErrors } = require('../../validations/usageValidation');

// Usage routes - now using tenant_id instead of subscriptionId
router.get(
  '/tenant/:tenantId',
  authMiddleware,
  tenantScopeMiddleware,
  requirePermission(PERMISSIONS.subscriptions.read.code),
  usageController.getUsage
);

router.put(
  '/tenant/:tenantId',
  authMiddleware,
  tenantScopeMiddleware,
  requirePermission(PERMISSIONS.subscriptions.update.code),
  validateUpdateUsage,
  handleValidationErrors,
  usageController.updateUsage
);

router.post(
  '/tenant/:tenantId/increment',
  authMiddleware,
  tenantScopeMiddleware,
  requirePermission(PERMISSIONS.subscriptions.update.code),
  validateIncrementUsage,
  handleValidationErrors,
  usageController.incrementUsage
);

module.exports = router;

