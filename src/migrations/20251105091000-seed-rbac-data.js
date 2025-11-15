'use strict';

const { PERMISSION_GROUPS } = require('../constants/permissionGroups');
const { PERMISSIONS, ALL_PERMISSIONS, ROLE_PERMISSIONS } = require('../constants/permissions');
const { ROLE_GROUPS, DEFAULT_ROLES } = require('../constants/roles');

module.exports = {
  up: async (queryInterface, Sequelize) => {
    const transaction = await queryInterface.sequelize.transaction();

    try {
      const now = new Date();

      // Check if permission groups already exist
      const [existingPermissionGroups] = await queryInterface.sequelize.query(
        'SELECT COUNT(*) as count FROM permission_groups',
        { transaction }
      );

      // Seed permission groups if table is empty
      if (existingPermissionGroups[0].count === '0') {
        const permissionGroupRows = Object.values(PERMISSION_GROUPS).map(group => ({
          code: group.code,
          name: group.name,
          description: group.description,
          is_system: true,
          created_at: now,
          updated_at: now
        }));

        await queryInterface.bulkInsert('permission_groups', permissionGroupRows, { transaction });
        console.log(`✅ Seeded ${permissionGroupRows.length} permission groups`);
      }

      // Get permission groups map
      const [permissionGroupRecords] = await queryInterface.sequelize.query(
        'SELECT id, code FROM permission_groups',
        { transaction }
      );

      const permissionGroupMap = new Map(permissionGroupRecords.map(record => [record.code, record.id]));

      // Check if permissions already exist
      const [existingPermissions] = await queryInterface.sequelize.query(
        'SELECT COUNT(*) as count FROM permissions',
        { transaction }
      );

      // Seed permissions if table is empty
      if (existingPermissions[0].count === '0') {
        const permissionRows = ALL_PERMISSIONS.map(permission => {
          const groupId = permissionGroupMap.get(permission.groupCode);
          if (!groupId) {
            throw new Error(`Permission group not found for permission: ${permission.code} (groupCode: ${permission.groupCode})`);
          }
          return {
            code: permission.code,
            name: permission.name,
            description: permission.description,
            group_id: groupId,
            tenant_id: null,
            created_by: null,
            is_active: true,
            created_at: now,
            updated_at: now
          };
        });

        await queryInterface.bulkInsert('permissions', permissionRows, { transaction });
        console.log(`✅ Seeded ${permissionRows.length} permissions`);
      }

      // Get permissions map
      const [permissionRecords] = await queryInterface.sequelize.query(
        'SELECT id, code FROM permissions',
        { transaction }
      );

      const permissionMap = new Map(permissionRecords.map(record => [record.code, record.id]));

      // Check if role groups already exist
      const [existingRoleGroups] = await queryInterface.sequelize.query(
        'SELECT COUNT(*) as count FROM role_groups',
        { transaction }
      );

      // Seed role groups if table is empty
      if (existingRoleGroups[0].count === '0') {
        const roleGroupRows = Object.values(ROLE_GROUPS).map(group => ({
          code: group.code,
          name: group.name,
          description: group.description,
          scope: group.code === ROLE_GROUPS.SYSTEM_DEFAULT.code ? 'system' : 'tenant',
          created_at: now,
          updated_at: now
        }));

        await queryInterface.bulkInsert('role_groups', roleGroupRows, { transaction });
        console.log(`✅ Seeded ${roleGroupRows.length} role groups`);
      }

      // Get role groups map
      const [roleGroupRecords] = await queryInterface.sequelize.query(
        'SELECT id, code FROM role_groups',
        { transaction }
      );

      const roleGroupMap = new Map(roleGroupRecords.map(record => [record.code, record.id]));

      const systemRoleGroupId = roleGroupMap.get(ROLE_GROUPS.SYSTEM_DEFAULT.code);
      if (!systemRoleGroupId) {
        throw new Error('System role group not found');
      }

      // Seed default roles
      const requiredRoles = [
        {
          name: DEFAULT_ROLES.SUPER_ADMIN,
          description: 'Super administrator with full platform access.',
          is_system_role: true
        },
        {
          name: DEFAULT_ROLES.ADMIN,
          description: 'Tenant administrator with elevated privileges.',
          is_system_role: true
        },
        {
          name: DEFAULT_ROLES.MANAGER,
          description: 'Manager with team and resource management capabilities.',
          is_system_role: true
        },
        {
          name: DEFAULT_ROLES.EDITOR,
          description: 'Editor with content creation and modification permissions.',
          is_system_role: true
        },
        {
          name: DEFAULT_ROLES.APPROVER,
          description: 'Approver with review and approval permissions.',
          is_system_role: true
        }
      ];

      let rolesCreated = 0;
      let rolesUpdated = 0;

      for (const role of requiredRoles) {
        const [existing] = await queryInterface.sequelize.query(
          'SELECT id FROM roles WHERE name = ? AND tenant_id IS NULL LIMIT 1',
          {
            transaction,
            replacements: [role.name]
          }
        );

        if (existing.length === 0) {
          await queryInterface.bulkInsert('roles', [{
            name: role.name,
            description: role.description,
            tenant_id: null,
            group_id: systemRoleGroupId,
            is_system_role: role.is_system_role,
            is_active: true,
            created_at: now,
            updated_at: now
          }], { transaction });
          rolesCreated++;
        } else {
          await queryInterface.sequelize.query(
            `UPDATE roles SET description = ?, group_id = ?, is_system_role = TRUE, is_active = TRUE WHERE id = ?`,
            {
              transaction,
              replacements: [role.description, systemRoleGroupId, existing[0].id]
            }
          );
          rolesUpdated++;
        }
      }

      if (rolesCreated > 0) {
        console.log(`✅ Created ${rolesCreated} default roles`);
      }
      if (rolesUpdated > 0) {
        console.log(`✅ Updated ${rolesUpdated} existing roles`);
      }

      // Get roles map
      const [roleRecords] = await queryInterface.sequelize.query(
        'SELECT id, name FROM roles WHERE tenant_id IS NULL',
        { transaction }
      );

      const roleMap = new Map(roleRecords.map(record => [record.name, record.id]));

      // Clear existing role permissions to reseed
      await queryInterface.bulkDelete('role_permissions', null, { transaction });

      // Seed role permissions
      let totalRolePermissions = 0;

      for (const [roleKey, permissionCodes] of Object.entries(ROLE_PERMISSIONS)) {
        const roleId = roleMap.get(roleKey);
        if (!roleId) {
          console.warn(`⚠️  Role not found: ${roleKey}`);
          continue;
        }

        const rows = permissionCodes
          .filter(code => permissionMap.has(code))
          .map(code => ({
            role_id: roleId,
            permission_id: permissionMap.get(code),
            created_at: now,
            updated_at: now
          }));

        if (rows.length > 0) {
          await queryInterface.bulkInsert('role_permissions', rows, { transaction });
          totalRolePermissions += rows.length;
        }
      }

      console.log(`✅ Seeded ${totalRolePermissions} role-permission mappings`);

      await transaction.commit();
      console.log('✅ RBAC data seeding completed successfully');
    } catch (error) {
      await transaction.rollback();
      console.error('❌ Error seeding RBAC data:', error);
      throw error;
    }
  },

  down: async (queryInterface, Sequelize) => {
    const transaction = await queryInterface.sequelize.transaction();

    try {
      // Remove role permissions
      await queryInterface.bulkDelete('role_permissions', null, { transaction });

      // Remove default roles
      const defaultRoleNames = Object.values(DEFAULT_ROLES);
      for (const roleName of defaultRoleNames) {
        await queryInterface.bulkDelete('roles', {
          name: roleName,
          tenant_id: null
        }, { transaction });
      }

      // Remove permissions
      await queryInterface.bulkDelete('permissions', null, { transaction });

      // Remove permission groups
      await queryInterface.bulkDelete('permission_groups', null, { transaction });

      // Remove role groups
      await queryInterface.bulkDelete('role_groups', null, { transaction });

      await transaction.commit();
      console.log('✅ RBAC data rollback completed');
    } catch (error) {
      await transaction.rollback();
      console.error('❌ Error rolling back RBAC data:', error);
      throw error;
    }
  }
};


