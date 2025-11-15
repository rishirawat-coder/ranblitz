'use strict';

/**
 * SYNC PERMISSIONS AND ROLE PERMISSIONS MIGRATION
 * 
 * This migration syncs permissions and role permissions from constants/permissions.js
 * to the database. It is idempotent and can be run multiple times safely.
 * 
 * When adding new permissions:
 * 1. Add the permission to src/constants/permissions.js
 * 2. Add it to ROLE_PERMISSIONS if needed
 * 3. Run: npm run migrate:sync (or update this file and run: npm run migrate)
 * 
 * Usage:
 * - npm run migrate:sync (if you add a script)
 * - Or: npx sequelize-cli db:migrate --to sync-permissions-and-roles.js
 */

const { PERMISSION_GROUPS } = require('../constants/permissionGroups');
const { PERMISSIONS, ALL_PERMISSIONS, ROLE_PERMISSIONS } = require('../constants/permissions');
const { DEFAULT_ROLES } = require('../constants/roles');

module.exports = {
  up: async (queryInterface, Sequelize) => {
    const transaction = await queryInterface.sequelize.transaction();

    try {
      const now = new Date();

      // Get permission groups map
      const [permissionGroupRecords] = await queryInterface.sequelize.query(
        'SELECT id, code FROM permission_groups',
        { transaction }
      );

      const permissionGroupMap = new Map(permissionGroupRecords.map(record => [record.code, record.id]));

      // Sync permissions: Add new ones and update existing ones
      let permissionsAdded = 0;
      let permissionsUpdated = 0;

      for (const permission of ALL_PERMISSIONS) {
        const groupId = permissionGroupMap.get(permission.groupCode);
        if (!groupId) {
          console.warn(`⚠️  Permission group not found for permission: ${permission.code} (groupCode: ${permission.groupCode})`);
          continue;
        }

        // Check if permission exists
        const [existing] = await queryInterface.sequelize.query(
          'SELECT id, name, description FROM permissions WHERE code = ?',
          {
            transaction,
            replacements: [permission.code]
          }
        );

        if (existing.length === 0) {
          // Add new permission
          await queryInterface.bulkInsert('permissions', [{
            code: permission.code,
            name: permission.name,
            description: permission.description,
            group_id: groupId,
            tenant_id: null,
            created_by: null,
            is_active: true,
            created_at: now,
            updated_at: now
          }], { transaction });
          permissionsAdded++;
          console.log(`✅ Added permission: ${permission.code}`);
        } else {
          // Update existing permission if name or description changed
          const existingPermission = existing[0];
          if (existingPermission.name !== permission.name || existingPermission.description !== permission.description) {
            await queryInterface.sequelize.query(
              'UPDATE permissions SET name = ?, description = ?, group_id = ?, updated_at = ? WHERE code = ?',
              {
                transaction,
                replacements: [permission.name, permission.description, groupId, now, permission.code]
              }
            );
            permissionsUpdated++;
            console.log(`🔄 Updated permission: ${permission.code}`);
          }
        }
      }

      // Get updated permissions map
      const [permissionRecords] = await queryInterface.sequelize.query(
        'SELECT id, code FROM permissions',
        { transaction }
      );

      const permissionMap = new Map(permissionRecords.map(record => [record.code, record.id]));

      // Get roles map
      const [roleRecords] = await queryInterface.sequelize.query(
        'SELECT id, name FROM roles WHERE tenant_id IS NULL AND is_system_role = true',
        { transaction }
      );

      const roleMap = new Map(roleRecords.map(record => [record.name, record.id]));

      // Sync role permissions
      let rolePermissionsAdded = 0;
      let rolePermissionsRemoved = 0;

      for (const [roleKey, permissionCodes] of Object.entries(ROLE_PERMISSIONS)) {
        const roleId = roleMap.get(roleKey);
        if (!roleId) {
          console.warn(`⚠️  Role not found: ${roleKey}`);
          continue;
        }

        // Get current role permissions from database
        const [currentRolePermissions] = await queryInterface.sequelize.query(
          'SELECT permission_id FROM role_permissions WHERE role_id = ?',
          {
            transaction,
            replacements: [roleId]
          }
        );

        const currentPermissionIds = new Set(currentRolePermissions.map(rp => rp.permission_id.toString()));

        // Get expected permission IDs
        const expectedPermissionIds = permissionCodes
          .filter(code => permissionMap.has(code))
          .map(code => permissionMap.get(code).toString());

        const expectedPermissionIdsSet = new Set(expectedPermissionIds);

        // Find permissions to add
        const toAdd = expectedPermissionIds.filter(id => !currentPermissionIds.has(id));
        
        // Find permissions to remove
        const toRemove = Array.from(currentPermissionIds).filter(id => !expectedPermissionIdsSet.has(id));

        // Remove permissions that are no longer in ROLE_PERMISSIONS
        if (toRemove.length > 0) {
          await queryInterface.sequelize.query(
            'DELETE FROM role_permissions WHERE role_id = ? AND permission_id IN (?)',
            {
              transaction,
              replacements: [roleId, toRemove.map(id => parseInt(id))]
            }
          );
          rolePermissionsRemoved += toRemove.length;
          console.log(`🗑️  Removed ${toRemove.length} permission(s) from role: ${roleKey}`);
        }

        // Add new permissions
        if (toAdd.length > 0) {
          for (const permissionId of toAdd) {
            await queryInterface.sequelize.query(
              `INSERT INTO role_permissions (role_id, permission_id, created_at, updated_at) VALUES (?, ?, ?, ?)`,
              {
                transaction,
                replacements: [roleId, parseInt(permissionId), now, now]
              }
            );
          }
          rolePermissionsAdded += toAdd.length;
          console.log(`✅ Added ${toAdd.length} permission(s) to role: ${roleKey}`);
        }
      }

      await transaction.commit();

      console.log('\n📊 Sync Summary:');
      console.log(`   Permissions added: ${permissionsAdded}`);
      console.log(`   Permissions updated: ${permissionsUpdated}`);
      console.log(`   Role permissions added: ${rolePermissionsAdded}`);
      console.log(`   Role permissions removed: ${rolePermissionsRemoved}`);
      console.log('✅ Permissions and role permissions sync completed successfully\n');
    } catch (error) {
      await transaction.rollback();
      console.error('❌ Error syncing permissions and role permissions:', error);
      throw error;
    }
  },

  down: async (queryInterface, Sequelize) => {
    // This migration is idempotent and syncs data, so rollback is not applicable
    // If you need to rollback, you would need to restore from a backup
    console.log('ℹ️  Rollback not applicable for sync migration. Use database backup if needed.');
  }
};

