const { verifyAccessToken } = require('../utils/jwtUtils');
const { User, Role, Tenant } = require('../models');
const { fetchAccessControl, getUserPermissions } = require('../utils/accessControl');
const { getRedisClient } = require('../loaders/redis');

// ============================================================================
// Redis Cache Configuration
// ============================================================================

const CACHE_KEYS = {
  USER: (userId) => `auth:user:${userId}`,
  ACCESS: (userId) => `auth:access:${userId}`,
  PERMISSIONS: (userId) => `auth:permissions:${userId}`,
  TENANT_TZ: (tenantId) => `tenant:${tenantId}:timezone`
};

const CACHE_TTL = {
  USER: 5,          // 10 seconds
  ACCESS: 5,        // 5 seconds
  PERMISSIONS: 5,   // 10 seconds
  TENANT_TZ: 5      // 10 seconds
};

// ============================================================================
// Helper Utilities
// ============================================================================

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

const getCachedData = async (key) => {
  if (!key) return null;
  try {
    const redisClient = getRedisClient();
    const cached = await redisClient.get(key);
    return safeParseJSON(cached);
  } catch (_error) {
    return null;
  }
};

const setCachedData = async (key, value, ttl) => {
  if (!key || value === undefined || value === null) return;
  try {
    const redisClient = getRedisClient();
    await redisClient.set(
      key,
      JSON.stringify(value),
      { EX: ttl }
    );
  } catch (_error) {
    // Ignore cache write failures
  }
};

// ============================================================================
// Domain-specific Fetchers with Caching
// ============================================================================

const getUserSnapshot = async (userId) => {
  const cacheKey = CACHE_KEYS.USER(userId);
  const cached = await getCachedData(cacheKey);
  if (cached) {
    return cached;
  }

  const user = await User.findByPk(userId, {
    attributes: [
      'id',
      'email',
      'name',
      'tenant_id',
      'twofa_enabled',
      'is_active'
    ],
    raw: true
  });

  if (user) {
    await setCachedData(cacheKey, user, CACHE_TTL.USER);
  }

  return user;
};

const getTenantTimezone = async (tenantId) => {
  if (!tenantId) {
    return 'UTC';
  }

  const cacheKey = CACHE_KEYS.TENANT_TZ(tenantId);
  const cached = await getCachedData(cacheKey);
  if (cached && cached.timezone) {
    return cached.timezone;
  }

  try {
    const tenant = await Tenant.findByPk(tenantId, {
      attributes: ['id', 'timezone'],
      raw: true
    });

    const timezone = tenant && tenant.timezone ? tenant.timezone : 'UTC';
    await setCachedData(cacheKey, { timezone }, CACHE_TTL.TENANT_TZ);
    return timezone;
  } catch (error) {
    console.error('Error loading tenant timezone:', error);
    return 'UTC';
  }
};

const getAccessControlSnapshot = async (userId) => {
  const cacheKey = CACHE_KEYS.ACCESS(userId);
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
          tenant_id: accessControl.role.tenant_id
        }
      : null
  };

  await setCachedData(cacheKey, snapshot, CACHE_TTL.ACCESS);
  return snapshot;
};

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

// ============================================================================
// Middleware
// ============================================================================

const authMiddleware = async (req, res, next) => {
  try {
    const authHeader = req.headers.authorization;

    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ message: 'Unauthorized - No token provided' });
    }

    const token = authHeader.split(' ')[1];
    const decoded = verifyAccessToken(token);

    if (!decoded) {
      return res.status(401).json({ message: 'Unauthorized - Invalid token' });
    }

    const userSnapshot = await getUserSnapshot(decoded.id);

    if (!userSnapshot || !userSnapshot.is_active) {
      return res.status(401).json({ message: 'Unauthorized - User not found or inactive' });
    }

    const [tenantTimezone, accessSnapshot, permissions] = await Promise.all([
      getTenantTimezone(userSnapshot.tenant_id),
      getAccessControlSnapshot(userSnapshot.id),
      getPermissionsSnapshot(userSnapshot.id)
    ]);

    req.tenant_timezone = tenantTimezone;

    const activeRole = accessSnapshot.role;

    req.user = {
      id: userSnapshot.id,
      email: userSnapshot.email,
      name: userSnapshot.name,
      tenant_id: userSnapshot.tenant_id,
      role_id: activeRole ? activeRole.id : null,
      twofa_enabled: userSnapshot.twofa_enabled,
      role: activeRole
        ? {
            id: activeRole.id,
            name: activeRole.name,
            description: activeRole.description,
            isSystem: activeRole.is_system_role,
            tenantId: activeRole.tenant_id
          }
        : null,
      permissions
    };
    req.tenant_id = userSnapshot.tenant_id;

    next();
  } catch (error) {
    console.error('Auth middleware error:', error);
    return res.status(500).json({ message: 'Internal server error' });
  }
};

module.exports = authMiddleware;