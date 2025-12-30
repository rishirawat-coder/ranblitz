const express = require('express');
const authMiddleware = require('../../middlewares/authMiddleware');
const { requirePermission } = require('../../middlewares/rbacMiddleware');
const { checkSubscriptionLimit } = require('../../middlewares/checkSubscriptionLimitMiddleware');
const tenantController = require('../../controllers/tenantController');
const { PERMISSIONS } = require('../../constants/permissions');
const { validateCreateSubTenant } = require('../../validations/tenantValidation');
const { handleValidationErrors } = require('../../validations/validationMiddleware');

const router = express.Router();

// Get sub-tenants by parent tenant ID
router.get('/:id/subtenants', authMiddleware, tenantController.getSubTenantsByParentId);

// Get tenant details
router.get('/:id', authMiddleware, tenantController.getTenantById);

// Update tenant
router.put(
  '/:id',
  authMiddleware,
  requirePermission(PERMISSIONS.tenants.update.code),
  require('../../validations/tenantValidation').validateUpdateTenant,
  require('../../validations/validationMiddleware').handleValidationErrors,
  tenantController.updateTenant
);

// Get all tenants (super admin only)
router.get(
  '/',
  authMiddleware,
  requirePermission(PERMISSIONS.tenants.read.code),
  tenantController.getAllTenants
);

// Change tenant plan
router.post(
  '/:id/change-plan',
  authMiddleware,
  requirePermission(PERMISSIONS.subscriptions.manage.code),
  tenantController.changeTenantPlan
);

// Create sub-tenant
router.post(
  '/subtenant',
  authMiddleware,
  requirePermission(PERMISSIONS.tenants.createSubtenant.code),
  checkSubscriptionLimit('tenant_creation'),
  validateCreateSubTenant,
  handleValidationErrors,
  tenantController.createSubTenant
);

module.exports = router;
