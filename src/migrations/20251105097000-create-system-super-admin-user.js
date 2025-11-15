'use strict';

const bcrypt = require('bcrypt');
const { DEFAULT_ROLES } = require('../constants/roles');

module.exports = {
  up: async (queryInterface, Sequelize) => {
    const transaction = await queryInterface.sequelize.transaction();

    try {
      const now = new Date();

      // Step 1: Create or find a system tenant for super admin
      const [existingSystemTenant] = await queryInterface.sequelize.query(
        `SELECT id FROM tenants WHERE name = 'System' OR domain = 'system' LIMIT 1`,
        { transaction }
      );

      let systemTenantId;
      if (existingSystemTenant.length > 0) {
        systemTenantId = existingSystemTenant[0].id;
        console.log(`ℹ️  Using existing system tenant (ID: ${systemTenantId})`);
      } else {
        // Create system tenant
        // Note: created_by is required, but for system tenant we can use NULL or 0
        // First check if created_by column exists and if it allows null
        const [tenantColumns] = await queryInterface.sequelize.query(
          `SELECT column_name, is_nullable FROM information_schema.columns 
           WHERE table_name = 'tenants' AND column_name = 'created_by'`,
          { transaction }
        );

        let createdByValue = null;
        if (tenantColumns.length > 0 && tenantColumns[0].is_nullable === 'NO') {
          // If created_by is required and not nullable, we'll need to create the user first
          // For now, we'll use a workaround: create tenant without created_by, then update
          createdByValue = 0; // Use 0 as system user ID
        }

        const [systemTenantResult] = await queryInterface.sequelize.query(
          `INSERT INTO tenants (name, domain, timezone, status, created_by, created_at, updated_at)
           VALUES ('System', 'system', 'UTC', 'active', ?, ?, ?)
           RETURNING id`,
          {
            replacements: [createdByValue, now, now],
            transaction
          }
        );
        systemTenantId = systemTenantResult[0].id;
        console.log(`✅ Created system tenant (ID: ${systemTenantId})`);
      }

      // Step 2: Get the superAdmin role
      const [superAdminRole] = await queryInterface.sequelize.query(
        `SELECT id FROM roles WHERE name = ? AND is_system_role = true LIMIT 1`,
        {
          replacements: [DEFAULT_ROLES.SUPER_ADMIN],
          transaction
        }
      );

      if (superAdminRole.length === 0) {
        throw new Error(`SuperAdmin role not found. Please run role seeding migrations first.`);
      }

      const superAdminRoleId = superAdminRole[0].id;
      console.log(`✅ Found superAdmin role (ID: ${superAdminRoleId})`);

      // Step 3: Check if super admin user already exists
      const [existingSuperAdmin] = await queryInterface.sequelize.query(
        `SELECT id, email FROM users WHERE email = ? LIMIT 1`,
        {
          replacements: ['superadmin@ranblitz.com'],
          transaction
        }
      );

      if (existingSuperAdmin.length > 0) {
        console.log(`ℹ️  Super admin user already exists: ${existingSuperAdmin[0].email}`);
        console.log(`ℹ️  Skipping creation. If you want to reset, please delete the user first.`);
        await transaction.commit();
        return;
      }

      // Step 4: Hash password for super admin
      const defaultPassword = 'SuperAdmin@123!'; // Change this in production!
      const salt = await bcrypt.genSalt(10);
      const hashedPassword = await bcrypt.hash(defaultPassword, salt);

      // Step 5: Create super admin user
      const [superAdminUser] = await queryInterface.sequelize.query(
        `INSERT INTO users (
          email, 
          password, 
          name, 
          tenant_id, 
          role_id, 
          is_active, 
          twofa_enabled, 
          created_at, 
          updated_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        RETURNING id, email, name`,
        {
          replacements: [
            'superadmin@ranblitz.com',
            hashedPassword,
            'Super Administrator',
            systemTenantId,
            superAdminRoleId,
            true,
            false,
            now,
            now
          ],
          transaction
        }
      );

      const superAdminUserId = superAdminUser[0].id;
      console.log(`✅ Created super admin user:`);
      console.log(`   - ID: ${superAdminUserId}`);
      console.log(`   - Email: ${superAdminUser[0].email}`);
      console.log(`   - Name: ${superAdminUser[0].name}`);
      console.log(`   - Role: ${DEFAULT_ROLES.SUPER_ADMIN}`);
      console.log(`   - Tenant ID: ${systemTenantId}`);
      console.log(`   - Default Password: ${defaultPassword}`);
      console.log(`   ⚠️  IMPORTANT: Change the default password after first login!`);

      // Step 6: Assign role to user in user_roles table (required for RBAC system)
      const [existingUserRole] = await queryInterface.sequelize.query(
        `SELECT user_id, role_id FROM user_roles WHERE user_id = ? AND role_id = ?`,
        {
          replacements: [superAdminUserId, superAdminRoleId],
          transaction
        }
      );

      if (existingUserRole.length === 0) {
        await queryInterface.sequelize.query(
          `INSERT INTO user_roles (user_id, role_id, is_default, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?)
           ON CONFLICT (user_id, role_id) DO UPDATE SET is_default = EXCLUDED.is_default`,
          {
            replacements: [superAdminUserId, superAdminRoleId, true, now, now],
            transaction
          }
        );
        console.log(`✅ Assigned superAdmin role to user in user_roles table`);
      } else {
        // Update to set as default if it exists
        await queryInterface.sequelize.query(
          `UPDATE user_roles SET is_default = true WHERE user_id = ? AND role_id = ?`,
          {
            replacements: [superAdminUserId, superAdminRoleId],
            transaction
          }
        );
        console.log(`✅ Updated user_roles to set superAdmin as default role`);
      }

      // Step 7: Verify that superAdmin role has all permissions
      const [allPermissions] = await queryInterface.sequelize.query(
        `SELECT COUNT(*) as count FROM permissions WHERE is_active = true`,
        { transaction }
      );

      const [rolePermissions] = await queryInterface.sequelize.query(
        `SELECT COUNT(*) as count FROM role_permissions WHERE role_id = ?`,
        {
          replacements: [superAdminRoleId],
          transaction
        }
      );

      const totalPermissions = parseInt(allPermissions[0].count);
      const assignedPermissions = parseInt(rolePermissions[0].count);

      console.log(`✅ Permission status:`);
      console.log(`   - Total permissions in system: ${totalPermissions}`);
      console.log(`   - Permissions assigned to superAdmin role: ${assignedPermissions}`);

      if (assignedPermissions < totalPermissions) {
        console.log(`   ⚠️  Warning: SuperAdmin role may not have all permissions assigned.`);
        console.log(`   ⚠️  Please run permission seeding migrations to ensure all permissions are assigned.`);
      }

      await transaction.commit();
      console.log('✅ Migration completed: System super admin user created successfully');
      console.log('');
      console.log('📋 Super Admin Credentials:');
      console.log('   Email: superadmin@ranblitz.com');
      console.log(`   Password: ${defaultPassword}`);
      console.log('   ⚠️  SECURITY: Change this password immediately after first login!');
    } catch (error) {
      await transaction.rollback();
      console.error('❌ Migration failed:', error);
      throw error;
    }
  },

  down: async (queryInterface, Sequelize) => {
    const transaction = await queryInterface.sequelize.transaction();

    try {
      // Delete super admin user
      await queryInterface.sequelize.query(
        `DELETE FROM users WHERE email = ?`,
        {
          replacements: ['superadmin@ranblitz.com'],
          transaction
        }
      );

      // Optionally delete system tenant if it was created by this migration
      // Note: This is commented out to avoid deleting tenants that might have other data
      // await queryInterface.sequelize.query(
      //   `DELETE FROM tenants WHERE name = 'System' AND domain = 'system'`,
      //   { transaction }
      // );

      await transaction.commit();
      console.log('✅ Rollback completed: Super admin user removed');
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  }
};

