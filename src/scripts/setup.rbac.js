'use strict';

require('dotenv').config();
const sequelize = require('../config/database');
const { PERMISSION_GROUPS } = require('../constants/permissionGroups');
const { ALL_PERMISSIONS, ROLE_PERMISSIONS } = require('../constants/permissions');

async function setupRBAC() {
  const transaction = await sequelize.transaction();
  try {
    const now = new Date();

    for (const group of Object.values(PERMISSION_GROUPS)) {
      const [existing] = await sequelize.query(
        'SELECT id, name, description FROM permission_groups WHERE code = ?',
        { transaction, replacements: [group.code] }
      );
      if (existing.length === 0) {
        await sequelize.query(
          `INSERT INTO permission_groups (code, name, description, is_system, created_at, updated_at)
           VALUES (?, ?, ?, true, ?, ?)`,
          { transaction, replacements: [group.code, group.name, group.description, now, now] }
        );
      } else {
        const record = existing[0];
        if (record.name !== group.name || record.description !== group.description) {
          await sequelize.query(
            `UPDATE permission_groups SET name = ?, description = ?, updated_at = ? WHERE code = ?`,
            { transaction, replacements: [group.name, group.description, now, group.code] }
          );
        }
      }
    }

    const [permissionGroupRecords] = await sequelize.query(
      'SELECT id, code FROM permission_groups',
      { transaction }
    );
    const permissionGroupMap = new Map(permissionGroupRecords.map(r => [r.code, r.id]));

    let permissionsAdded = 0;
    let permissionsUpdated = 0;

    for (const permission of ALL_PERMISSIONS) {
      const groupId = permissionGroupMap.get(permission.groupCode);
      if (!groupId) continue;

      const [existing] = await sequelize.query(
        'SELECT id, name, description FROM permissions WHERE code = ?',
        { transaction, replacements: [permission.code] }
      );

      if (existing.length === 0) {
        await sequelize.query(
          `INSERT INTO permissions (code, name, description, group_id, tenant_id, created_by, is_active, created_at, updated_at)
           VALUES (?, ?, ?, ?, NULL, NULL, true, ?, ?)`,
          { transaction, replacements: [permission.code, permission.name, permission.description, groupId, now, now] }
        );
        permissionsAdded++;
      } else {
        const record = existing[0];
        if (record.name !== permission.name || record.description !== permission.description) {
          await sequelize.query(
            'UPDATE permissions SET name = ?, description = ?, group_id = ?, updated_at = ? WHERE code = ?',
            { transaction, replacements: [permission.name, permission.description, groupId, now, permission.code] }
          );
          permissionsUpdated++;
        }
      }
    }

    const [permissionRecords] = await sequelize.query(
      'SELECT id, code FROM permissions',
      { transaction }
    );
    const permissionMap = new Map(permissionRecords.map(r => [r.code, r.id]));

    const [roleRecords] = await sequelize.query(
      'SELECT id, name FROM roles WHERE tenant_id IS NULL AND is_system_role = true',
      { transaction }
    );
    const roleMap = new Map(roleRecords.map(r => [r.name, r.id]));

    let rolePermissionsAdded = 0;
    let rolePermissionsRemoved = 0;

    for (const [roleKey, permissionCodes] of Object.entries(ROLE_PERMISSIONS)) {
      const roleId = roleMap.get(roleKey);
      if (!roleId) continue;

      const [currentRolePermissions] = await sequelize.query(
        'SELECT permission_id FROM role_permissions WHERE role_id = ?',
        { transaction, replacements: [roleId] }
      );
      const currentPermissionIds = new Set(currentRolePermissions.map(rp => rp.permission_id.toString()));

      const expectedPermissionIds = permissionCodes
        .filter(code => permissionMap.has(code))
        .map(code => permissionMap.get(code).toString());
      const expectedSet = new Set(expectedPermissionIds);

      const toAdd = expectedPermissionIds.filter(id => !currentPermissionIds.has(id));
      const toRemove = Array.from(currentPermissionIds).filter(id => !expectedSet.has(id));

      if (toRemove.length > 0) {
        await sequelize.query(
          'DELETE FROM role_permissions WHERE role_id = ? AND permission_id IN (?)',
          { transaction, replacements: [roleId, toRemove.map(id => parseInt(id))] }
        );
        rolePermissionsRemoved += toRemove.length;
      }

      if (toAdd.length > 0) {
        for (const pid of toAdd) {
          await sequelize.query(
            `INSERT INTO role_permissions (role_id, permission_id, created_at, updated_at) VALUES (?, ?, ?, ?)`,
            { transaction, replacements: [roleId, parseInt(pid), now, now] }
          );
        }
        rolePermissionsAdded += toAdd.length;
      }
    }

    await transaction.commit();

    console.log(JSON.stringify({
      permissionsAdded,
      permissionsUpdated,
      rolePermissionsAdded,
      rolePermissionsRemoved
    }));

    process.exit(0);
  } catch (error) {
    await transaction.rollback();
    console.error(error);
    process.exit(1);
  }
}

setupRBAC();

