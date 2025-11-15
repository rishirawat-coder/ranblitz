const express = require('express');
const authMiddleware = require('../../middlewares/authMiddleware');
const { requirePermission } = require('../../middlewares/rbacMiddleware');
const permissionController = require('../../controllers/permissionController');
const { PERMISSIONS } = require('../../constants/permissions');

const router = express.Router();

router.get(
  '/',
  authMiddleware,
  requirePermission(PERMISSIONS.permissions.list.code),
  permissionController.listPermissions
);

module.exports = router;


