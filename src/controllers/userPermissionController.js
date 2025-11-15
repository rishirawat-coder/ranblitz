const { User } = require('../models');
const {
  fetchAccessControl,
  getUserPermissions,
  grantDirectPermission,
  revokeDirectPermission,
  resetDirectPermissions,
  getPermissionsByCodes
} = require('../utils/accessControl');

/**
 * Get user permissions (role, direct, revoked, and effective)
 */
const getUserPermissionsDetails = async (req, res) => {
  try {
    const { userId } = req.params;
    const tenantId = req.user.tenant_id;

    // Find user in the same tenant
    const user = await User.findOne({
      where: { 
        id: userId,
        tenant_id: tenantId
      },
      attributes: ['id', 'name', 'email']
    });
    
    if (!user) {
      return res.status(404).json({ 
        success: false,
        message: 'User not found' 
      });
    }
    
    const accessControl = await fetchAccessControl(user.id);
    const permissions = await getUserPermissions(user.id);

    return res.status(200).json({
      success: true,
      data: {
        user_id: user.id,
        name: user.name,
        email: user.email,
        role: accessControl.role ? {
          id: accessControl.role.id,
          name: accessControl.role.name,
          description: accessControl.role.description
        } : null,
        role_permissions: (accessControl.rolePermissions || []).map(p => ({
          code: p.code,
          name: p.name,
          description: p.description
        })),
        direct_permissions: (accessControl.directPermissions || []).map(p => ({
          code: p.code,
          name: p.name,
          description: p.description
        })),
        revoked_permissions: (accessControl.revokedPermissions || []).map(p => ({
          code: p.code,
          name: p.name,
          description: p.description
        })),
        effective_permissions: permissions
      }
    });
  } catch (error) {
    console.error('Error getting user permissions:', error);
    return res.status(500).json({ 
      success: false,
      message: 'Failed to get user permissions' 
    });
  }
};

/**
 * Add direct permission to user
 */
const addDirectPermission = async (req, res) => {
  try {
    const { userId } = req.params;
    const { permission_code } = req.body;
    const tenantId = req.user.tenant_id;
    
    if (!permission_code) {
      return res.status(400).json({ 
        success: false,
        message: 'Permission code is required' 
      });
    }
    
    // Find user in the same tenant
    const user = await User.findOne({
      where: { 
        id: userId,
        tenant_id: tenantId
      }
    });
    
    if (!user) {
      return res.status(404).json({ 
        success: false,
        message: 'User not found' 
      });
    }
    
    // Validate permission code
    const permissionRecords = await getPermissionsByCodes([permission_code]);
    if (permissionRecords.length !== 1) {
      return res.status(400).json({ 
        success: false,
        message: 'Invalid permission code' 
      });
    }

    // Grant direct permission (this also removes from revoked if present)
    await grantDirectPermission(user.id, permissionRecords[0].id);
    
    // Get updated permissions
    const accessControl = await fetchAccessControl(user.id);
    const effectivePermissions = await getUserPermissions(user.id);

    return res.status(200).json({
      success: true,
      message: 'Direct permission added successfully',
      data: {
        user_id: user.id,
        permission: {
          code: permissionRecords[0].code,
          name: permissionRecords[0].name,
          description: permissionRecords[0].description
        },
        direct_permissions: (accessControl.directPermissions || []).map(p => p.code),
        effective_permissions: effectivePermissions
      }
    });
  } catch (error) {
    console.error('Error adding direct permission:', error);
    return res.status(500).json({ 
      success: false,
      message: 'Failed to add direct permission' 
    });
  }
};

/**
 * Revoke direct permission from user (adds to revoked permissions)
 */
const revokeDirectPermissionFromUser = async (req, res) => {
  try {
    const { userId } = req.params;
    const { permission_code } = req.body;
    const tenantId = req.user.tenant_id;
    
    if (!permission_code) {
      return res.status(400).json({ 
        success: false,
        message: 'Permission code is required' 
      });
    }
    
    // Find user in the same tenant
    const user = await User.findOne({
      where: { 
        id: userId,
        tenant_id: tenantId
      }
    });
    
    if (!user) {
      return res.status(404).json({ 
        success: false,
        message: 'User not found' 
      });
    }
    
    // Validate permission code
    const permissionRecords = await getPermissionsByCodes([permission_code]);
    if (permissionRecords.length !== 1) {
      return res.status(400).json({ 
        success: false,
        message: 'Invalid permission code' 
      });
    }

    // Revoke permission (removes from direct, adds to revoked)
    await revokeDirectPermission(user.id, permissionRecords[0].id);
    
    // Get updated permissions
    const accessControl = await fetchAccessControl(user.id);
    const effectivePermissions = await getUserPermissions(user.id);

    return res.status(200).json({
      success: true,
      message: 'Permission revoked successfully',
      data: {
        user_id: user.id,
        permission: {
          code: permissionRecords[0].code,
          name: permissionRecords[0].name,
          description: permissionRecords[0].description
        },
        revoked_permissions: (accessControl.revokedPermissions || []).map(p => p.code),
        effective_permissions: effectivePermissions
      }
    });
  } catch (error) {
    console.error('Error revoking permission:', error);
    return res.status(500).json({ 
      success: false,
      message: 'Failed to revoke permission' 
    });
  }
};

/**
 * Add multiple direct permissions to user
 */
const addMultipleDirectPermissions = async (req, res) => {
  try {
    const { userId } = req.params;
    const { permission_codes } = req.body;
    const tenantId = req.user.tenant_id;
    
    if (!Array.isArray(permission_codes) || permission_codes.length === 0) {
      return res.status(400).json({ 
        success: false,
        message: 'Permission codes array is required and cannot be empty' 
      });
    }
    
    // Find user in the same tenant
    const user = await User.findOne({
      where: { 
        id: userId,
        tenant_id: tenantId
      }
    });
    
    if (!user) {
      return res.status(404).json({ 
        success: false,
        message: 'User not found' 
      });
    }
    
    // Validate all permission codes
    const permissionRecords = await getPermissionsByCodes(permission_codes);
    if (permissionRecords.length !== permission_codes.length) {
      const foundCodes = permissionRecords.map(p => p.code);
      const missingCodes = permission_codes.filter(code => !foundCodes.includes(code));
      return res.status(400).json({ 
        success: false,
        message: `Invalid permission codes: ${missingCodes.join(', ')}` 
      });
    }

    // Grant all direct permissions
    for (const permissionRecord of permissionRecords) {
      await grantDirectPermission(user.id, permissionRecord.id);
    }
    
    // Get updated permissions
    const accessControl = await fetchAccessControl(user.id);
    const effectivePermissions = await getUserPermissions(user.id);

    return res.status(200).json({
      success: true,
      message: 'Direct permissions added successfully',
      data: {
        user_id: user.id,
        added_permissions: permissionRecords.map(p => ({
          code: p.code,
          name: p.name,
          description: p.description
        })),
        direct_permissions: (accessControl.directPermissions || []).map(p => p.code),
        effective_permissions: effectivePermissions
      }
    });
  } catch (error) {
    console.error('Error adding multiple direct permissions:', error);
    return res.status(500).json({ 
      success: false,
      message: 'Failed to add direct permissions' 
    });
  }
};

/**
 * Revoke multiple permissions from user
 */
const revokeMultiplePermissions = async (req, res) => {
  try {
    const { userId } = req.params;
    const { permission_codes } = req.body;
    const tenantId = req.user.tenant_id;
    
    if (!Array.isArray(permission_codes) || permission_codes.length === 0) {
      return res.status(400).json({ 
        success: false,
        message: 'Permission codes array is required and cannot be empty' 
      });
    }
    
    // Find user in the same tenant
    const user = await User.findOne({
      where: { 
        id: userId,
        tenant_id: tenantId
      }
    });
    
    if (!user) {
      return res.status(404).json({ 
        success: false,
        message: 'User not found' 
      });
    }
    
    // Validate all permission codes
    const permissionRecords = await getPermissionsByCodes(permission_codes);
    if (permissionRecords.length !== permission_codes.length) {
      const foundCodes = permissionRecords.map(p => p.code);
      const missingCodes = permission_codes.filter(code => !foundCodes.includes(code));
      return res.status(400).json({ 
        success: false,
        message: `Invalid permission codes: ${missingCodes.join(', ')}` 
      });
    }

    // Revoke all permissions
    for (const permissionRecord of permissionRecords) {
      await revokeDirectPermission(user.id, permissionRecord.id);
    }
    
    // Get updated permissions
    const accessControl = await fetchAccessControl(user.id);
    const effectivePermissions = await getUserPermissions(user.id);

    return res.status(200).json({
      success: true,
      message: 'Permissions revoked successfully',
      data: {
        user_id: user.id,
        revoked_permissions: permissionRecords.map(p => ({
          code: p.code,
          name: p.name,
          description: p.description
        })),
        revoked_permissions_list: (accessControl.revokedPermissions || []).map(p => p.code),
        effective_permissions: effectivePermissions
      }
    });
  } catch (error) {
    console.error('Error revoking multiple permissions:', error);
    return res.status(500).json({ 
      success: false,
      message: 'Failed to revoke permissions' 
    });
  }
};

/**
 * Reset all direct permissions for user (replaces existing)
 */
const resetUserDirectPermissions = async (req, res) => {
  try {
    const { userId } = req.params;
    const { permission_codes } = req.body;
    const tenantId = req.user.tenant_id;
    
    if (!Array.isArray(permission_codes)) {
      return res.status(400).json({ 
        success: false,
        message: 'Permission codes must be an array (can be empty to remove all)' 
      });
    }
    
    // Find user in the same tenant
    const user = await User.findOne({
      where: { 
        id: userId,
        tenant_id: tenantId
      }
    });
    
    if (!user) {
      return res.status(404).json({ 
        success: false,
        message: 'User not found' 
      });
    }
    
    let permissionIds = [];
    
    if (permission_codes.length > 0) {
      // Validate all permission codes
      const permissionRecords = await getPermissionsByCodes(permission_codes);
      if (permissionRecords.length !== permission_codes.length) {
        const foundCodes = permissionRecords.map(p => p.code);
        const missingCodes = permission_codes.filter(code => !foundCodes.includes(code));
        return res.status(400).json({ 
          success: false,
          message: `Invalid permission codes: ${missingCodes.join(', ')}` 
        });
      }
      permissionIds = permissionRecords.map(record => record.id);
    }

    // Reset all direct permissions
    await resetDirectPermissions(user.id, permissionIds);
    
    // Get updated permissions
    const accessControl = await fetchAccessControl(user.id);
    const effectivePermissions = await getUserPermissions(user.id);
    
    return res.status(200).json({
      success: true,
      message: 'User direct permissions reset successfully',
      data: {
        user_id: user.id,
        direct_permissions: (accessControl.directPermissions || []).map(p => p.code),
        effective_permissions: effectivePermissions
      }
    });
  } catch (error) {
    console.error('Error resetting user permissions:', error);
    return res.status(500).json({ 
      success: false,
      message: 'Failed to reset user permissions' 
    });
  }
};

module.exports = {
  getUserPermissionsDetails,
  addDirectPermission,
  revokeDirectPermissionFromUser,
  addMultipleDirectPermissions,
  revokeMultiplePermissions,
  resetUserDirectPermissions
};

