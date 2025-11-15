const createHttpError = require('http-errors');

function ensureAuthenticated(req, next) {
  if (!req.user) {
    return next(createHttpError(401, 'Unauthorized'));
  }
  return null;
}

function requireRoles(roles) {
  const allowed = Array.isArray(roles) ? roles : [roles];

  return (req, res, next) => {
    const authError = ensureAuthenticated(req, next);
    if (authError) return authError;

    const roleName = req.user.role ? req.user.role.name : null;
    if (!roleName || !allowed.includes(roleName)) {
      return res.status(401).json({success: false, message: 'You do not have the required role to access this resource' });
    }

    return next();
  };
}

function requirePermission(permission) {
  return async (req, res, next) => {
    const authError = ensureAuthenticated(req, next);
    if (authError) return authError;

    // Check if user has revoked this permission
    // This ensures revoked permissions override role and direct permissions
    if (req.userPermissionInfo && req.userPermissionInfo.revokedPermissions) {
      if (req.userPermissionInfo.revokedPermissions.includes(permission)) {
        return res.status(403).json({
          success: false,
          message: `Access denied. The permission '${permission}' has been revoked.`
        });
      }
    }

    // Check effective permissions (role + direct - revoked)
    // Use effective permissions from userPermissionInfo if available (more up-to-date)
    // Otherwise fall back to req.user.permissions (from authMiddleware)
    const permissions = req.userPermissionInfo?.effectivePermissions || req.user.permissions || [];
    
    if (!permissions.includes(permission)) {
      return res.status(403).json({
        success: false,
        message: `You do not have the required permission to access this resource: ${permission}`
      });
    }

    return next();
  };
}

function requireAnyPermission(permissionList) {
  const required = Array.isArray(permissionList) ? permissionList : [permissionList];

  return async (req, res, next) => {
    const authError = ensureAuthenticated(req, next);
    if (authError) return authError;

    // Check if all required permissions are revoked
    if (req.userPermissionInfo && req.userPermissionInfo.revokedPermissions) {
      const allRevoked = required.every(perm => req.userPermissionInfo.revokedPermissions.includes(perm));
      if (allRevoked) {
        return res.status(403).json({
          success: false,
          message: `Access denied. All required permissions have been revoked: ${required.join(', ')}`
        });
      }
    }

    // Check effective permissions
    const permissions = req.userPermissionInfo?.effectivePermissions || req.user.permissions || [];
    const allowed = required.some(permission => permissions.includes(permission));

    if (!allowed) {
      return res.status(403).json({
        success: false,
        message: `You do not have the required permission to access this resource: ${required.join(', ')}`
      });
    }

    return next();
  };
}

function requireAllPermissions(permissionList) {
  const required = Array.isArray(permissionList) ? permissionList : [permissionList];

  return async (req, res, next) => {
    const authError = ensureAuthenticated(req, next);
    if (authError) return authError;

    // Check if any required permission is revoked
    if (req.userPermissionInfo && req.userPermissionInfo.revokedPermissions) {
      const hasRevoked = required.some(perm => req.userPermissionInfo.revokedPermissions.includes(perm));
      if (hasRevoked) {
        const revoked = required.filter(perm => req.userPermissionInfo.revokedPermissions.includes(perm));
        return res.status(403).json({
          success: false,
          message: `Access denied. The following permissions have been revoked: ${revoked.join(', ')}`
        });
      }
    }

    // Check effective permissions
    const permissions = req.userPermissionInfo?.effectivePermissions || req.user.permissions || [];
    const allowed = required.every(permission => permissions.includes(permission));

    if (!allowed) {
      return res.status(403).json({
        success: false,
        message: `You do not have the required permission to access this resource: ${required.join(', ')}`
      });
    }

    return next();
  };
}

module.exports = {
  requireRoles,
  requirePermission,
  requireAnyPermission,
  requireAllPermissions
};


