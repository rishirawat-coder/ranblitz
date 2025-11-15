const express = require('express');
const authMiddleware = require('../../middlewares/authMiddleware');
const { requirePermission } = require('../../middlewares/rbacMiddleware');
const tenantScopeMiddleware = require('../../middlewares/tenantScopeMiddleware');
const { PERMISSIONS } = require('../../constants/permissions');
const userPermissionController = require('../../controllers/userPermissionController');
const {
  validateAddDirectPermission,
  validateAddMultipleDirectPermissions,
  validateRevokePermission,
  validateResetPermissions
} = require('../../validations/userValidation');
const { handleValidationErrors } = require('../../validations/validationMiddleware');

const router = express.Router();

// Get user permissions details (role, direct, revoked, effective)
router.get('/:userId', 
  authMiddleware, 
  requirePermission(PERMISSIONS.rbac.read.code), 
  tenantScopeMiddleware, 
  userPermissionController.getUserPermissionsDetails
);

// Add single direct permission to user
router.post('/:userId/permissions', 
  authMiddleware, 
  requirePermission(PERMISSIONS.rbac.update.code), 
  tenantScopeMiddleware,
  validateAddDirectPermission,
  handleValidationErrors,
  userPermissionController.addDirectPermission
);

// Add multiple direct permissions to user
router.post('/:userId/permissions/bulk', 
  authMiddleware, 
  requirePermission(PERMISSIONS.rbac.update.code), 
  tenantScopeMiddleware,
  validateAddMultipleDirectPermissions,
  handleValidationErrors,
  userPermissionController.addMultipleDirectPermissions
);

// Revoke single permission from user
router.delete('/:userId/permissions', 
  authMiddleware, 
  requirePermission(PERMISSIONS.rbac.update.code), 
  tenantScopeMiddleware,
  validateRevokePermission,
  handleValidationErrors,
  userPermissionController.revokeDirectPermissionFromUser
);

// Revoke multiple permissions from user
router.delete('/:userId/permissions/bulk', 
  authMiddleware, 
  requirePermission(PERMISSIONS.rbac.update.code), 
  tenantScopeMiddleware,
  validateAddMultipleDirectPermissions, // Reuse same validation
  handleValidationErrors,
  userPermissionController.revokeMultiplePermissions
);

// Reset all direct permissions for user (replace existing)
router.put('/:userId/permissions', 
  authMiddleware, 
  requirePermission(PERMISSIONS.rbac.update.code), 
  tenantScopeMiddleware,
  validateResetPermissions,
  handleValidationErrors,
  userPermissionController.resetUserDirectPermissions
);

// Legacy endpoints (kept for backward compatibility)
router.post('/:userId/add', 
  authMiddleware, 
  requirePermission(PERMISSIONS.rbac.update.code), 
  tenantScopeMiddleware, 
  async (req, res) => {
    // Map legacy format to new format
    req.body.permission_code = req.body.permission;
    return userPermissionController.addDirectPermission(req, res);
  }
);

router.post('/:userId/remove', 
  authMiddleware, 
  requirePermission(PERMISSIONS.rbac.update.code), 
  tenantScopeMiddleware, 
  async (req, res) => {
    // Map legacy format to new format
    req.body.permission_code = req.body.permission;
    return userPermissionController.revokeDirectPermissionFromUser(req, res);
  }
);

module.exports = router;