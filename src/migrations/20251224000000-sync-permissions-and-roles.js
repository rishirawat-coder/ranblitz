'use strict';

/**
 * Timestamped SYNC PERMISSIONS AND ROLE PERMISSIONS MIGRATION
 *
 * Idempotent migration that:
 * - Ensures all permissions from `src/constants/permissions.js` exist (insert or update)
 * - Ensures system roles have the expected permission mappings from `ROLE_PERMISSIONS`
 *
 * Safe to run multiple times. Placeholders like tenant/system scoping are preserved.
 */

const { PERMISSION_GROUPS } = require('../constants/permissionGroups');
const { ALL_PERMISSIONS, ROLE_PERMISSIONS } = require('../constants/permissions');

module.exports = {
  up: async (queryInterface, Sequelize) => {
    const transaction = await queryInterface.sequelize.transaction();

    try {
      const now = new Date();

      // Load permission groups
      const [permissionGroupRecords] = await queryInterface.sequelize.query(
        'SELECT id, code FROM permission_groups',
        { transaction }
      );
      const permissionGroupMap = new Map(
        permissionGroupRecords.map((record) => [record.code, record.id])
      );

      // Upsert permissions by code
      let permissionsAdded = 0;
      let permissionsUpdated = 0;
      for (const permission of ALL_PERMISSIONS) {
        const groupId = permissionGroupMap.get(permission.groupCode);
        if (!groupId) {
          console.warn(
            `⚠️  Permission group not found for ${permission.code} (groupCode: ${permission.groupCode})`
          );
          continue;
        }

        const [existing] = await queryInterface.sequelize.query(
          'SELECT id, name, description FROM permissions WHERE code = ?',
          { transaction, replacements: [permission.code] }
        );

        if (existing.length === 0) {
          await queryInterface.bulkInsert(
            'permissions',
            [
              {
                code: permission.code,
                name: permission.name,
                description: permission.description,
                group_id: groupId,
                tenant_id: null,
                created_by: null,
                is_active: true,
                created_at: now,
                updated_at: now
              }
            ],
            { transaction }
          );
          permissionsAdded++;
        } else {
          const existingPermission = existing[0];
          if (
            existingPermission.name !== permission.name ||
            existingPermission.description !== permission.description
          ) {
            await queryInterface.sequelize.query(
              'UPDATE permissions SET name = ?, description = ?, group_id = ?, updated_at = ? WHERE code = ?',
              {
                transaction,
                replacements: [
                  permission.name,
                  permission.description,
                  groupId,
                  now,
                  permission.code
                ]
              }
            );
            permissionsUpdated++;
          }
        }
      }

      // Map permission codes to IDs
      const [permissionRecords] = await queryInterface.sequelize.query(
        'SELECT id, code FROM permissions',
        { transaction }
      );
      const permissionIdByCode = new Map(
        permissionRecords.map((r) => [r.code, r.id])
      );

      // Get system roles (tenant_id IS NULL)
      const [roleRecords] = await queryInterface.sequelize.query(
        'SELECT id, name FROM roles WHERE tenant_id IS NULL AND is_system_role = true',
        { transaction }
      );
      const roleIdByName = new Map(roleRecords.map((r) => [r.name, r.id]));

      // Sync role_permissions to match ROLE_PERMISSIONS
      let rolePermissionsAdded = 0;
      let rolePermissionsRemoved = 0;

      for (const [roleName, codes] of Object.entries(ROLE_PERMISSIONS)) {
        const roleId = roleIdByName.get(roleName);
        if (!roleId) {
          console.warn(`⚠️  Role not found: ${roleName}`);
          continue;
        }

        const [currentRows] = await queryInterface.sequelize.query(
          'SELECT permission_id FROM role_permissions WHERE role_id = ?',
          { transaction, replacements: [roleId] }
        );
        const currentIds = new Set(currentRows.map((r) => String(r.permission_id)));

        const expectedIds = codes
          .filter((code) => permissionIdByCode.has(code))
          .map((code) => String(permissionIdByCode.get(code)));
        const expectedSet = new Set(expectedIds);

        const toAdd = expectedIds.filter((id) => !currentIds.has(id));
        const toRemove = Array.from(currentIds).filter((id) => !expectedSet.has(id));

        if (toRemove.length > 0) {
          await queryInterface.sequelize.query(
            'DELETE FROM role_permissions WHERE role_id = ? AND permission_id IN (?)',
            { transaction, replacements: [roleId, toRemove.map((id) => parseInt(id, 10))] }
          );
          rolePermissionsRemoved += toRemove.length;
        }

        for (const id of toAdd) {
          await queryInterface.sequelize.query(
            'INSERT INTO role_permissions (role_id, permission_id, created_at, updated_at) VALUES (?, ?, ?, ?)',
            { transaction, replacements: [roleId, parseInt(id, 10), now, now] }
          );
          rolePermissionsAdded++;
        }
      }

      await transaction.commit();
      console.log(
        `✅ Sync complete. Added ${permissionsAdded}, updated ${permissionsUpdated}, role-permissions +${rolePermissionsAdded}/-${rolePermissionsRemoved}`
      );
    } catch (err) {
      await transaction.rollback();
      console.error('❌ Sync migration failed:', err);
      throw err;
    }
  },

  down: async (queryInterface, Sequelize) => {
    // No-op: sync is idempotent and non-reversible without external state.
    console.log('ℹ️  Down migration skipped for sync.');
  }
};