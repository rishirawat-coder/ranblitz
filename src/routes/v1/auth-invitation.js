const express = require('express');
const sequelize = require('../../config/database');
const { User, Tenant, Role, Invitation } = require('../../models');
const { generateTokens } = require('../../utils/jwtUtils');
const { assignRoleToUser, fetchAccessControl, getUserPermissions } = require('../../utils/accessControl');
const { getRedisClient } = require('../../loaders/redis');
const { passwordRegex } = require('../../validations/authValidation');

const router = express.Router();

// Verify invitation token
router.get('/verify/:token', async (req, res) => {
  try {
    const { token } = req.params;

    const invitation = await Invitation.findOne({
      where: { token },
      include: [
        { model: Tenant, attributes: ['id', 'name'] },
        { model: Role, attributes: ['id', 'name'] },
        { model: User, as: 'inviter', attributes: ['id', 'name', 'email'] }
      ]
    });

    if (!invitation) {
      return res.status(404).json({ success: false, message: 'Invalid invitation token' });
    }

    const now = new Date();
    if (invitation.status === 'expired' || now > new Date(invitation.expires_at)) {
      if (invitation.status !== 'expired') {
        await invitation.update({ status: 'expired' });
      }
      return res.status(400).json({ success: false, message: 'Invitation has expired' });
    }

    if (invitation.status === 'accepted') {
      return res.status(400).json({ success: false, message: 'Invitation has already been accepted' });
    }

    return res.status(200).json({
      success: true,
      message: 'Valid invitation',
      data: {
        email: invitation.email,
        tenant: invitation.Tenant ? { id: invitation.Tenant.id, name: invitation.Tenant.name } : null,
        role: invitation.Role ? { id: invitation.Role.id, name: invitation.Role.name } : null,
        inviter: invitation.inviter
          ? {
              id: invitation.inviter.id,
              name: invitation.inviter.name,
              email: invitation.inviter.email
            }
          : null,
        expires_at: invitation.expires_at
      }
    });
  } catch (error) {
    console.error('Error verifying invitation:', error);
    return res.status(500).json({ success: false, message: 'Failed to verify invitation' });
  }
});

// Accept invitation and create account
router.post('/accept/:token', async (req, res) => {
  let transaction;
  try {
    const { token } = req.params;
    const { password, name } = req.body;

    if (!password) {
      return res.status(400).json({ success: false, message: 'Password is required' });
    }

    if (!passwordRegex.test(password)) {
      return res.status(400).json({
        success: false,
        message:
          'Password must be at least 8 characters long and include upper and lowercase letters, a number, and a special character'
      });
    }

    const invitation = await Invitation.findOne({
      where: { token }
    });

    if (!invitation) {
      return res.status(404).json({ success: false, message: 'Invalid invitation token' });
    }

    const now = new Date();
    if (invitation.status === 'expired' || now > new Date(invitation.expires_at)) {
      if (invitation.status !== 'expired') {
        await invitation.update({ status: 'expired' });
      }
      return res.status(400).json({ success: false, message: 'Invitation has expired' });
    }

    if (invitation.status === 'accepted') {
      return res.status(400).json({ success: false, message: 'Invitation has already been accepted' });
    }

    const existingUser = await User.findOne({
      where: { email: invitation.email }
    });

    if (existingUser) {
      return res.status(400).json({ success: false, message: 'User already exists with this email' });
    }

    transaction = await sequelize.transaction();

    const displayName =
      typeof name === 'string' && name.trim().length > 0 ? name.trim() : invitation.email.split('@')[0];

    const user = await User.create(
      {
        email: invitation.email,
        password,
        name: displayName,
        tenant_id: invitation.tenant_id
      },
      { transaction }
    );

    await assignRoleToUser(user.id, invitation.role_id, { makeDefault: true, transaction });

    await invitation.update({ status: 'accepted' }, { transaction });

    await transaction.commit();

    const accessControl = await fetchAccessControl(user.id);
    const permissions = await getUserPermissions(user.id);
    const activeRole = accessControl.role ? accessControl.role.name : null;

    const { accessToken, refreshToken } = generateTokens(user, {
      permissions,
      role: activeRole
    });

    await user.update({
      access_token: accessToken,
      refresh_token: refreshToken
    });

    try {
      const redisClient = getRedisClient();
      await redisClient.set(`refresh_token:${refreshToken}`, String(user.id), {
        EX: 60 * 60 * 24 * 7
      });
    } catch (redisError) {
      console.warn('Unable to persist refresh token in Redis:', redisError.message);
    }

    return res.status(201).json({
      success: true,
      message: 'Account created successfully',
      data: {
        user: {
          id: user.id,
          email: user.email,
          name: user.name,
          tenant_id: user.tenant_id,
          role: activeRole
        },
        accessToken,
        refreshToken
      }
    });
  } catch (error) {
    if (transaction) {
      try {
        await transaction.rollback();
      } catch (rollbackError) {
        console.error('Error rolling back transaction:', rollbackError);
      }
    }
    console.error('Error accepting invitation:', error);
    return res.status(500).json({ success: false, message: 'Failed to accept invitation' });
  }
});

module.exports = router;