'use strict';

const { PERMISSION_GROUPS } = require('../constants/permissionGroups');
const { PERMISSIONS } = require('../constants/permissions');

module.exports = {
  up: async (queryInterface, Sequelize) => {
    const transaction = await queryInterface.sequelize.transaction();

    try {
      const now = new Date();

      // Get permission group ID for SUBSCRIPTIONS
      const [permissionGroupRecords] = await queryInterface.sequelize.query(
        `SELECT id, code FROM permission_groups WHERE code = ?`,
        { 
          replacements: [PERMISSION_GROUPS.SUBSCRIPTIONS.code],
          transaction 
        }
      );

      if (permissionGroupRecords.length === 0) {
        throw new Error(`Permission group '${PERMISSION_GROUPS.SUBSCRIPTIONS.code}' not found`);
      }

      const groupId = permissionGroupRecords[0].id;

      // Check if subscriptions:create permission already exists
      const [existingPermission] = await queryInterface.sequelize.query(
        `SELECT id FROM permissions WHERE code = ?`,
        { 
          replacements: [PERMISSIONS.subscriptions.create.code],
          transaction 
        }
      );

      if (existingPermission.length === 0) {
        // Insert the new permission
        await queryInterface.bulkInsert('permissions', [{
          code: PERMISSIONS.subscriptions.create.code,
          name: PERMISSIONS.subscriptions.create.name,
          description: PERMISSIONS.subscriptions.create.description,
          group_id: groupId,
          tenant_id: null,
          created_by: null,
          is_active: true,
          created_at: now,
          updated_at: now
        }], { transaction });

        console.log(`✅ Added permission: ${PERMISSIONS.subscriptions.create.code}`);
      } else {
        console.log(`ℹ️  Permission ${PERMISSIONS.subscriptions.create.code} already exists`);
      }

      // Get the permission ID
      const [permissionRecord] = await queryInterface.sequelize.query(
        `SELECT id FROM permissions WHERE code = ?`,
        { 
          replacements: [PERMISSIONS.subscriptions.create.code],
          transaction 
        }
      );

      const permissionId = permissionRecord[0].id;

      // Get all roles that should have this permission (superAdmin and admin)
      const [roles] = await queryInterface.sequelize.query(
        `SELECT id, name FROM roles WHERE name IN ('superAdmin', 'admin') AND is_system_role = true`,
        { transaction }
      );

      // Add permission to superAdmin and admin roles
      for (const role of roles) {
        // Check if role-permission mapping already exists
        // role_permissions table has composite primary key (role_id, permission_id), no id column
        const [existingMapping] = await queryInterface.sequelize.query(
          `SELECT role_id, permission_id FROM role_permissions WHERE role_id = ? AND permission_id = ?`,
          { 
            replacements: [role.id, permissionId],
            transaction 
          }
        );

        if (existingMapping.length === 0) {
          await queryInterface.bulkInsert('role_permissions', [{
            role_id: role.id,
            permission_id: permissionId,
            created_at: now,
            updated_at: now
          }], { transaction });

          console.log(`✅ Added permission ${PERMISSIONS.subscriptions.create.code} to role: ${role.name}`);
        } else {
          console.log(`ℹ️  Permission ${PERMISSIONS.subscriptions.create.code} already exists for role: ${role.name}`);
        }
      }

      await transaction.commit();
      console.log('✅ Migration completed: Added subscriptions:create permission');
    } catch (error) {
      await transaction.rollback();
      console.error('❌ Migration failed:', error);
      throw error;
    }
  },

  down: async (queryInterface, Sequelize) => {
    const transaction = await queryInterface.sequelize.transaction();

    try {
      // Get permission ID
      const [permissionRecord] = await queryInterface.sequelize.query(
        `SELECT id FROM permissions WHERE code = ?`,
        { 
          replacements: [PERMISSIONS.subscriptions.create.code],
          transaction 
        }
      );

      if (permissionRecord.length > 0) {
        const permissionId = permissionRecord[0].id;

        // Remove from role_permissions
        await queryInterface.sequelize.query(
          `DELETE FROM role_permissions WHERE permission_id = ?`,
          { 
            replacements: [permissionId],
            transaction 
          }
        );

        // Remove permission
        await queryInterface.sequelize.query(
          `DELETE FROM permissions WHERE code = ?`,
          { 
            replacements: [PERMISSIONS.subscriptions.create.code],
            transaction 
          }
        );
      }

      await transaction.commit();
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  }
};

