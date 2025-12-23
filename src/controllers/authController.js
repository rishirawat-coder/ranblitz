const jwt = require('jsonwebtoken');
const { User, Tenant, Role, Invitation } = require('../models');
const sequelize = require('../config/database');
const { generateTokens, verifyRefreshToken, revokeRefreshToken, revokeAllUserTokens } = require('../utils/jwtUtils');
const { generateOTP, storeOTP, verifyOTP } = require('../utils/otpService');
const { sendOTPEmail, sendPasswordResetEmail } = require('../utils/emailService');
const { DEFAULT_ROLES } = require('../constants/roles');
const { assignRoleToUser, getUserPermissions, fetchAccessControl } = require('../utils/accessControl');
const { assignDefaultFreePlan } = require('../utils/subscriptionUtils');
const { ensureTenantLateProfile } = require('../modules/social-integrations/utils/autoProfile');
const bcrypt = require('bcrypt');
const { getRedisClient } = require('../loaders/redis');

const LOGIN_REDIS_KEYS = {
  USER: (email) => `auth:login:user:${email}`,
  ACCESS_SNAPSHOT: (userId) => `auth:login:access:${userId}`
};

const LOGIN_CACHE_TTL = {
  USER: 300, // 5 minutes
  NEGATIVE: 60, // 1 minute
  ACCESS: 120 // 2 minutes
};

const normalizeEmail = (email) => (typeof email === 'string' ? email.trim().toLowerCase() : '');

const safeParseJSON = (value) => {
  if (!value) {
    return null;
  }
  try {
    return JSON.parse(value);
  } catch (error) {
    return null;
  }
};

const serializeUserForCache = (user) => {
  if (!user) {
    return null;
  }

  const plain = typeof user.get === 'function' ? user.get({ plain: true }) : user;

  if (!plain || !plain.id || !plain.email) {
    return null;
  }

  return {
    id: plain.id,
    email: plain.email,
    password: plain.password,
    name: plain.name,
    tenant_id: plain.tenant_id,
    twofa_enabled: !!plain.twofa_enabled,
    is_active: plain.is_active !== undefined ? plain.is_active : true,
    phone_number: plain.phone_number ?? null,
    access_token: plain.access_token ?? null,
    refresh_token: plain.refresh_token ?? null
  };
};

async function cacheLoginUserRecord(email, user) {
  const normalizedEmail = normalizeEmail(email || user?.email);
  const payloadUser = serializeUserForCache(user);

  if (!normalizedEmail || !payloadUser) {
    return;
  }

  try {
    const redisClient = getRedisClient();
    await redisClient.set(
      LOGIN_REDIS_KEYS.USER(normalizedEmail),
      JSON.stringify({ exists: true, user: payloadUser }),
      { EX: LOGIN_CACHE_TTL.USER }
    );
  } catch (error) {
    // Ignore Redis errors to keep request flow healthy
  }
}

async function cacheLoginUserMiss(email) {
  const normalizedEmail = normalizeEmail(email);
  if (!normalizedEmail) {
    return;
  }

  try {
    const redisClient = getRedisClient();
    await redisClient.set(
      LOGIN_REDIS_KEYS.USER(normalizedEmail),
      JSON.stringify({ exists: false }),
      { EX: LOGIN_CACHE_TTL.NEGATIVE }
    );
  } catch (error) {
    // Ignore Redis errors to keep request flow healthy
  }
}

async function getCachedLoginUser(email) {
  const normalizedEmail = normalizeEmail(email);
  if (!normalizedEmail) {
    return null;
  }

  try {
    const redisClient = getRedisClient();
    const cached = await redisClient.get(LOGIN_REDIS_KEYS.USER(normalizedEmail));
    return safeParseJSON(cached);
  } catch (error) {
    return null;
  }
}

async function invalidateLoginUserCache(email) {
  const normalizedEmail = normalizeEmail(email);
  if (!normalizedEmail) {
    return;
  }

  try {
    const redisClient = getRedisClient();
    await redisClient.del(LOGIN_REDIS_KEYS.USER(normalizedEmail));
  } catch (error) {
    // Ignore Redis errors
  }
}

const derivePermissions = (accessControl) => {
  if (!accessControl) {
    return [];
  }

  const permissionCodes = new Set();

  const addPermissions = (permissions = []) => {
    permissions.forEach((permission) => {
      const code = permission?.code ?? permission?.dataValues?.code;
      if (code) {
        permissionCodes.add(code);
      }
    });
  };

  const removePermissions = (permissions = []) => {
    permissions.forEach((permission) => {
      const code = permission?.code ?? permission?.dataValues?.code;
      if (code) {
        permissionCodes.delete(code);
      }
    });
  };

  addPermissions(accessControl.rolePermissions);
  addPermissions(accessControl.directPermissions);
  removePermissions(accessControl.revokedPermissions);

  return Array.from(permissionCodes);
};

async function getRoleAndPermissionsSnapshot(userId) {
  if (!userId) {
    return { roleName: null, permissions: [] };
  }

  const cacheKey = LOGIN_REDIS_KEYS.ACCESS_SNAPSHOT(userId);

  try {
    const redisClient = getRedisClient();
    const cached = await redisClient.get(cacheKey);
    const parsed = safeParseJSON(cached);
    if (parsed) {
      return parsed;
    }
  } catch (error) {
    // Ignore cache read errors
  }

  const accessControl = await fetchAccessControl(userId);

  const snapshot = {
    roleName: accessControl?.role ? accessControl.role.name : null,
    permissions: derivePermissions(accessControl)
  };

  try {
    const redisClient = getRedisClient();
    await redisClient.set(cacheKey, JSON.stringify(snapshot), { EX: LOGIN_CACHE_TTL.ACCESS });
  } catch (error) {
    // Ignore cache write errors
  }

  return snapshot;
}

async function invalidateAccessSnapshot(userId) {
  if (!userId) {
    return;
  }

  try {
    const redisClient = getRedisClient();
    await redisClient.del(LOGIN_REDIS_KEYS.ACCESS_SNAPSHOT(userId));
  } catch (error) {
    // Ignore cache errors
  }
}

/**
 * Register a new user with tenant
 */
const register = async (req, res) => {
  try {
    const { email, password, name, tenant_name, phone_number, country, timezone, timezone_code } = req.body;

    // Check if user already exists
    const existingUser = await User.findOne({ where: { email } });
    if (existingUser) {
      return res.status(400).json({ 
        success: false, 
        error: 'Email already registered' 
      });
    }

    // Normalize timezone to proper IANA format
    let normalizedTimezone = timezone || 'UTC';
    if (normalizedTimezone !== 'UTC' && typeof normalizedTimezone === 'string' && normalizedTimezone.includes('/')) {
      const parts = normalizedTimezone.split('/');
      normalizedTimezone = parts.map(part => part.charAt(0).toUpperCase() + part.slice(1).toLowerCase()).join('/');
    }

    // Create tenant
    const tenant = await Tenant.create({
      name: tenant_name || `${name}'s Workspace`,
      created_by: 0, // Temporary ID, will be updated after user creation
      plan: 'free',
      country: country || null,
      timezone: normalizedTimezone
    });

    // Get Admin role or create it if it doesn't exist
    const adminRole = await Role.findOne({ 
      where: { 
        name: DEFAULT_ROLES.ADMIN,
        tenant_id: null
      }
    });

    if (!adminRole) {
      return res.status(500).json({
        success: false,
        error: 'RBAC roles are not initialised. Please run the latest migrations.'
      });
    }
    
    // Create user (role will be assigned via user_roles table)
    const user = await User.create({
      email,
      password,
      name,
      phone_number,
      tenant_id: tenant.id
    });

    // Update tenant with correct user ID
    await Tenant.update(
      { created_by: user.id },
      { where: { id: tenant.id } }
    );

    await assignRoleToUser(user.id, adminRole.id, { makeDefault: true });

    // Assign default free plan to the tenant
    await assignDefaultFreePlan(tenant.id);

    // Auto-create Late profile for this tenant (non-blocking)
    // await ensureTenantLateProfile(tenant.id, {
    //   name: tenant.name,
    //   timezone: tenant.timezone || process.env.DEFAULT_TIMEZONE || 'UTC'
    // });

    const userSnapshot = user.get({ plain: true });

    Promise.allSettled([
      cacheLoginUserRecord(userSnapshot.email, userSnapshot),
      invalidateAccessSnapshot(userSnapshot.id)
    ]).catch(() => {});

    res.status(201).json({
      success: true,
      message: 'Registration successful',
      data: {
        user: {
          id: user.id,
          email: user.email,
          name: user.name,
          phone_number: user.phone_number,
          tenant_id: user.tenant_id,
          role: adminRole.name
        },
      }
    });
  } catch (error) {
    console.error('Registration error:', error);
    res.status(500).json({ 
      success: false, 
      error: 'Internal server error' 
    });
  }
};

/**
 * Login user
 */
const login = async (req, res) => {
  try {
    const { email, password } = req.body;


    const user = await User.findOne({ where: { email } });
    if (!user) {
      return res.status(401).json({
        success: false,
        error: 'Invalid credentials'
      });
    }

    const isPasswordValid = await user.isValidPassword(password);
    if (!isPasswordValid) {
      return res.status(401).json({
        success: false,
        error: 'Invalid credentials'
      });
    }

    if (!user.is_active) {
      return res.status(403).json({
        success: false,
        error: 'Account is inactive'
      });
    }

    const accessControl = await fetchAccessControl(user.id);
    const permissions = await getUserPermissions(user.id);
    const activeRole = accessControl.role ? accessControl.role.name : null;

    if (user.twofa_enabled) {
      const otp = generateOTP();
      await storeOTP(user.id, otp, 5);
      const emailSent =  sendOTPEmail(user.email, otp, user.name);

      if (!emailSent) {
        return res.status(500).json({
          success: false,
          error: 'Failed to send OTP email. Please try again.'
        });
      }

      return res.status(200).json({
        success: true,
        message: 'OTP sent to your email. Please verify to complete login.',
        requires_2fa: true,
        data: {
          email: user.email,
          twofa_enabled: true,
          role: activeRole
        }
      });
    }

    const { accessToken, refreshToken } = generateTokens(user, {
      permissions,
      role: activeRole
    });

    await user.update({
      access_token: accessToken,
      refresh_token: refreshToken
    });

    res.status(200).json({
      success: true,
      message: 'Login successful',
      data: {
        user: {
          id: user.id,
          email: user.email,
          name: user.name,
          tenant_id: user.tenant_id,
          twofa_enabled: user.twofa_enabled,
          role: activeRole
        },
        token: accessToken,
        refreshToken: refreshToken
      }
    });
  } catch (error) {
    console.error('Login error:', error);
    res.status(500).json({
      success: false,
      error: 'Internal server error'
    });
  }
};

const verifyOTPLogin = async (req, res) => {
  try {
    const { email, otp } = req.body;

    // Find user
    const user = await User.findOne({ where: { email } });
    if (!user) {
      return res.status(401).json({ 
        success: false, 
        error: 'Invalid credentials' 
      });
    }

    // Check if user is active
    if (!user.is_active) {
      return res.status(403).json({ 
        success: false, 
        error: 'Account is inactive' 
      });
    }

    const accessControl = await fetchAccessControl(user.id);
    const permissions = await getUserPermissions(user.id);
    const activeRole = accessControl.role ? accessControl.role.name : null;

    // Check if 2FA is enabled
    if (!user.twofa_enabled) {
      return res.status(400).json({
        success: false,
        error: '2FA is not enabled for this account'
      });
    }

    // Verify OTP
    const isOTPValid = await verifyOTP(user.id, otp);
    if (!isOTPValid) {
      return res.status(401).json({ 
        success: false,
        error: 'Invalid or expired OTP' 
      });
    }

    // Generate tokens
    const { accessToken, refreshToken } = generateTokens(user, {
      permissions,
      role: activeRole
    });

    // Update tokens in database
    await user.update({
      access_token: accessToken,
      refresh_token: refreshToken
    });

    const userSnapshot = user.get({ plain: true });

    Promise.allSettled([
      cacheLoginUserRecord(userSnapshot.email, userSnapshot),
      invalidateAccessSnapshot(userSnapshot.id)
    ]).catch(() => {});

    res.status(200).json({
      success: true,
      message: 'OTP verified successfully. Login complete.',
      data: {
        user: {
          id: user.id,
          email: user.email,
          name: user.name,
          tenant_id: user.tenant_id,
          twofa_enabled: user.twofa_enabled,
          role: activeRole,
          // permissions
        },
        token: accessToken,
        refreshToken: refreshToken
      }
    });
  } catch (error) {
    console.error('OTP verification error:', error);
    res.status(500).json({ 
      success: false, 
      error: 'Internal server error' 
    });
  }
};

/**
 * Google OAuth callback handler
 */
const googleCallback = async (req, res) => {
  try {
    const user = req.user;

    const accessControl = await fetchAccessControl(user.id);
    const permissions = await getUserPermissions(user.id);
    const activeRole = accessControl.role ? accessControl.role.name : null;

    // Generate JWT tokens for our application
    const { accessToken, refreshToken } = generateTokens(user, {
      permissions,
      role: activeRole
    });

    // Update JWT tokens in database (separate from Google OAuth tokens)
    await User.update(
      {
        access_token: accessToken,
        refresh_token: refreshToken
      },
      { where: { id: user.id } }
    );

    // Redirect to frontend with tokens in URL
    const frontendUrl = process.env.FRONTEND_URL || 'http://localhost:5173';
    const userData = encodeURIComponent(JSON.stringify({
      id: user.id,
      email: user.email,
      name: user.name,
      tenant_id: user.tenant_id,
      twofa_enabled: user.twofa_enabled,
      role: activeRole,
    }));
    
    const redirectUrl = `${frontendUrl}/auth/google/callback?token=${accessToken}&refreshToken=${refreshToken}&user=${userData}`;
    
    return res.redirect(redirectUrl);
  } catch (error) {
    console.error('Google OAuth error:', error);
    const frontendUrl = process.env.FRONTEND_URL || 'http://localhost:5173';
    const redirectUrl = `${frontendUrl}/auth/google/callback?error=${encodeURIComponent('Authentication failed. Please try again.')}`;
    return res.redirect(redirectUrl);
  }
};

/**
 * Enable 2FA for user
 */
const enable2FA = async (req, res) => {
  try {
    const user = req.user;
    console.log('User:=====================================', user);
    // Check if 2FA is already enabled
    if (user.twofa_enabled) {
      return res.status(400).json({
        success: false,
        error: '2FA is already enabled for this account'
      });
    }

    // Enable 2FA for user
    await User.update(
      { twofa_enabled: true },
      { where: { id: user.id } }
    );

    res.status(200).json({
      success: true,
      message: '2FA enabled successfully. You will receive an OTP via email on your next login.'
    });
  } catch (error) {
    console.error('2FA enable error:', error);
    res.status(500).json({
      success: false,
      error: 'Internal server error'
    });
  }
};

/**
 * Disable 2FA for user
 */
const disable2FA = async (req, res) => {
  try {
    const user = req.user;

    // Check if 2FA is already disabled
    if (!user.twofa_enabled) {
      return res.status(400).json({
        success: false,
        error: '2FA is already disabled for this account'
      });
    }

    // Disable 2FA for user
    await User.update(
      { twofa_enabled: false },
      { where: { id: user.id } }
    );

    res.status(200).json({
      success: true,
      message: '2FA disabled successfully'
    });
  } catch (error) {
    console.error('2FA disable error:', error);
    res.status(500).json({
      success: false,
      error: 'Internal server error'
    });
  }
};

/**
 * Refresh access token
 */
const refreshToken = async (req, res) => {
  try {
    const { refreshToken } = req.body;
    
    if (!refreshToken) {
      return res.status(401).json({ 
        success: false, 
        error: 'Refresh token is required' 
      });
    }
    
    // Verify refresh token
    const decoded = verifyRefreshToken(refreshToken);
    if (!decoded) {
      return res.status(401).json({ 
        success: false, 
        error: 'Invalid or expired refresh token' 
      });
    }
    
    // Get user
    const user = await User.findByPk(decoded.id);
    if (!user) {
      return res.status(401).json({ 
        success: false, 
        error: 'User not found' 
      });
    }
    
    // Generate new tokens
    const permissions = await getUserPermissions(user.id);
    const accessControl = await fetchAccessControl(user.id);
    const role = accessControl.role ? accessControl.role.name : null;

    const tokens = generateTokens(user, { permissions, role });
    
    // Update tokens in database
    await user.update({
      access_token: tokens.accessToken,
      refresh_token: tokens.refreshToken
    });
    
    return res.status(200).json({
      success: true,
      data: {
        token: tokens.accessToken,
        refreshToken: tokens.refreshToken,
        role,
        permissions
      }
    });
  } catch (error) {
    console.error('Token refresh error:', error);
    return res.status(401).json({ 
      success: false, 
      error: 'Invalid refresh token' 
    });
  }
};

/**
 * Logout user
 */
const logout = async (req, res) => {
  try {
    const { refreshToken } = req.body;
    
    if (refreshToken) {
      // Revoke the specific refresh token
      await revokeRefreshToken(refreshToken);
    }

    if (req.user && req.user.id) {
      // Revoke all refresh tokens for this user (covers primary session)
      await revokeAllUserTokens(req.user.id);

      Promise.allSettled([
        invalidateLoginUserCache(req.user.email),
        invalidateAccessSnapshot(req.user.id)
      ]).catch(() => {});
    }
    
    return res.status(200).json({ 
      success: true, 
      message: 'Logout successful' 
    });
  } catch (error) {
    console.error('Logout error:', error);
    return res.status(500).json({ 
      success: false, 
      error: 'Logout failed' 
    });
  }
};

/**
 * Forgot password - send reset link
 */
const forgotPassword = async (req, res) => {
  try {
    const { email } = req.body;

    // Find user
    const user = await User.findOne({ where: { email } });
    if (!user) {
      // Still return success for security (don't reveal if email exists)
      return res.status(200).json({
        success: true,
        message: 'If an account exists with this email, a password reset link has been sent'
      });
    }

    // Generate JWT reset token (expires in 1 hour)
    const resetToken = jwt.sign(
      { id: user.id, type: 'password_reset' },
      process.env.JWT_RESET_SECRET || process.env.JWT_REFRESH_SECRET,
      { expiresIn: '1h' }
    );

    // Send password reset email
    const emailSent = await sendPasswordResetEmail(user.email, resetToken, user.name);
    
    if (!emailSent) {
      // Still return success for security (don't reveal if email exists)
      return res.status(200).json({
        success: true,
        message: 'If an account exists with this email, a password reset link has been sent'
      });
    }

    res.status(200).json({
      success: true,
      message: 'Password reset link sent to your email'
    });
  } catch (error) {
    console.error('Forgot password error:', error);
    res.status(500).json({ 
      success: false, 
      error: 'Internal server error' 
    });
  }
};

/**
 * Reset password with token
 */
const resetPassword = async (req, res) => {
  let transaction;
  
  try {
    const { token, newPassword } = req.body;

    if (!token || !newPassword) {
      return res.status(400).json({ 
        success: false, 
        error: 'Token and new password are required' 
      });
    }

    // Verify reset token (JWT)
    let decoded;
    try {
      decoded = jwt.verify(
        token, 
        process.env.JWT_RESET_SECRET || process.env.JWT_REFRESH_SECRET
      );
      
      // Verify it's a password reset token
      if (decoded.type !== 'password_reset') {
        return res.status(400).json({ 
          success: false, 
          error: 'Invalid reset token' 
        });
      }
    } catch (error) {
      return res.status(400).json({ 
        success: false, 
        error: 'Invalid or expired reset token' 
      });
    }

    // Start transaction
    transaction = await sequelize.transaction();

    // Find user
    const user = await User.findByPk(decoded.id);
    if (!user) {
      await transaction.rollback();
      return res.status(404).json({ 
        success: false, 
        error: 'User not found' 
      });
    }

    // Update password
    user.password = newPassword;
    await user.save({ transaction });

    // If this is from an invitation, mark it as accepted
    if (decoded.invitationId) {
      const invitation = await Invitation.findByPk(decoded.invitationId, { transaction });
      if (invitation && invitation.status === 'pending') {
        await invitation.update({ status: 'accepted' }, { transaction });
      }
    }

    // Commit transaction
    await transaction.commit();

    Promise.allSettled([
      invalidateLoginUserCache(user.email),
      invalidateAccessSnapshot(user.id)
    ]).catch(() => {});

    res.status(200).json({
      success: true,
      message: 'Password reset successful'
    });
  } catch (error) {
    if (transaction) {
      try {
        await transaction.rollback();
      } catch (rollbackError) {
        console.error('Error rolling back transaction:', rollbackError);
      }
    }
    console.error('Reset password error:', error);
    res.status(500).json({ 
      success: false, 
      error: 'Internal server error' 
    });
  }
};

module.exports = {
  register,
  login,
  verifyOTPLogin,
  googleCallback,
  enable2FA,
  disable2FA,
  refreshToken,
  logout,
  forgotPassword,
  resetPassword
};

