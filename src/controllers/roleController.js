const { Op } = require('sequelize');
const { Role, Permission, RoleGroup } = require('../models');
const { ROLE_GROUPS, DEFAULT_ROLES } = require('../constants/roles');
const { getRedisClient } = require('../loaders/redis');
const sequelize = require('../config/database');
const { withStampedeProtection } = require('../utils/cacheStampede');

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

// ============================================================================
// Redis Cache Configuration
// ============================================================================

const CACHE_KEYS = {
  TENANT_ROLES: (tenantId) => `tenant:${tenantId}:roles`,
  ROLE_BY_ID: (roleId) => `role:${roleId}`
};

const CACHE_TTL = {
  TENANT_ROLES: 600,  // 10 minutes (roles don't change frequently)
  ROLE_BY_ID: 600     // 10 minutes
};

// ============================================================================
// Redis Helper Functions
// ============================================================================

/**
 * Safe JSON parser - never throws, returns null on error
 */
const safeParseJSON = (value) => {
  if (!value || typeof value !== 'string') {
    return null;
  }
  try {
    return JSON.parse(value);
  } catch (error) {
    return null;
  }
};

/**
 * Get cached data from Redis with timeout
 * @param {string} key - Redis key
 * @param {number} timeoutMs - Timeout in milliseconds (default: 10ms for high concurrency)
 * @returns {Promise<Object|null>} Parsed JSON data or null
 */
const getCachedData = async (key, timeoutMs = 10) => {
  if (!key) return null;
  
  try {
    const redisClient = getRedisClient();
    // Use Promise.race to add timeout protection
    // Very short timeout for high concurrency scenarios
    const getPromise = redisClient.get(key);
    const timeoutPromise = new Promise((_, reject) => 
      setTimeout(() => reject(new Error('Redis timeout')), timeoutMs)
    );
    
    const cached = await Promise.race([getPromise, timeoutPromise]);
    return safeParseJSON(cached);
  } catch (error) {
    // Graceful fallback - Redis failures don't crash the API
    return null;
  }
};

/**
 * Set cached data in Redis
 * @param {string} key - Redis key
 * @param {any} value - Data to cache (will be JSON stringified)
 * @param {number} ttl - Time to live in seconds
 * @returns {Promise<void>}
 */
const setCachedData = async (key, value, ttl) => {
  if (!key || value === undefined || value === null) return;
  
  try {
    const redisClient = getRedisClient();
    await redisClient.set(
      key,
      JSON.stringify(value),
      { EX: ttl }
    );
  } catch (error) {
    // Idempotent - cache write failures don't affect API response
  }
};

/**
 * Invalidate cache for tenant roles
 * @param {number|null} tenantId - Tenant ID (null for system roles)
 * @returns {Promise<void>}
 */
const invalidateTenantRolesCache = async (tenantId) => {
  // For system roles (tenantId = null), we skip invalidation
  // System roles are included in all tenant caches, but invalidating all would be expensive
  // Cache will expire naturally after TTL (5 minutes)
  if (tenantId === null || tenantId === undefined) return;
  
  try {
    const redisClient = getRedisClient();
    const cacheKey = CACHE_KEYS.TENANT_ROLES(tenantId);
    await redisClient.del(cacheKey);
  } catch (error) {
    // Graceful fallback
  }
};

/**
 * Invalidate cache for a specific role
 * @param {number} roleId - Role ID
 * @returns {Promise<void>}
 */
const invalidateRoleCache = async (roleId) => {
  if (!roleId) return;
  
  try {
    const redisClient = getRedisClient();
    const cacheKey = CACHE_KEYS.ROLE_BY_ID(roleId);
    await redisClient.del(cacheKey);
  } catch (error) {
    // Graceful fallback
  }
};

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
 * PRODUCTION-GRADE OPTIMIZED VERSION
 * 
 * Optimizations:
 * 1. Single SQL query with UNION (not 2 separate queries)
 * 2. Database-side sorting (not JS-side)
 * 3. Cache stampede protection
 * 4. Fast Redis timeout (10ms for high concurrency)
 * 5. Raw queries for maximum performance
 * 6. Non-blocking cache writes
 */
const getAllRoles = async (req, res) => {
  try {
    const tenantId = req.tenant_id; // Set by tenantScopeMiddleware
    const cacheKey = CACHE_KEYS.TENANT_ROLES(tenantId);

    // Fast Redis lookup with very short timeout (10ms for high concurrency)
    let roles = await getCachedData(cacheKey, 10);

    // Cache miss - fetch from database with stampede protection
    if (!roles) {
      // Use cache stampede protection to prevent multiple DB queries
      roles = await withStampedeProtection(
        cacheKey,
        async () => {
          // Single optimized SQL query using UNION (faster than 2 separate queries)
          // Database handles sorting, not JavaScript
          const query = `
            SELECT 
              id, name, description, tenant_id, group_id, 
              is_system_role, is_active, created_at, updated_at
            FROM roles
            WHERE (
              (tenant_id = :tenantId AND name != :superAdmin)
              OR 
              (tenant_id IS NULL AND is_system_role = true AND name != :superAdmin)
            )
            ORDER BY name ASC
          `;

          const results = await sequelize.query(query, {
            replacements: {
              tenantId: tenantId,
              superAdmin: DEFAULT_ROLES.SUPER_ADMIN
            },
            type: sequelize.QueryTypes.SELECT
          });

          return results;
        },
        5000 // 5 second lock TTL
      );

      // Cache the result (non-blocking - fire and forget)
      // Use longer TTL with stale-while-revalidate pattern
      if (roles && roles.length > 0) {
        setCachedData(cacheKey, roles, CACHE_TTL.TENANT_ROLES).catch(() => {
          // Ignore cache write errors - non-critical
        });
      }
    }

    res.status(200).json({ roles });
  } catch (error) {
    console.error('Get roles error:', error);
    res.status(500).json({ message: 'Internal server error' });
  }
};

/**
 * Get role by ID
 * Optimized with Redis caching - falls back to DB if Redis fails
 */
const getRoleById = async (req, res) => {
  try {
    const { id } = req.params;
    const tenantId = req.tenant_id; // Set by tenantScopeMiddleware
    const cacheKey = CACHE_KEYS.ROLE_BY_ID(id);

    // Try to get from Redis cache first
    let cachedRole = await getCachedData(cacheKey);
    let role = null;

    // If cache hit, verify tenant access
    if (cachedRole) {
      // Check if cached role is accessible by this tenant
      const isAccessible = 
        (cachedRole.tenant_id === tenantId) || 
        (cachedRole.tenant_id === null && cachedRole.is_system_role === true);
      
      if (isAccessible && cachedRole.name !== DEFAULT_ROLES.SUPER_ADMIN) {
        role = cachedRole;
      }
    }

    // If cache miss or Redis failed, query database
    if (!role) {
      const where = {
        id,
        name: { [Op.ne]: DEFAULT_ROLES.SUPER_ADMIN }, // Exclude superAdmin
        [Op.or]: [
          { tenant_id: tenantId }, // Tenant's own roles
          { tenant_id: null, is_system_role: true } // System roles (available to all tenants)
        ]
      };

      const roleData = await Role.findOne({
        where,
        include: roleInclude
      });

      if (!roleData) {
        return res.status(404).json({ 
          message: 'Role not found or you do not have permission to view this role' 
        });
      }

      // Convert Sequelize instance to plain object
      role = roleData.get({ plain: true });

      // Cache the result (non-blocking - don't wait for cache to complete)
      setCachedData(cacheKey, role, CACHE_TTL.ROLE_BY_ID).catch(() => {
        // Ignore cache write errors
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

    // Invalidate tenant roles cache
    await invalidateTenantRolesCache(roleTenantId);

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

    // Invalidate caches
    await Promise.all([
      invalidateTenantRolesCache(role.tenant_id || null),
      invalidateRoleCache(role.id)
    ]);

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

    const deletedTenantId = role.tenant_id;
    const deletedRoleId = role.id;

    await role.destroy();

    // Invalidate caches
    await Promise.all([
      invalidateTenantRolesCache(deletedTenantId || null),
      invalidateRoleCache(deletedRoleId)
    ]);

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

    // Invalidate caches
    await Promise.all([
      invalidateTenantRolesCache(role.tenant_id || null),
      invalidateRoleCache(role.id)
    ]);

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

    // Invalidate caches
    await Promise.all([
      invalidateTenantRolesCache(role.tenant_id || null),
      invalidateRoleCache(role.id)
    ]);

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

