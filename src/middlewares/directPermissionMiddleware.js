const { getUserPermissions, fetchAccessControl } = require('../utils/accessControl');

/**
 * Middleware to check if user has a specific permission (including direct permissions)
 * This middleware explicitly checks direct permissions and revoked permissions
 * 
 * @param {string|string[]} requiredPermission - Single permission code or array of permission codes
 * @param {Object} options - Options for permission checking
 * @param {boolean} options.requireAll - If true, requires all permissions. If false (default), requires any permission
 * @param {boolean} options.checkDirectOnly - If true, only checks direct permissions (ignores role permissions)
 * @returns {Function} Express middleware function
 */
const requireDirectPermission = (requiredPermission, options = {}) => {
  const { requireAll = false, checkDirectOnly = false } = options;
  const requiredPermissions = Array.isArray(requiredPermission) 
    ? requiredPermission 
    : [requiredPermission];

  return async (req, res, next) => {
    try {
      // Ensure user is authenticated
      if (!req.user || !req.user.id) {
        return res.status(401).json({
          success: false,
          message: 'Unauthorized - Authentication required'
        });
      }

      const userId = req.user.id;

      // Fetch access control to get direct and revoked permissions
      const accessControl = await fetchAccessControl(userId);
      
      // Get all user permissions (includes role + direct - revoked)
      const userPermissions = await getUserPermissions(userId);

      // Check revoked permissions first - if any required permission is revoked, deny access
      const revokedPermissionCodes = (accessControl.revokedPermissions || []).map(p => p.code);
      const hasRevokedPermission = requiredPermissions.some(perm => revokedPermissionCodes.includes(perm));
      
      if (hasRevokedPermission) {
        const revoked = requiredPermissions.filter(perm => revokedPermissionCodes.includes(perm));
        return res.status(403).json({
          success: false,
          message: `Access denied. The following permissions have been revoked: ${revoked.join(', ')}`,
          revoked_permissions: revoked
        });
      }

      // If checkDirectOnly is true, only check direct permissions
      if (checkDirectOnly) {
        const directPermissionCodes = (accessControl.directPermissions || []).map(p => p.code);
        
        if (requireAll) {
          const hasAll = requiredPermissions.every(perm => directPermissionCodes.includes(perm));
          if (!hasAll) {
            const missing = requiredPermissions.filter(perm => !directPermissionCodes.includes(perm));
            return res.status(403).json({
              success: false,
              message: `Access denied. Missing required direct permissions: ${missing.join(', ')}`,
              required_permissions: requiredPermissions,
              missing_permissions: missing
            });
          }
        } else {
          const hasAny = requiredPermissions.some(perm => directPermissionCodes.includes(perm));
          if (!hasAny) {
            return res.status(403).json({
              success: false,
              message: `Access denied. Requires at least one of the following direct permissions: ${requiredPermissions.join(', ')}`,
              required_permissions: requiredPermissions
            });
          }
        }
      } else {
        // Check effective permissions (role + direct - revoked)
        if (requireAll) {
          const hasAll = requiredPermissions.every(perm => userPermissions.includes(perm));
          if (!hasAll) {
            const missing = requiredPermissions.filter(perm => !userPermissions.includes(perm));
            return res.status(403).json({
              success: false,
              message: `Access denied. Missing required permissions: ${missing.join(', ')}`,
              required_permissions: requiredPermissions,
              missing_permissions: missing,
              user_permissions: userPermissions
            });
          }
        } else {
          const hasAny = requiredPermissions.some(perm => userPermissions.includes(perm));
          if (!hasAny) {
            return res.status(403).json({
              success: false,
              message: `Access denied. Requires at least one of the following permissions: ${requiredPermissions.join(', ')}`,
              required_permissions: requiredPermissions,
              user_permissions: userPermissions
            });
          }
        }
      }

      // Attach permission info to request for use in controllers
      req.userPermissionCheck = {
        required: requiredPermissions,
        hasAll: requireAll,
        checkDirectOnly,
        userPermissions,
        directPermissions: (accessControl.directPermissions || []).map(p => p.code),
        revokedPermissions: revokedPermissionCodes
      };

      next();
    } catch (error) {
      console.error('Direct permission middleware error:', error);
      return res.status(500).json({
        success: false,
        message: 'Internal server error while checking permissions'
      });
    }
  };
};

/**
 * Middleware to check if user has any of the required permissions (OR logic)
 * @param {string|string[]} permissions - Permission code(s) to check
 * @returns {Function} Express middleware function
 */
const requireAnyDirectPermission = (permissions) => {
  return requireDirectPermission(permissions, { requireAll: false });
};

/**
 * Middleware to check if user has all of the required permissions (AND logic)
 * @param {string|string[]} permissions - Permission code(s) to check
 * @returns {Function} Express middleware function
 */
const requireAllDirectPermissions = (permissions) => {
  return requireDirectPermission(permissions, { requireAll: true });
};

/**
 * Middleware to check if user has direct permission (ignores role permissions)
 * @param {string|string[]} permissions - Permission code(s) to check
 * @returns {Function} Express middleware function
 */
const requireDirectPermissionOnly = (permissions) => {
  return requireDirectPermission(permissions, { checkDirectOnly: true });
};

module.exports = {
  requireDirectPermission,
  requireAnyDirectPermission,
  requireAllDirectPermissions,
  requireDirectPermissionOnly
};

