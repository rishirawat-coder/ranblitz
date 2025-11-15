const { Op } = require('sequelize');
const {
  User,
  Role,
  Permission,
  UserRole,
  UserDirectPermission,
  UserRevokedPermission
} = require('../models');

async function fetchAccessControl(userId, options = {}) {
  const transaction = options.transaction;

  const [roleAssignment, directPermissions, revokedPermissions] = await Promise.all([
    UserRole.findOne({
      where: { user_id: userId, is_default: true },
      include: [{
        model: Role,
        include: [{ model: Permission }]
      }],
      transaction
    }),
    UserDirectPermission.findAll({
      where: { user_id: userId },
      include: [{ model: Permission }],
      transaction
    }),
    UserRevokedPermission.findAll({
      where: { user_id: userId },
      include: [{ model: Permission }],
      transaction
    })
  ]);

  return {
    roleAssignment,
    role: roleAssignment ? roleAssignment.Role : null,
    rolePermissions: roleAssignment && roleAssignment.Role ? roleAssignment.Role.Permissions : [],
    directPermissions: directPermissions.map(record => record.Permission),
    revokedPermissions: revokedPermissions.map(record => record.Permission)
  };
}

async function getUserPermissions(userId, options = {}) {
  const accessControl = await fetchAccessControl(userId, options);
  const permissions = new Set();

  (accessControl.rolePermissions || []).forEach(permission => permissions.add(permission.code));
  (accessControl.directPermissions || []).forEach(permission => permissions.add(permission.code));
  (accessControl.revokedPermissions || []).forEach(permission => permissions.delete(permission.code));

  return Array.from(permissions);
}

async function assignRoleToUser(userId, roleId, { makeDefault = true, transaction } = {}) {
  if (!userId || !roleId) {
    throw new Error('User ID and Role ID are required to assign a role.');
  }

  if (makeDefault) {
    await UserRole.update(
      { is_default: false },
      { where: { user_id: userId }, transaction }
    );
  }

  const [assignment] = await UserRole.findOrCreate({
    where: { user_id: userId, role_id: roleId },
    defaults: { is_default: makeDefault },
    transaction
  });

  if (makeDefault && !assignment.is_default) {
    await assignment.update({ is_default: true }, { transaction });
  }

  return true;
}

async function removeRoleFromUser(userId, roleId, { transaction } = {}) {
  if (!userId || !roleId) {
    throw new Error('User ID and Role ID are required to remove a role.');
  }

  const assignment = await UserRole.findOne({
    where: { user_id: userId, role_id: roleId },
    transaction
  });

  if (!assignment) {
    return true;
  }

  const wasDefault = assignment.is_default;
  await assignment.destroy({ transaction });

  if (wasDefault) {
    const fallback = await UserRole.findOne({
      where: { user_id: userId },
      order: [['updated_at', 'DESC']],
      transaction
    });

    if (fallback) {
      await fallback.update({ is_default: true }, { transaction });
    }
  }

  return true;
}

async function grantDirectPermission(userId, permissionId, { transaction } = {}) {
  if (!userId || !permissionId) {
    throw new Error('User ID and Permission ID are required to grant direct permission.');
  }

  await UserRevokedPermission.destroy({
    where: { user_id: userId, permission_id: permissionId },
    transaction
  });

  await UserDirectPermission.findOrCreate({
    where: { user_id: userId, permission_id: permissionId },
    transaction
  });

  return true;
}

async function revokeDirectPermission(userId, permissionId, { transaction } = {}) {
  if (!userId || !permissionId) {
    throw new Error('User ID and Permission ID are required to revoke direct permission.');
  }

  await UserDirectPermission.destroy({
    where: { user_id: userId, permission_id: permissionId },
    transaction
  });

  await UserRevokedPermission.findOrCreate({
    where: { user_id: userId, permission_id: permissionId },
    transaction
  });

  return true;
}

async function resetDirectPermissions(userId, permissionIds, { transaction } = {}) {
  await UserDirectPermission.destroy({ where: { user_id: userId }, transaction });
  await UserRevokedPermission.destroy({ where: { user_id: userId }, transaction });

  if (!Array.isArray(permissionIds) || permissionIds.length === 0) {
    return true;
  }

  const rows = permissionIds.map(permissionId => ({
    user_id: userId,
    permission_id: permissionId
  }));

  await UserDirectPermission.bulkCreate(rows, {
    transaction,
    ignoreDuplicates: true
  });

  return true;
}

async function getPermissionsByCodes(codes, { transaction } = {}) {
  if (!Array.isArray(codes) || codes.length === 0) {
    return [];
  }

  return Permission.findAll({
    where: { code: { [Op.in]: codes } },
    transaction
  });
}

module.exports = {
  fetchAccessControl,
  getUserPermissions,
  assignRoleToUser,
  removeRoleFromUser,
  grantDirectPermission,
  revokeDirectPermission,
  resetDirectPermissions,
  getPermissionsByCodes
};


