const express = require('express');
const router = express.Router();
const planController = require('../../controllers/planController');
const authMiddleware = require('../../middlewares/authMiddleware');
const tenantScopeMiddleware = require('../../middlewares/tenantScopeMiddleware');
const { requirePermission, requireRoles } = require('../../middlewares/rbacMiddleware');
const { PERMISSIONS } = require('../../constants/permissions');
const { DEFAULT_ROLES } = require('../../constants/roles');
const { validateCreatePlan, validateUpdatePlan, handleValidationErrors } = require('../../validations/planValidation');

// Plan routes
// Create plan - Super admin only
router.post(
  '/',
  authMiddleware,
  requireRoles(DEFAULT_ROLES.SUPER_ADMIN),
  validateCreatePlan,
  handleValidationErrors,
  planController.createPlan
);

// Get all plans - Accessible to all authenticated users (super admin and tenant admin)
router.get(
  '/',
  authMiddleware,
  requirePermission(PERMISSIONS.subscriptions.read.code),
  planController.getAllPlans
);

// Get plan by ID - Accessible to all authenticated users (super admin and tenant admin)
router.get(
  '/:id',
  authMiddleware,
  requirePermission(PERMISSIONS.subscriptions.read.code),
  planController.getPlanById
);

// Update plan - Super admin only
router.put(
  '/:id',
  authMiddleware,
  requireRoles(DEFAULT_ROLES.SUPER_ADMIN),
  validateUpdatePlan,
  handleValidationErrors,
  planController.updatePlan
);

// Delete plan - Super admin only
router.delete(
  '/:id',
  authMiddleware,
  requireRoles(DEFAULT_ROLES.SUPER_ADMIN),
  planController.deletePlan
);

module.exports = router;

