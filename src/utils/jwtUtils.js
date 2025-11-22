const jwt = require('jsonwebtoken');
const { User } = require('../models');
const { getRedisClient } = require('../loaders/redis');

const REFRESH_TOKEN_CACHE_PREFIX = 'refresh_token:';

const removeRefreshTokenFromCache = async (token) => {
  if (!token) {
    return;
  }

  try {
    const redisClient = getRedisClient();
    await redisClient.del(`${REFRESH_TOKEN_CACHE_PREFIX}${token}`);
  } catch (error) {
    // Redis might not be initialised or reachable; ignore cache errors
  }
};

const clearUserTokens = async (whereClause) => {
  if (!whereClause) {
    return;
  }

  try {
    await User.update(
      { access_token: null, refresh_token: null },
      { where: whereClause }
    );
  } catch (error) {
    console.error('Error clearing user tokens:', error);
  }
};

/**
 * Generate access and refresh tokens for a user
 * @param {Object} user - User object
 * @returns {Object} Object containing access and refresh tokens
 */
const generateTokens = (user, extras = {}) => {
  // Create payload with essential user data
  const payload = {
    id: user.id,
    email: user.email,
    tenant_id: user.tenant_id,
    role_id: extras.role ? extras.role.id : null,
    twofa_enabled: user.twofa_enabled
  };

  if (extras.role) {
    payload.role = extras.role;
  }

  if (Array.isArray(extras.permissions)) {
    payload.permissions = extras.permissions;
  }

  // Generate access token (short-lived)
  const accessToken = jwt.sign(
    payload,
    process.env.JWT_ACCESS_SECRET,
    { expiresIn: process.env.JWT_ACCESS_EXPIRATION || '7d' }
  );

  // Generate refresh token (long-lived)
  const refreshToken = jwt.sign(
    { id: user.id },
    process.env.JWT_REFRESH_SECRET,
    { expiresIn: process.env.JWT_REFRESH_EXPIRATION || '30d' }
  );

  return { accessToken, refreshToken };
};

/**
 * Verify access token
 * @param {string} token - JWT access token
 * @returns {Object|null} Decoded token payload or null if invalid
 */
const verifyAccessToken = (token) => {
  try {
    return jwt.verify(token, process.env.JWT_ACCESS_SECRET);
  } catch (error) {
    return null;
  }
};

/**
 * Verify refresh token
 * @param {string} token - JWT refresh token
 * @returns {Object|null} Decoded token payload or null if invalid
 */
const verifyRefreshToken = (token) => {
  try {
    // Verify token signature and expiration
    const decoded = jwt.verify(token, process.env.JWT_REFRESH_SECRET);
    return decoded;
  } catch (error) {
    return null;
  }
};

/**
 * Revoke a refresh token (no-op since we're not using Redis)
 * @param {string} token - JWT refresh token to revoke
 */
const revokeRefreshToken = async (token) => {
  if (!token) {
    return;
  }

  await clearUserTokens({ refresh_token: token });
  await removeRefreshTokenFromCache(token);
};

/**
 * Revoke all refresh tokens for a user (no-op since we're not using Redis)
 * @param {string} userId - User ID
 */
const revokeAllUserTokens = async (userId) => {
  if (!userId) {
    return;
  }

  try {
    const user = await User.findByPk(userId, { attributes: ['refresh_token'] });
    const token = user?.refresh_token;

    await clearUserTokens({ id: userId });

    if (token) {
      await removeRefreshTokenFromCache(token);
    }
  } catch (error) {
    console.error('Error revoking tokens for user:', error);
  }
};

module.exports = {
  generateTokens,
  verifyAccessToken,
  verifyRefreshToken,
  revokeRefreshToken,
  revokeAllUserTokens
};