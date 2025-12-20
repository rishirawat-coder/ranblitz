const jwt = require('jsonwebtoken');
const { v4: uuidv4 } = require('uuid');
const { Op } = require('sequelize');
const sequelize = require('../config/database');
const { User, Role, Tenant, Invitation } = require('../models');
const { sendInvitationWithPasswordResetEmail, getFrontendUrl } = require('../utils/emailService');
const { assignRoleToUser } = require('../utils/accessControl');

const resolveRoleId = ({ roleId, role_id: roleIdSnake }) => {
  if (roleId !== undefined && roleId !== null) {
    return roleId;
  }
  if (roleIdSnake !== undefined && roleIdSnake !== null) {
    return roleIdSnake;
  }
  return null;
};

const sendInvitation = async (req, res) => {
  let transaction;

  try {
    const { email, name } = req.body;
    const tenantId = req.user.tenant_id;
    const invitedBy = req.user.id;
    const resolvedRoleId = resolveRoleId(req.body);

    if (!resolvedRoleId) {
      return res.status(400).json({
        success: false,
        message: 'Role is required'
      });
    }

    const existingUserGlobal = await User.findOne({
      where: { email }
    });

    if (existingUserGlobal) {
      if (existingUserGlobal.tenant_id === tenantId) {
        return res.status(400).json({
          success: false,
          message: 'User already exists in this tenant'
        });
      }

      return res.status(400).json({
        success: false,
        message: 'A user with this email already exists in another tenant'
      });
    }

    const role = await Role.findOne({
      where: {
        id: resolvedRoleId,
        [Op.or]: [
          { tenant_id: tenantId },
          { tenant_id: null }
        ]
      }
    });

    if (!role) {
      return res.status(404).json({
        success: false,
        message: 'Role not found'
      });
    }

    const existingInvitation = await Invitation.findOne({
      where: {
        email,
        tenant_id: tenantId,
        status: 'pending'
      }
    });

    if (existingInvitation) {
      return res.status(400).json({
        success: false,
        message: 'Invitation already sent to this email'
      });
    }

    transaction = await sequelize.transaction();

    // Generate UUID token for invitation tracking (stored in DB)
    const invitationToken = uuidv4();
    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + 7);

    const displayName = name && name.trim() ? name.trim() : email.split('@')[0];
    const user = await User.create({
      email,
      password: null,
      name: displayName,
      tenant_id: tenantId,
      is_active: true
    }, { transaction });

    await assignRoleToUser(user.id, resolvedRoleId, { makeDefault: true, transaction });

    const invitation = await Invitation.create({
      email,
      tenant_id: tenantId,
      role_id: resolvedRoleId,
      invited_by: invitedBy,
      token: invitationToken,
      expires_at: expiresAt,
      status: 'pending'
    }, { transaction });

    // Generate JWT token for password reset (sent in email)
    const resetToken = jwt.sign(
      { id: user.id, type: 'password_reset', invitationId: invitation.id },
      process.env.JWT_RESET_SECRET || process.env.JWT_REFRESH_SECRET,
      { expiresIn: '1h' }
    );

    await transaction.commit();

    const tenant = await Tenant.findByPk(tenantId);

    const frontendUrl = getFrontendUrl();
    const resetLink = `${frontendUrl}/reset-password?token=${resetToken}`;

    await sendInvitationWithPasswordResetEmail(email, {
      inviterName: req.user.name,
      tenantName: tenant?.name,
      roleName: role.name,
      resetLink
    });

    return res.status(201).json({
      success: true,
      message: 'Invitation sent successfully',
      data: {
        invitation: {
          id: invitation.id,
          email: invitation.email,
          expires_at: invitation.expires_at,
          status: invitation.status
        }
      }
    });
  } catch (error) {
    if (transaction) {
      try {
        await transaction.rollback();
      } catch (rollbackError) {
        console.error('Error rolling back invitation transaction:', rollbackError);
      }
    }
    console.error('Error sending invitation:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to send invitation'
    });
  }
};

const listInvitations = async (req, res) => {
  try {
    const tenantId = req.user.tenant_id;

    const invitations = await Invitation.findAll({
      where: { tenant_id: tenantId },
      attributes: ['id', 'email', 'status', 'expires_at', 'created_at'],
      include: [
        {
          model: Role,
          attributes: ['id', 'name']
        },
        {
          model: User,
          as: 'inviter',
          attributes: ['id', 'name', 'email']
        }
      ]
    });

    return res.status(200).json({
      success: true,
      data: invitations
    });
  } catch (error) {
    console.error('Error fetching invitations:', error);
    return res.status(500).json({ 
      success: false,
      message: 'Failed to fetch invitations' 
    });
  }
};

const resendInvitation = async (req, res) => {
  try {
    const { id } = req.params;
    const tenantId = req.user.tenant_id;

    const invitation = await Invitation.findOne({
      where: {
        id,
        tenant_id: tenantId
      }
    });

    if (!invitation) {
      return res.status(404).json({ 
        success: false,
        message: 'Invitation not found' 
      });
    }

    if (invitation.status !== 'pending') {
      return res.status(400).json({ 
        success: false,
        message: 'Cannot resend non-pending invitation' 
      });
    }

    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + 7);

    await invitation.update({
      expires_at: expiresAt
    });

    const tenant = await Tenant.findByPk(tenantId);
    const role = await Role.findByPk(invitation.role_id);
    const inviter = await User.findByPk(req.user.id);

    let user = await User.findOne({
      where: {
        email: invitation.email,
        tenant_id: tenantId
      }
    });

    if (!user) {
      const displayName = invitation.email.split('@')[0];
      user = await User.create({
        email: invitation.email,
        password: null,
        name: displayName,
        tenant_id: tenantId,
        role_id: invitation.role_id,
        is_active: true
      });
      await assignRoleToUser(user.id, invitation.role_id, { makeDefault: true });
    }

    // Generate new JWT token for password reset (sent in email)
    // The invitation UUID token remains the same, only the reset token is regenerated
    const resetToken = jwt.sign(
      { id: user.id, type: 'password_reset', invitationId: invitation.id },
      process.env.JWT_RESET_SECRET || process.env.JWT_REFRESH_SECRET,
      { expiresIn: '1h' }
    );

    const frontendUrl = getFrontendUrl();
    const resetLink = `${frontendUrl}/reset-password?token=${resetToken}`;

    await sendInvitationWithPasswordResetEmail(invitation.email, {
      inviterName: inviter?.name,
      tenantName: tenant?.name,
      roleName: role?.name,
      resetLink
    });

    return res.status(200).json({
      success: true,
      message: 'Invitation resent successfully',
      data: {
        invitation: {
          id: invitation.id,
          email: invitation.email,
          expires_at: invitation.expires_at,
          status: invitation.status
        }
      }
    });
  } catch (error) {
    console.error('Error resending invitation:', error);
    return res.status(500).json({ 
      success: false,
      message: 'Failed to resend invitation' 
    });
  }
};

const cancelInvitation = async (req, res) => {
  try {
    const { id } = req.params;
    const tenantId = req.user.tenant_id;

    const invitation = await Invitation.findOne({
      where: {
        id,
        tenant_id: tenantId
      }
    });

    if (!invitation) {
      return res.status(404).json({ 
        success: false,
        message: 'Invitation not found' 
      });
    }

    await invitation.destroy();

    return res.status(200).json({ 
      success: true,
      message: 'Invitation cancelled successfully' 
    });
  } catch (error) {
    console.error('Error cancelling invitation:', error);
    return res.status(500).json({ 
      success: false,
      message: 'Failed to cancel invitation' 
    });
  }
};

module.exports = {
  sendInvitation,
  listInvitations,
  resendInvitation,
  cancelInvitation
};


