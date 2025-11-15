#!/usr/bin/env node

/**
 * RBAC Setup Script
 * 
 * This script creates:
 * - Permission Groups
 * - Permissions
 * - Role Groups
 * - Default Roles (superAdmin, admin, manager, editor, approver)
 * - Role-Permission mappings
 * - Super Admin User
 * 
 * Run with: node setup-rbac.js
 */

require('dotenv').config();
const bcrypt = require('bcrypt');
const sequelize = require('./src/config/database');
const { PERMISSION_GROUPS } = require('./src/constants/permissionGroups');
const { PERMISSIONS, ALL_PERMISSIONS, ROLE_PERMISSIONS } = require('./src/constants/permissions');
const { ROLE_GROUPS, DEFAULT_ROLES } = require('./src/constants/roles');

// Import models
require('./src/models');

const { Op } = require('sequelize');
const { Tenant, Role, User, UserRole, PermissionGroup, Permission, RoleGroup, RolePermission } = require('./src/models');

async function setupRBAC() {
  const transaction = await sequelize.transaction();

  try {
    console.log('🚀 Starting RBAC Setup...\n');
    const now = new Date();

    // ============================================
    // Step 1: Create Permission Groups
    // ============================================
    console.log('📦 Step 1: Creating Permission Groups...');
    let permissionGroupsCreated = 0;
    let permissionGroupsUpdated = 0;

    for (const group of Object.values(PERMISSION_GROUPS)) {
      const [existing] = await PermissionGroup.findOrCreate({
        where: { code: group.code },
        defaults: {
          code: group.code,
          name: group.name,
          description: group.description,
          is_system: true,
          created_at: now,
          updated_at: now
        },
        transaction
      });

      if (existing.isNewRecord) {
        permissionGroupsCreated++;
      } else {
        // Update existing group
        await existing.update({
          name: group.name,
          description: group.description,
          is_system: true,
          updated_at: now
        }, { transaction });
        permissionGroupsUpdated++;
      }
    }

    console.log(`   ✅ Created ${permissionGroupsCreated} permission groups`);
    if (permissionGroupsUpdated > 0) {
      console.log(`   ✅ Updated ${permissionGroupsUpdated} existing permission groups`);
    }

    // Get permission groups map
    const permissionGroups = await PermissionGroup.findAll({ transaction });
    const permissionGroupMap = new Map(permissionGroups.map(pg => [pg.code, pg.id]));

    // ============================================
    // Step 2: Create Permissions
    // ============================================
    console.log('\n📦 Step 2: Creating Permissions...');
    let permissionsCreated = 0;
    let permissionsUpdated = 0;

    for (const permission of ALL_PERMISSIONS) {
      const groupId = permissionGroupMap.get(permission.groupCode);
      if (!groupId) {
        throw new Error(`Permission group not found for permission: ${permission.code} (groupCode: ${permission.groupCode})`);
      }

      const [existing] = await Permission.findOrCreate({
        where: { code: permission.code },
        defaults: {
          code: permission.code,
          name: permission.name,
          description: permission.description,
          group_id: groupId,
          tenant_id: null,
          created_by: null,
          is_active: true,
          created_at: now,
          updated_at: now
        },
        transaction
      });

      if (existing.isNewRecord) {
        permissionsCreated++;
      } else {
        // Update existing permission
        await existing.update({
          name: permission.name,
          description: permission.description,
          group_id: groupId,
          is_active: true,
          updated_at: now
        }, { transaction });
        permissionsUpdated++;
      }
    }

    console.log(`   ✅ Created ${permissionsCreated} permissions`);
    if (permissionsUpdated > 0) {
      console.log(`   ✅ Updated ${permissionsUpdated} existing permissions`);
    }

    // Get permissions map
    const permissions = await Permission.findAll({ transaction });
    const permissionMap = new Map(permissions.map(p => [p.code, p.id]));

    // ============================================
    // Step 3: Create Role Groups
    // ============================================
    console.log('\n📦 Step 3: Creating Role Groups...');
    let roleGroupsCreated = 0;
    let roleGroupsUpdated = 0;

    for (const group of Object.values(ROLE_GROUPS)) {
      const [existing] = await RoleGroup.findOrCreate({
        where: { code: group.code },
        defaults: {
          code: group.code,
          name: group.name,
          description: group.description,
          scope: group.code === ROLE_GROUPS.SYSTEM_DEFAULT.code ? 'system' : 'tenant',
          created_at: now,
          updated_at: now
        },
        transaction
      });

      if (existing.isNewRecord) {
        roleGroupsCreated++;
      } else {
        // Update existing group
        await existing.update({
          name: group.name,
          description: group.description,
          scope: group.code === ROLE_GROUPS.SYSTEM_DEFAULT.code ? 'system' : 'tenant',
          updated_at: now
        }, { transaction });
        roleGroupsUpdated++;
      }
    }

    console.log(`   ✅ Created ${roleGroupsCreated} role groups`);
    if (roleGroupsUpdated > 0) {
      console.log(`   ✅ Updated ${roleGroupsUpdated} existing role groups`);
    }

    // Get role groups map
    const roleGroups = await RoleGroup.findAll({ transaction });
    const roleGroupMap = new Map(roleGroups.map(rg => [rg.code, rg.id]));
    const systemRoleGroupId = roleGroupMap.get(ROLE_GROUPS.SYSTEM_DEFAULT.code);

    if (!systemRoleGroupId) {
      throw new Error('System role group not found');
    }

    // ============================================
    // Step 4: Create Default Roles
    // ============================================
    console.log('\n📦 Step 4: Creating Default Roles...');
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
    const roleMap = new Map();

    for (const roleData of requiredRoles) {
      const [role, created] = await Role.findOrCreate({
        where: {
          name: roleData.name,
          tenant_id: null
        },
        defaults: {
          name: roleData.name,
          description: roleData.description,
          tenant_id: null,
          group_id: systemRoleGroupId,
          is_system_role: roleData.is_system_role,
          is_active: true,
          created_at: now,
          updated_at: now
        },
        transaction
      });

      if (created) {
        rolesCreated++;
      } else {
        // Update existing role
        await role.update({
          description: roleData.description,
          group_id: systemRoleGroupId,
          is_system_role: roleData.is_system_role,
          is_active: true,
          updated_at: now
        }, { transaction });
        rolesUpdated++;
      }

      roleMap.set(roleData.name, role.id);
    }

    console.log(`   ✅ Created ${rolesCreated} default roles`);
    if (rolesUpdated > 0) {
      console.log(`   ✅ Updated ${rolesUpdated} existing roles`);
    }

    // ============================================
    // Step 5: Assign Permissions to Roles
    // ============================================
    console.log('\n📦 Step 5: Assigning Permissions to Roles...');
    
    // Clear existing role permissions to reseed
    await RolePermission.destroy({ where: {}, transaction });
    console.log('   🗑️  Cleared existing role-permission mappings');

    let totalRolePermissions = 0;

    for (const [roleKey, permissionCodes] of Object.entries(ROLE_PERMISSIONS)) {
      const roleId = roleMap.get(roleKey);
      if (!roleId) {
        console.warn(`   ⚠️  Role not found: ${roleKey}`);
        continue;
      }

      const rolePermissionRows = permissionCodes
        .filter(code => permissionMap.has(code))
        .map(code => ({
          role_id: roleId,
          permission_id: permissionMap.get(code),
          created_at: now,
          updated_at: now
        }));

      if (rolePermissionRows.length > 0) {
        await RolePermission.bulkCreate(rolePermissionRows, { transaction });
        totalRolePermissions += rolePermissionRows.length;
        console.log(`   ✅ Assigned ${rolePermissionRows.length} permissions to ${roleKey} role`);
      }
    }

    console.log(`   ✅ Total ${totalRolePermissions} role-permission mappings created`);

    // ============================================
    // Step 6: Create System Tenant
    // ============================================
    console.log('\n📦 Step 6: Creating System Tenant...');
    let systemTenant = await Tenant.findOne({
      where: {
        [Op.or]: [
          { name: 'System' },
          { domain: 'system' }
        ]
      },
      transaction
    });

    if (!systemTenant) {
      systemTenant = await Tenant.create({
        name: 'System',
        domain: 'system',
        timezone: 'UTC',
        status: 'active',
        created_by: 0,
        plan: 'free'
      }, { transaction });
      console.log(`   ✅ Created system tenant (ID: ${systemTenant.id})`);
    } else {
      console.log(`   ℹ️  Using existing system tenant (ID: ${systemTenant.id})`);
    }

    // ============================================
    // Step 7: Create Super Admin User
    // ============================================
    console.log('\n📦 Step 7: Creating Super Admin User...');
    
    const superAdminRoleId = roleMap.get(DEFAULT_ROLES.SUPER_ADMIN);
    if (!superAdminRoleId) {
      throw new Error('SuperAdmin role not found');
    }

    // Check if super admin already exists
    const existingSuperAdmin = await User.findOne({
      where: {
        email: 'superadmin@ranblitz.com'
      },
      transaction
    });

    if (existingSuperAdmin) {
      console.log(`   ℹ️  Super admin user already exists: ${existingSuperAdmin.email}`);
      console.log(`      - ID: ${existingSuperAdmin.id}`);
      console.log(`      - Name: ${existingSuperAdmin.name}`);
      
      // Ensure user is assigned to superAdmin role
      const [userRole] = await UserRole.findOrCreate({
        where: {
          user_id: existingSuperAdmin.id,
          role_id: superAdminRoleId
        },
        defaults: {
          is_default: true
        },
        transaction
      });

      if (!userRole.isNewRecord) {
        await userRole.update({ is_default: true }, { transaction });
      }
      console.log(`   ✅ Verified superAdmin role assignment`);
    } else {
      // Hash password
      const defaultPassword = 'SuperAdmin@123!';
      const salt = await bcrypt.genSalt(10);
      const hashedPassword = await bcrypt.hash(defaultPassword, salt);

      // Create super admin user
      const superAdminUser = await User.create({
        email: 'superadmin@ranblitz.com',
        password: hashedPassword,
        name: 'Super Administrator',
        tenant_id: systemTenant.id,
        is_active: true,
        twofa_enabled: false
      }, { transaction });

      console.log(`   ✅ Created super admin user:`);
      console.log(`      - ID: ${superAdminUser.id}`);
      console.log(`      - Email: ${superAdminUser.email}`);
      console.log(`      - Name: ${superAdminUser.name}`);

      // Assign superAdmin role
      await UserRole.create({
        user_id: superAdminUser.id,
        role_id: superAdminRoleId,
        is_default: true
      }, { transaction });

      console.log(`   ✅ Assigned superAdmin role to user`);
      console.log(`\n   📋 Super Admin Credentials:`);
      console.log(`      Email: superadmin@ranblitz.com`);
      console.log(`      Password: ${defaultPassword}`);
      console.log(`      ⚠️  SECURITY: Change this password immediately after first login!`);
    }

    await transaction.commit();
    console.log('\n✅ RBAC Setup completed successfully!');
    console.log('\n📊 Summary:');
    console.log(`   - Permission Groups: ${permissionGroups.length}`);
    console.log(`   - Permissions: ${permissions.length}`);
    console.log(`   - Role Groups: ${roleGroups.length}`);
    console.log(`   - Default Roles: ${roleMap.size}`);
    console.log(`   - Role-Permission Mappings: ${totalRolePermissions}`);
    console.log(`   - Super Admin: superadmin@ranblitz.com`);
    
  } catch (error) {
    await transaction.rollback();
    console.error('\n❌ Error setting up RBAC:', error);
    throw error;
  } finally {
    await sequelize.close();
  }
}

// Run the script
setupRBAC()
  .then(() => {
    console.log('\n✅ Script completed successfully');
    process.exit(0);
  })
  .catch((error) => {
    console.error('\n❌ Script failed:', error);
    process.exit(1);
  });

