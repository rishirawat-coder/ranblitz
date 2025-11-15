const jwt = require('jsonwebtoken');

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
  // Token revocation is handled by JWT expiration
  // If needed, can be implemented with database token blacklist
};

/**
 * Revoke all refresh tokens for a user (no-op since we're not using Redis)
 * @param {string} userId - User ID
 */
const revokeAllUserTokens = async (userId) => {
  // Token revocation is handled by JWT expiration
  // If needed, can be implemented with database token blacklist
};

module.exports = {
  generateTokens,
  verifyAccessToken,
  verifyRefreshToken,
  revokeRefreshToken,
  revokeAllUserTokens
};