const express = require('express');
const authMiddleware = require('../../middlewares/authMiddleware');
const { requirePermission } = require('../../middlewares/rbacMiddleware');
const tenantScopeMiddleware = require('../../middlewares/tenantScopeMiddleware');
const { PERMISSIONS } = require('../../constants/permissions');
const { validateCreateRole, validateUpdateRole, validateRoleId, handleValidationErrors } = require('../../validations/roleValidation');
const roleController = require('../../controllers/roleController');

const router = express.Router();

// Get all roles in tenant
router.get(
  '/',
  authMiddleware,
  requirePermission(PERMISSIONS.roles.list.code),
  tenantScopeMiddleware,
  roleController.getAllRoles
);

// Get role by ID
router.get(
  '/:id',
  authMiddleware,
  requirePermission(PERMISSIONS.roles.read.code),
  tenantScopeMiddleware,
  validateRoleId,
  handleValidationErrors,
  roleController.getRoleById
);

// Create new role
router.post(
  '/',
  authMiddleware,
  requirePermission(PERMISSIONS.roles.create.code),
  tenantScopeMiddleware,
  validateCreateRole,
  handleValidationErrors,
  roleController.createRole
);

// Update role
router.put(
  '/:id',
  authMiddleware,
  requirePermission(PERMISSIONS.roles.update.code),
  tenantScopeMiddleware,
  validateRoleId,
  validateUpdateRole,
  handleValidationErrors,
  roleController.updateRole
);

// Delete role
router.delete(
  '/:id',
  authMiddleware,
  requirePermission(PERMISSIONS.roles.delete.code),
  tenantScopeMiddleware,
  validateRoleId,
  handleValidationErrors,
  roleController.deleteRole
);

// Add permissions to role
router.post(
  '/:id/permissions',
  authMiddleware,
  requirePermission(PERMISSIONS.roles.update.code),
  tenantScopeMiddleware,
  validateRoleId,
  handleValidationErrors,
  roleController.addPermissionsToRole
);

// Revoke permissions from role
router.delete(
  '/:id/permissions',
  authMiddleware,
  requirePermission(PERMISSIONS.roles.update.code),
  tenantScopeMiddleware,
  validateRoleId,
  handleValidationErrors,
  roleController.revokePermissionsFromRole
);

module.exports = router;