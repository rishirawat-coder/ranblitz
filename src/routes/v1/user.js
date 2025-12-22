const express = require('express');
const authMiddleware = require('../../middlewares/authMiddleware');
const { requirePermission } = require('../../middlewares/rbacMiddleware');
const tenantScopeMiddleware = require('../../middlewares/tenantScopeMiddleware');
const userController = require('../../controllers/userController');
const { validateUpdateProfile, validateUserId, handleValidationErrors } = require('../../validations');
const { PERMISSIONS } = require('../../constants/permissions');

const router = express.Router();

// Get current user profile
router.get('/me', authMiddleware, userController.getProfile);

// Update current user profile
router.put('/me', authMiddleware, validateUpdateProfile, handleValidationErrors, userController.updateProfile);

// Change password
router.post('/change-password', authMiddleware, userController.changePassword);

// Get users in tenant
router.get('/', authMiddleware, requirePermission(PERMISSIONS.users.list.code), tenantScopeMiddleware, userController.getAllUsers);

// Get specific user in tenant
router.get('/:id', authMiddleware, requirePermission(PERMISSIONS.users.read.code), validateUserId, handleValidationErrors, tenantScopeMiddleware, userController.getUserById);

// Update user role
router.put('/:id/role', authMiddleware, requirePermission(PERMISSIONS.roles.assign.code), validateUserId, handleValidationErrors, tenantScopeMiddleware, userController.updateUserRole);

// Invite user to tenant
router.post('/invite', authMiddleware, requirePermission(PERMISSIONS.users.invite.code), tenantScopeMiddleware, userController.inviteUser);

// Soft delete (deactivate) user in tenant
router.delete('/:id', authMiddleware, requirePermission(PERMISSIONS.users.delete.code), validateUserId, handleValidationErrors, tenantScopeMiddleware, userController.deleteUser);

module.exports = router;