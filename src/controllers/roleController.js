const { Op } = require('sequelize');
const { Role, Permission, RoleGroup } = require('../models');
const { ROLE_GROUPS, DEFAULT_ROLES } = require('../constants/roles');

// Protected system roles that cannot be modified
const protectedSystemRoles = new Set([
  DEFAULT_ROLES.SUPER_ADMIN,
  DEFAULT_ROLES.ADMIN
]);

// Protected role names that cannot be used for custom roles
const protectedRoleNames = new Set([
  DEFAULT_ROLES.SUPER_ADMIN,
  DEFAULT_ROLES.ADMIN,
  DEFAULT_ROLES.MANAGER,
  DEFAULT_ROLES.EDITOR,
  DEFAULT_ROLES.APPROVER
]);

// Role include configuration for queries
const roleInclude = [
  {
    model: Permission,
    attributes: ['id', 'code', 'name', 'description', 'group_id']
  }
];

/**
 * Resolve role group ID based on tenant ID
 * @param {number|null} tenantId - Tenant ID (null for system roles)
 * @returns {Promise<number|null>} Role group ID
 */
async function resolveRoleGroup(tenantId) {
  const code = tenantId ? ROLE_GROUPS.TENANT_DEFAULT.code : ROLE_GROUPS.SYSTEM_DEFAULT.code;
  const group = await RoleGroup.findOne({ where: { code } });
  return group ? group.id : null;
}

/**
 * Get all roles available to the tenant
 */
const getAllRoles = async (req, res) => {
  try {
    const tenantId = req.tenant_id; // Set by tenantScopeMiddleware

    const where = {
      [Op.or]: [
        { tenant_id: tenantId }, // Tenant's own roles
        { tenant_id: null, is_system_role: true } // System roles (available to all tenants)
      ],
      name: { [Op.ne]: DEFAULT_ROLES.SUPER_ADMIN } // Exclude superAdmin
    };

    const roles = await Role.findAll({
      where,
      include: roleInclude,
      order: [['name', 'ASC']]
    });

    res.status(200).json({ roles });
  } catch (error) {
    console.error('Get roles error:', error);
    res.status(500).json({ message: 'Internal server error' });
  }
};

/**
 * Get role by ID
 */
const getRoleById = async (req, res) => {
  try {
    const { id } = req.params;
    const tenantId = req.tenant_id; // Set by tenantScopeMiddleware

    // Find role - tenant users can access their tenant's roles or system roles (except superAdmin)
    const where = {
      id,
      name: { [Op.ne]: DEFAULT_ROLES.SUPER_ADMIN }, // Exclude superAdmin
      [Op.or]: [
        { tenant_id: tenantId }, // Tenant's own roles
        { tenant_id: null, is_system_role: true } // System roles (available to all tenants)
      ]
    };

    const role = await Role.findOne({
      where,
      include: roleInclude
    });

    if (!role) {
      return res.status(404).json({ 
        message: 'Role not found or you do not have permission to view this role' 
      });
    }

    res.status(200).json({ role });
  } catch (error) {
    console.error('Get role error:', error);
    res.status(500).json({ message: 'Internal server error' });
  }
};

/**
 * Create a new role
 */
const createRole = async (req, res) => {
  try {
    const { name, description, permissions } = req.body;
    const tenantId = req.tenant_id; // Set by tenantScopeMiddleware

    // Validate that tenant users can only create tenant roles
    // System roles (tenant_id = null) can only be created by system admins
    // Since tenantScopeMiddleware requires tenant_id, all users here are tenant users
    // So we always create tenant roles
    const roleTenantId = tenantId;

    // Check if role name is protected
    if (protectedRoleNames.has(name)) {
      return res.status(400).json({ 
        message: `Role name '${name}' is reserved and cannot be used for custom roles` 
      });
    }

    // Check if role with same name already exists in the tenant
    const existingRole = await Role.findOne({
      where: {
        name,
        tenant_id: roleTenantId
      }
    });

    if (existingRole) {
      return res.status(400).json({ 
        message: 'Role with this name already exists in your tenant' 
      });
    }

    // Validate permissions exist
    const permissionRecords = await Permission.findAll({
      where: { code: { [Op.in]: permissions } }
    });

    if (permissionRecords.length === 0) {
      return res.status(400).json({ 
        message: 'No matching permissions found. Please provide valid permission codes.' 
      });
    }

    // Check if all provided permissions were found
    if (permissionRecords.length !== permissions.length) {
      const foundCodes = permissionRecords.map(p => p.code);
      const missingCodes = permissions.filter(code => !foundCodes.includes(code));
      return res.status(400).json({ 
        message: `Invalid permission codes: ${missingCodes.join(', ')}` 
      });
    }

    // Resolve role group for tenant roles
    const groupId = await resolveRoleGroup(roleTenantId);

    if (!groupId) {
      return res.status(500).json({ 
        message: 'Failed to resolve role group. Please contact support.' 
      });
    }

    // Create tenant role (tenant users can only create tenant roles)
    const role = await Role.create({
      name,
      description: description || null,
      tenant_id: roleTenantId,
      group_id: groupId,
      is_system_role: false, // Tenant users can only create tenant roles
      is_active: true
    });

    // Assign permissions to role
    await role.setPermissions(permissionRecords);

    // Fetch created role with permissions
    const created = await Role.findByPk(role.id, {
      include: roleInclude
    });

    res.status(201).json({
      message: 'Role created successfully',
      role: created
    });
  } catch (error) {
    console.error('Create role error:', error);
    
    // Handle Sequelize validation errors
    if (error.name === 'SequelizeValidationError' || error.name === 'SequelizeUniqueConstraintError') {
      const errors = error.errors || [];
      return res.status(400).json({
        message: 'Validation error',
        error: error.message,
        details: errors.map(err => ({ 
          field: err.path, 
          message: err.message, 
          value: err.value 
        }))
      });
    }
    
    res.status(500).json({ message: 'Internal server error' });
  }
};

/**
 * Update role
 */
const updateRole = async (req, res) => {
  try {
    const { id } = req.params;
    const { name, description, permissions, is_active } = req.body;
    const tenantId = req.tenant_id; // Set by tenantScopeMiddleware

    // Find role - tenant users can only update their tenant's roles or system roles
    const role = await Role.findOne({
      where: {
        id,
        [Op.or]: [
          { tenant_id: tenantId }, // Tenant's own roles
          { tenant_id: null, is_system_role: true } // System roles (available to all tenants)
        ]
      }
    });

    if (!role) {
      return res.status(404).json({ 
        message: 'Role not found or you do not have permission to update this role' 
      });
    }

    // Prevent modifying protected system roles (superAdmin, admin)
    if (!role.tenant_id && protectedSystemRoles.has(role.name)) {
      return res.status(403).json({ 
        message: 'Cannot modify protected system roles (superAdmin, admin)' 
      });
    }

    // If updating name, check if it's protected
    if (name && protectedRoleNames.has(name) && name !== role.name) {
      return res.status(400).json({ 
        message: `Role name '${name}' is reserved and cannot be used for custom roles` 
      });
    }

    // If updating name, check for duplicates in the same tenant
    if (name && name !== role.name) {
      const existingRole = await Role.findOne({
        where: {
          name,
          tenant_id: role.tenant_id || null,
          id: { [Op.ne]: id }
        }
      });

      if (existingRole) {
        return res.status(400).json({ 
          message: `Role with name '${name}' already exists` 
        });
      }
    }

    // Prepare updates (prevent changing tenant_id and is_system_role)
    const updates = {};
    if (name) updates.name = name.trim();
    if (description !== undefined) updates.description = description ? description.trim() : null;
    if (is_active !== undefined) updates.is_active = Boolean(is_active);

    // Update role fields
    if (Object.keys(updates).length > 0) {
      await role.update(updates);
    }

    // Update permissions if provided
    if (Array.isArray(permissions)) {
      if (permissions.length === 0) {
        return res.status(400).json({ 
          message: 'Permissions array cannot be empty. Use DELETE /roles/:id/permissions to remove all permissions.' 
        });
      }

      // Validate all permissions exist
      const permissionRecords = await Permission.findAll({
        where: { code: { [Op.in]: permissions } }
      });

      if (permissionRecords.length === 0) {
        return res.status(400).json({ 
          message: 'No matching permissions found. Please provide valid permission codes.' 
        });
      }

      // Check if all provided permissions were found
      if (permissionRecords.length !== permissions.length) {
        const foundCodes = permissionRecords.map(p => p.code);
        const missingCodes = permissions.filter(code => !foundCodes.includes(code));
        return res.status(400).json({ 
          message: `Invalid permission codes: ${missingCodes.join(', ')}` 
        });
      }

      // Replace all permissions (setPermissions replaces existing)
      await role.setPermissions(permissionRecords);
    }

    // Reload role with permissions
    await role.reload({ include: roleInclude });

    res.status(200).json({
      message: 'Role updated successfully',
      role
    });
  } catch (error) {
    console.error('Update role error:', error);
    
    // Handle Sequelize validation errors
    if (error.name === 'SequelizeValidationError' || error.name === 'SequelizeUniqueConstraintError') {
      const errors = error.errors || [];
      return res.status(400).json({
        message: 'Validation error',
        error: error.message,
        details: errors.map(err => ({ 
          field: err.path, 
          message: err.message, 
          value: err.value 
        }))
      });
    }
    
    res.status(500).json({ message: 'Internal server error' });
  }
};

/**
 * Delete role
 */
const deleteRole = async (req, res) => {
  try {
    const { id } = req.params;
    const tenantId = req.tenant_id; // Set by tenantScopeMiddleware

    // Find role - tenant users can only delete their tenant's roles
    const role = await Role.findOne({
      where: {
        id,
        tenant_id: tenantId // Only tenant's own roles can be deleted
      }
    });

    if (!role) {
      return res.status(404).json({ 
        message: 'Role not found or you do not have permission to delete this role. System roles cannot be deleted.' 
      });
    }

    // Prevent deleting protected system roles (shouldn't happen for tenant roles, but double-check)
    if (!role.tenant_id && protectedSystemRoles.has(role.name)) {
      return res.status(403).json({ 
        message: 'Cannot delete protected system roles (superAdmin, admin)' 
      });
    }

    // Prevent deleting protected role names (shouldn't happen for tenant roles, but double-check)
    if (protectedRoleNames.has(role.name)) {
      return res.status(403).json({ 
        message: `Cannot delete protected role '${role.name}'` 
      });
    }

    await role.destroy();

    res.status(200).json({
      message: 'Role deleted successfully'
    });
  } catch (error) {
    console.error('Delete role error:', error);
    
    // Handle foreign key constraint errors (role might be in use)
    if (error.name === 'SequelizeForeignKeyConstraintError') {
      return res.status(400).json({ 
        message: 'Cannot delete role. It is currently assigned to one or more users. Please reassign users to other roles first.' 
      });
    }
    
    res.status(500).json({ message: 'Internal server error' });
  }
};

/**
 * Add permissions to role
 */
const addPermissionsToRole = async (req, res) => {
  try {
    const { id } = req.params;
    const { permissions } = req.body;
    const tenantId = req.tenant_id; // Set by tenantScopeMiddleware

    if (!Array.isArray(permissions) || permissions.length === 0) {
      return res.status(400).json({ 
        message: 'Permissions array is required and cannot be empty' 
      });
    }

    // Find role - tenant users can only modify their tenant's roles or system roles
    const role = await Role.findOne({
      where: {
        id,
        [Op.or]: [
          { tenant_id: tenantId }, // Tenant's own roles
          { tenant_id: null, is_system_role: true } // System roles (available to all tenants)
        ]
      }
    });

    if (!role) {
      return res.status(404).json({ 
        message: 'Role not found or you do not have permission to modify this role' 
      });
    }

    // Prevent modifying protected system roles (superAdmin, admin)
    if (!role.tenant_id && protectedSystemRoles.has(role.name)) {
      return res.status(403).json({ 
        message: 'Cannot modify protected system roles (superAdmin, admin)' 
      });
    }

    // Validate permissions exist
    const permissionRecords = await Permission.findAll({
      where: { code: { [Op.in]: permissions } }
    });

    if (permissionRecords.length === 0) {
      return res.status(400).json({ 
        message: 'No matching permissions found. Please provide valid permission codes.' 
      });
    }

    // Check if all provided permissions were found
    if (permissionRecords.length !== permissions.length) {
      const foundCodes = permissionRecords.map(p => p.code);
      const missingCodes = permissions.filter(code => !foundCodes.includes(code));
      return res.status(400).json({ 
        message: `Invalid permission codes: ${missingCodes.join(', ')}` 
      });
    }

    // Add permissions (addPermissions adds to existing, doesn't replace)
    await role.addPermissions(permissionRecords);
    await role.reload({ include: roleInclude });

    res.status(200).json({
      message: 'Permissions added successfully',
      role
    });
  } catch (error) {
    console.error('Add permissions error:', error);
    res.status(500).json({ message: 'Internal server error' });
  }
};

/**
 * Revoke permissions from role
 */
const revokePermissionsFromRole = async (req, res) => {
  try {
    const { id } = req.params;
    const { permissions } = req.body;
    const tenantId = req.tenant_id; // Set by tenantScopeMiddleware

    if (!Array.isArray(permissions) || permissions.length === 0) {
      return res.status(400).json({ 
        message: 'Permissions array is required and cannot be empty' 
      });
    }

    // Find role - tenant users can only modify their tenant's roles or system roles
    const role = await Role.findOne({
      where: {
        id,
        [Op.or]: [
          { tenant_id: tenantId }, // Tenant's own roles
          { tenant_id: null, is_system_role: true } // System roles (available to all tenants)
        ]
      }
    });

    if (!role) {
      return res.status(404).json({ 
        message: 'Role not found or you do not have permission to modify this role' 
      });
    }

    // Prevent modifying protected system roles (superAdmin, admin)
    if (!role.tenant_id && protectedSystemRoles.has(role.name)) {
      return res.status(403).json({ 
        message: 'Cannot modify protected system roles (superAdmin, admin)' 
      });
    }

    // Validate permissions exist
    const permissionRecords = await Permission.findAll({
      where: { code: { [Op.in]: permissions } }
    });

    if (permissionRecords.length === 0) {
      return res.status(400).json({ 
        message: 'No matching permissions found. Please provide valid permission codes.' 
      });
    }

    // Check if all provided permissions were found
    if (permissionRecords.length !== permissions.length) {
      const foundCodes = permissionRecords.map(p => p.code);
      const missingCodes = permissions.filter(code => !foundCodes.includes(code));
      return res.status(400).json({ 
        message: `Invalid permission codes: ${missingCodes.join(', ')}` 
      });
    }

    // Remove permissions
    await role.removePermissions(permissionRecords);
    await role.reload({ include: roleInclude });

    res.status(200).json({
      message: 'Permissions revoked successfully',
      role
    });
  } catch (error) {
    console.error('Revoke permissions error:', error);
    res.status(500).json({ message: 'Internal server error' });
  }
};

module.exports = {
  getAllRoles,
  getRoleById,
  createRole,
  updateRole,
  deleteRole,
  addPermissionsToRole,
  revokePermissionsFromRole
};

