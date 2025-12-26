const { User, Role, Tenant } = require('../models');
const { DEFAULT_ROLES } = require('../constants/roles');
const { fetchAccessControl, getUserPermissions, assignRoleToUser } = require('../utils/accessControl');
const { getRedisClient } = require('../loaders/redis');

// ============================================================================
// Redis Cache Configuration
// ============================================================================

const CACHE_KEYS = {
  PROFILE: (userId) => `user:profile:${userId}`,
  USER_DETAILS: (userId) => `user:details:${userId}`,
  TENANT_USERS: (tenantId) => `tenant:${tenantId}:users`,
  ACCESS_CONTROL: (userId) => `user:access:${userId}`,
  PERMISSIONS: (userId) => `user:permissions:${userId}`
};

const CACHE_TTL = {
  PROFILE: 120,        // 2 minutes
  USER_DETAILS: 120,   // 2 minutes
  TENANT_USERS: 60,    // 1 minute
  ACCESS_CONTROL: 120,
  PERMISSIONS: 120
};

// ============================================================================
// Centralized Redis Helper Functions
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
 * Get cached data from Redis
 * @param {string} key - Redis key
 * @returns {Promise<Object|null>} Parsed JSON data or null
 */
const getCachedData = async (key) => {
  if (!key) return null;
  
  try {
    const redisClient = getRedisClient();
    const cached = await redisClient.get(key);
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
 * Invalidate a single cache key
 * @param {string} key - Redis key to delete
 * @returns {Promise<void>}
 */
const invalidateCache = async (keyOrPattern) => {
  if (!keyOrPattern) return;
  
  try {
    const redisClient = getRedisClient();
    
    if (keyOrPattern.includes('*')) {
      let cursor = 0;
      const keys = [];
      do {
        const result = await redisClient.scan(cursor, {
          MATCH: keyOrPattern,
          COUNT: 100
        });
        cursor = result.cursor;
        keys.push(...result.keys);
      } while (cursor !== 0);
      
      if (keys.length > 0) {
        await redisClient.del(keys);
      }
      return;
    }
    
    await redisClient.del(keyOrPattern);
  } catch (error) {
    // Graceful fallback
  }
};

/**
 * Invalidate all user-related caches for a specific user
 * @param {number} userId - User ID
 * @returns {Promise<void>}
 */
const invalidateUserCaches = async (userId) => {
  if (!userId) return;
  
  await Promise.allSettled([
    invalidateCache(CACHE_KEYS.PROFILE(userId)),
    invalidateCache(CACHE_KEYS.USER_DETAILS(userId)),
    invalidateCache(CACHE_KEYS.ACCESS_CONTROL(userId)),
    invalidateCache(CACHE_KEYS.PERMISSIONS(userId))
  ]);
};

/**
 * Invalidate tenant user list cache
 * @param {number} tenantId - Tenant ID
 * @returns {Promise<void>}
 */
const invalidateTenantUsersCache = async (tenantId) => {
  if (!tenantId) return;
  await invalidateCache(CACHE_KEYS.TENANT_USERS(tenantId));
};

/**
 * Fetch access control snapshot with caching
 */
const getAccessControlSnapshot = async (userId) => {
  const cacheKey = CACHE_KEYS.ACCESS_CONTROL(userId);
  const cached = await getCachedData(cacheKey);
  if (cached) {
    return cached;
  }

  const accessControl = await fetchAccessControl(userId);

  const snapshot = {
    role: accessControl.role
      ? {
          id: accessControl.role.id,
          name: accessControl.role.name,
          description: accessControl.role.description,
          is_system_role: accessControl.role.is_system_role,
          isSystem: accessControl.role.is_system_role
        }
      : null
  };

  await setCachedData(cacheKey, snapshot, CACHE_TTL.ACCESS_CONTROL);
  return snapshot;
};

/**
 * Fetch permissions with caching
 */
const getPermissionsSnapshot = async (userId) => {
  const cacheKey = CACHE_KEYS.PERMISSIONS(userId);
  const cached = await getCachedData(cacheKey);
  if (cached) {
    return cached;
  }

  const permissions = await getUserPermissions(userId);
  await setCachedData(cacheKey, permissions, CACHE_TTL.PERMISSIONS);
  return permissions;
};

/**
 * Get current user profile
 * Optimized with Redis caching
 */
const getProfile = async (req, res) => {
  try {
    const userId = req.user.id;
    const cacheKey = CACHE_KEYS.PROFILE(userId);

    // Try Redis cache first
    const cachedProfile = await getCachedData(cacheKey);
    if (cachedProfile) {
      return res.status(200).json(cachedProfile);
    }

    const accessSnapshotPromise = getAccessControlSnapshot(userId);
    // Cache miss - fetch from database
    const userRecord = await User.findOne({
      where: { id: userId },
      attributes: [
        'id',
        'email',
        'name',
        'phone_number',
        'profile_image',
        'tenant_id',
        'is_active',
        'twofa_enabled',
        'created_at',
        'updated_at'
      ],
      include: [
        {
          model: Tenant,
          attributes: ['id', 'name', 'domain', 'plan','timezone']
        }
      ]
    });

    if (!userRecord) {
      return res.status(404).json({ message: 'User not found' });
    }

    const accessSnapshot = await accessSnapshotPromise;

    const userPayload = userRecord.toJSON();
    const responsePayload = {
      user: userPayload,
      role: accessSnapshot.role
        ? {
            id: accessSnapshot.role.id,
            name: accessSnapshot.role.name,
            description: accessSnapshot.role.description,
            isSystem: accessSnapshot.role.isSystem ?? !!accessSnapshot.role.is_system_role
          }
        : null
    };

    // Cache the response (non-blocking)
    await setCachedData(cacheKey, responsePayload, CACHE_TTL.PROFILE);

    res.status(200).json(responsePayload);
  } catch (error) {
    console.error('Get profile error:', error);
    res.status(500).json({ message: 'Internal server error' });
  }
};

/**
 * Update current user profile
 * Invalidates relevant caches after update
 */
const updateProfile = async (req, res) => {
  try {
    const { name, phone_number, profile_image, email, password } = req.body;
    
    // Prevent email updates
    if (email !== undefined) {
      return res.status(400).json({ 
        success: false,
        message: 'Email cannot be updated. Please contact support if you need to change your email.' 
      });
    }

    const user = await User.findByPk(req.user.id, {
      attributes: ['id', 'tenant_id', 'name', 'email', 'phone_number', 'profile_image']
    });

    if (!user) {
      return res.status(404).json({ 
        success: false,
        message: 'User not found' 
      });
    }

    // Update only allowed fields
    const updateData = {};
    if (name !== undefined) updateData.name = name;
    if (phone_number !== undefined) updateData.phone_number = phone_number;
    if (profile_image !== undefined) updateData.profile_image = profile_image;
    if (password !== undefined && typeof password === 'string' && password.length > 0) updateData.password = password;

    await user.update(updateData);

    // Invalidate all user-related caches (non-blocking)
    await Promise.allSettled([
      invalidateUserCaches(user.id),
      invalidateTenantUsersCache(user.tenant_id)
    ]);

    res.status(200).json({
      success: true,
      message: 'Profile updated successfully',
      data: {
        user: {
          id: user.id,
          name: user.name,
          email: user.email,
          phone_number: user.phone_number,
          profile_image: user.profile_image
        }
      }
    });
  } catch (error) {
    console.error('Update profile error:', error);
    res.status(500).json({ 
      success: false,
      message: 'Internal server error' 
    });
  }
};

/**
 * Change user password
 * Invalidates user caches after password change
 */
const changePassword = async (req, res) => {
  try {
    const { current_password, new_password } = req.body;
    const user = await User.findByPk(req.user.id);

    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    // Verify current password
    const isPasswordValid = await user.isValidPassword(current_password);
    if (!isPasswordValid) {
      return res.status(401).json({ message: 'Current password is incorrect' });
    }

    // Update password
    user.password = new_password;
    await user.save();

    // Invalidate user caches (password change doesn't affect profile data, but cache for security)
    await invalidateUserCaches(user.id);

    res.status(200).json({ message: 'Password changed successfully' });
  } catch (error) {
    console.error('Change password error:', error);
    res.status(500).json({ message: 'Internal server error' });
  }
};

/**
 * Get all users in tenant (Admin only)
 * Optimized with Redis caching
 */
const getAllUsers = async (req, res) => {
  try {
    const tenantId = req.tenant_id;
    const cacheKey = CACHE_KEYS.TENANT_USERS(tenantId);

    // Try Redis cache first
    const cachedUsers = await getCachedData(cacheKey);
    if (cachedUsers) {
      return res.status(200).json(cachedUsers);
    }

    // Cache miss - fetch from database
    const users = await User.findAll({
      where: { tenant_id: tenantId },
      attributes: { exclude: ['password', 'twofa_secret', 'access_token', 'refresh_token', 'Role'] },
      include: [{ model: Role, attributes: ['id', 'name'] }]
    });

    const responsePayload = { users: users.map(u => u.toJSON()) };

    // Cache the response (non-blocking)
    await setCachedData(cacheKey, responsePayload, CACHE_TTL.TENANT_USERS);

    res.status(200).json(responsePayload);
  } catch (error) {
    console.error('Get users error:', error);
    res.status(500).json({ message: 'Internal server error' });
  }
};

/**
 * Get specific user in tenant (Admin only)
 * Optimized with Redis caching
 */
const getUserById = async (req, res) => {
  try {
    const { id } = req.params;
    const userId = parseInt(id, 10);
    const tenantId = req.tenant_id;
    const cacheKey = CACHE_KEYS.USER_DETAILS(userId);

    // Try Redis cache first
    const cachedUserDetails = await getCachedData(cacheKey);
    if (cachedUserDetails) {
      // Verify tenant match from cache
      if (cachedUserDetails.data?.user?.tenant_id === tenantId) {
        return res.status(200).json(cachedUserDetails);
      }
      // Tenant mismatch - invalidate and fetch fresh
      await invalidateCache(cacheKey);
    }
    
    // Cache miss or tenant mismatch - fetch from database
    const user = await User.findOne({
      where: { id: userId, tenant_id: tenantId },
      attributes: { exclude: ['password', 'twofa_secret', 'access_token', 'refresh_token'] },
      include: [
        { 
          model: Role, 
          attributes: ['id', 'name', 'description'] 
        },
        {
          model: Tenant,
          attributes: ['id', 'name', 'domain', 'plan','timezone']
        }
      ]
    });

    if (!user) {
      return res.status(404).json({ 
        success: false,
        message: 'User not found in this tenant' 
      });
    }

    const [accessSnapshot] = await Promise.all([
      getAccessControlSnapshot(user.id),
    ]);

    const responsePayload = { 
      success: true,
      message: 'User retrieved successfully',
      data: {
        user: user.toJSON(),
        role: accessSnapshot.role ? {
          id: accessSnapshot.role.id,
          name: accessSnapshot.role.name,
          description: accessSnapshot.role.description,
          isSystem: accessSnapshot.role.isSystem ?? !!accessSnapshot.role.is_system_role
        } : null
      }
    };

    // Cache the response (non-blocking)
    await setCachedData(cacheKey, responsePayload, CACHE_TTL.USER_DETAILS);

    res.status(200).json(responsePayload);
  } catch (error) {
    console.error('Get user error:', error);
    res.status(500).json({ 
      success: false,
      message: 'Internal server error' 
    });
  }
};

/**
 * Update user role (Admin only)
 * Invalidates relevant caches after role update
 */
const updateUserRole = async (req, res) => {
  try {
    const { id } = req.params;
    const { role_id } = req.body;

    // Find user
    const user = await User.findOne({
      where: { id, tenant_id: req.tenant_id },
      attributes: ['id', 'tenant_id', 'name', 'email']
    });

    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    // Find role
    const role = await Role.findByPk(role_id, {
      attributes: ['id', 'name']
    });
    if (!role) {
      return res.status(404).json({ message: 'Role not found' });
    }

    await assignRoleToUser(user.id, role.id, { makeDefault: true });

    // Invalidate all caches related to this user and tenant (non-blocking)
    await Promise.allSettled([
      invalidateUserCaches(user.id),
      invalidateTenantUsersCache(user.tenant_id)
    ]);

    res.status(200).json({
      message: 'User role updated successfully',
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role_id: role.id,
        role: role.name
      }
    });
  } catch (error) {
    console.error('Update user role error:', error);
    res.status(500).json({ message: 'Internal server error' });
  }
};

/**
 * Invite user to tenant (Admin only)
 * Invalidates tenant users cache after new user creation
 */
const inviteUser = async (req, res) => {
  try {
    const { email, name, role_id } = req.body;
    const tenantId = req.tenant_id;

    // Check if user already exists
    const existingUser = await User.findOne({ where: { email } });
    if (existingUser) {
      return res.status(400).json({ message: 'User already exists' });
    }

    // Generate temporary password
    const tempPassword = Math.random().toString(36).slice(-8);

    let resolvedRoleId = role_id;
    if (!resolvedRoleId) {
      const defaultRole = await Role.findOne({
        where: { name: DEFAULT_ROLES.EDITOR, tenant_id: null }
      });
      resolvedRoleId = defaultRole ? defaultRole.id : null;
    }

    // Create user (role will be assigned via user_roles table)
    const user = await User.create({
      email,
      name,
      password: tempPassword,
      tenant_id: tenantId
    });

    if (resolvedRoleId) {
      await assignRoleToUser(user.id, resolvedRoleId, { makeDefault: true });
    }

    // Invalidate tenant users cache (new user added) - non-blocking
    await invalidateTenantUsersCache(tenantId);

    // TODO: Send invitation email with temporary password

    res.status(201).json({
      message: 'User invited successfully',
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role_id: resolvedRoleId,
        temp_password: tempPassword // Only for development, remove in production
      }
    });
  } catch (error) {
    console.error('Invite user error:', error);
    res.status(500).json({ message: 'Internal server error' });
  }
};

/**
 * Soft delete (deactivate) a user in the current tenant
 */
const deleteUser = async (req, res) => {
  try {
    const { id } = req.params;
    const tenantId = req.tenant_id;

    // Prevent deleting yourself
    if (String(id) === String(req.user.id)) {
      return res.status(400).json({ message: 'You cannot remove your own account' });
    }

    const user = await User.findOne({
      where: { id, tenant_id: tenantId },
      attributes: ['id', 'tenant_id', 'is_active', 'name', 'email']
    });

    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    if (!user.is_active) {
      return res.status(200).json({ message: 'User already inactive' });
    }

    await user.update({ is_active: false });

    // Invalidate caches related to this user and tenant (non-blocking)
    await Promise.allSettled([
      invalidateUserCaches(user.id),
      invalidateTenantUsersCache(user.tenant_id)
    ]);

    return res.status(200).json({
      message: 'User removed (deactivated) successfully',
      user: { id: user.id, email: user.email, name: user.name, is_active: false }
    });
  } catch (error) {
    console.error('Delete user error:', error);
    return res.status(500).json({ message: 'Internal server error' });
  }
};

module.exports = {
  getProfile,
  updateProfile,
  changePassword,
  getAllUsers,
  getUserById,
  updateUserRole,
  inviteUser,
  deleteUser
};

