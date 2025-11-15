const bcrypt = require('bcrypt');
const sequelize = require('../config/database');
const { Op } = require('sequelize');
const { DEFAULT_ROLES } = require('../constants/roles');
const { User, Tenant, Role, UserRole } = require('../models');

async function createSuperAdmin() {
  const transaction = await sequelize.transaction();

  try {
    console.log('🚀 Starting super admin creation...\n');

    // Step 1: Create or find system tenant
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
      // Use raw SQL to create tenant with created_by = 0 (system user)
      const [result] = await sequelize.query(
        `INSERT INTO tenants (name, domain, timezone, status, created_by, created_at, updated_at)
         VALUES ('System', 'system', 'UTC', 'active', 0, NOW(), NOW())
         RETURNING id, name, domain`,
        { transaction }
      );
      systemTenant = {
        id: result[0].id,
        name: result[0].name,
        domain: result[0].domain
      };
      console.log(`✅ Created system tenant (ID: ${systemTenant.id})`);
    } else {
      console.log(`ℹ️  Using existing system tenant (ID: ${systemTenant.id})`);
    }

    // Step 2: Get superAdmin role
    const superAdminRole = await Role.findOne({
      where: {
        name: DEFAULT_ROLES.SUPER_ADMIN,
        is_system_role: true
      },
      transaction
    });

    if (!superAdminRole) {
      throw new Error(`SuperAdmin role not found. Please run role seeding migrations first.`);
    }

    console.log(`✅ Found superAdmin role (ID: ${superAdminRole.id})`);

    // Step 3: Check if super admin already exists
    const existingSuperAdmin = await User.findOne({
      where: {
        email: 'superadmin@ranblitz.com'
      },
      transaction
    });

    if (existingSuperAdmin) {
      console.log(`ℹ️  Super admin user already exists: ${existingSuperAdmin.email}`);
      console.log(`   - ID: ${existingSuperAdmin.id}`);
      console.log(`   - Name: ${existingSuperAdmin.name}`);
      await transaction.commit();
      return;
    }

    // Step 4: Hash password
    const defaultPassword = 'SuperAdmin@123!';
    const salt = await bcrypt.genSalt(10);
    const hashedPassword = await bcrypt.hash(defaultPassword, salt);

    // Step 5: Create super admin user
    const superAdminUser = await User.create({
      email: 'superadmin@ranblitz.com',
      password: hashedPassword,
      name: 'Super Administrator',
      tenant_id: systemTenant.id,
      is_active: true,
      twofa_enabled: false
    }, { transaction });

    console.log(`✅ Created super admin user:`);
    console.log(`   - ID: ${superAdminUser.id}`);
    console.log(`   - Email: ${superAdminUser.email}`);
    console.log(`   - Name: ${superAdminUser.name}`);
    console.log(`   - Role: ${DEFAULT_ROLES.SUPER_ADMIN}`);
    console.log(`   - Tenant ID: ${systemTenant.id}`);

    // Step 6: Assign role in user_roles table
    const [userRole, created] = await UserRole.findOrCreate({
      where: {
        user_id: superAdminUser.id,
        role_id: superAdminRole.id
      },
      defaults: {
        is_default: true
      },
      transaction
    });

    if (!created) {
      await userRole.update({ is_default: true }, { transaction });
    }

    console.log(`✅ Assigned superAdmin role to user in user_roles table`);

    await transaction.commit();
    console.log('\n✅ Super admin user created successfully!');
    console.log('\n📋 Super Admin Credentials:');
    console.log('   Email: superadmin@ranblitz.com');
    console.log(`   Password: ${defaultPassword}`);
    console.log('   ⚠️  SECURITY: Change this password immediately after first login!');
  } catch (error) {
    await transaction.rollback();
    console.error('❌ Error creating super admin:', error);
    throw error;
  } finally {
    await sequelize.close();
  }
}

// Run the script
createSuperAdmin()
  .then(() => {
    console.log('\n✅ Script completed successfully');
    process.exit(0);
  })
  .catch((error) => {
    console.error('\n❌ Script failed:', error);
    process.exit(1);
  });

