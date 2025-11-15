'use strict';

const { PERMISSION_GROUPS } = require('../constants/permissionGroups');
const { PERMISSIONS, ALL_PERMISSIONS, ROLE_PERMISSIONS } = require('../constants/permissions');
const { ROLE_GROUPS, DEFAULT_ROLES } = require('../constants/roles');

module.exports = {
  up: async (queryInterface, Sequelize) => {
    const transaction = await queryInterface.sequelize.transaction();

    try {
      // Ensure required columns exist before proceeding
      const [rolesColumns] = await queryInterface.sequelize.query(
        `SELECT column_name FROM information_schema.columns 
         WHERE table_name = 'roles' AND column_name IN ('tenant_id', 'is_system_role')`,
        { transaction }
      );
      const existingRolesColumns = rolesColumns.map(row => row.column_name);

      const [usersColumns] = await queryInterface.sequelize.query(
        `SELECT column_name FROM information_schema.columns 
         WHERE table_name = 'users' AND column_name = 'role_id'`,
        { transaction }
      );

      // Check and add roles.tenant_id if missing
      if (!existingRolesColumns.includes('tenant_id')) {
        await queryInterface.addColumn('roles', 'tenant_id', {
          type: Sequelize.INTEGER,
          allowNull: true,
          references: {
            model: 'tenants',
            key: 'id'
          },
          onUpdate: 'CASCADE',
          onDelete: 'CASCADE'
        }, { transaction });
      }

      // Check and add roles.is_system_role if missing
      if (!existingRolesColumns.includes('is_system_role')) {
        await queryInterface.addColumn('roles', 'is_system_role', {
          type: Sequelize.BOOLEAN,
          defaultValue: false,
          allowNull: false
        }, { transaction });
      }

      // Check and add users.role_id if missing
      if (usersColumns.length === 0) {
        await queryInterface.addColumn('users', 'role_id', {
          type: Sequelize.INTEGER,
          allowNull: true,
          references: {
            model: 'roles',
            key: 'id'
          },
          onUpdate: 'CASCADE',
          onDelete: 'RESTRICT'
        }, { transaction });
      }

      // Create core RBAC tables
      await queryInterface.createTable('permission_groups', {
        id: {
          type: Sequelize.INTEGER,
          autoIncrement: true,
          primaryKey: true
        },
        code: {
          type: Sequelize.STRING,
          allowNull: false,
          unique: true
        },
        name: {
          type: Sequelize.STRING,
          allowNull: false
        },
        description: {
          type: Sequelize.TEXT,
          allowNull: true
        },
        is_system: {
          type: Sequelize.BOOLEAN,
          allowNull: false,
          defaultValue: true
        },
        created_at: {
          type: Sequelize.DATE,
          allowNull: false,
          defaultValue: Sequelize.fn('NOW')
        },
        updated_at: {
          type: Sequelize.DATE,
          allowNull: false,
          defaultValue: Sequelize.fn('NOW')
        }
      }, { transaction });

      await queryInterface.createTable('role_groups', {
        id: {
          type: Sequelize.INTEGER,
          autoIncrement: true,
          primaryKey: true
        },
        code: {
          type: Sequelize.STRING,
          allowNull: false,
          unique: true
        },
        name: {
          type: Sequelize.STRING,
          allowNull: false
        },
        description: {
          type: Sequelize.TEXT,
          allowNull: true
        },
        scope: {
          type: Sequelize.ENUM('system', 'tenant'),
          allowNull: false,
          defaultValue: 'tenant'
        },
        created_at: {
          type: Sequelize.DATE,
          allowNull: false,
          defaultValue: Sequelize.fn('NOW')
        },
        updated_at: {
          type: Sequelize.DATE,
          allowNull: false,
          defaultValue: Sequelize.fn('NOW')
        }
      }, { transaction });

      // Extend roles table
      await queryInterface.addColumn('roles', 'description', {
        type: Sequelize.TEXT,
        allowNull: true
      }, { transaction });

      await queryInterface.addColumn('roles', 'group_id', {
        type: Sequelize.INTEGER,
        allowNull: true,
        references: {
          model: 'role_groups',
          key: 'id'
        },
        onUpdate: 'CASCADE',
        onDelete: 'SET NULL'
      }, { transaction });

      await queryInterface.addColumn('roles', 'is_active', {
        type: Sequelize.BOOLEAN,
        allowNull: false,
        defaultValue: true
      }, { transaction });

      // Permissions table
      await queryInterface.createTable('permissions', {
        id: {
          type: Sequelize.INTEGER,
          autoIncrement: true,
          primaryKey: true
        },
        code: {
          type: Sequelize.STRING,
          allowNull: false,
          unique: true
        },
        name: {
          type: Sequelize.STRING,
          allowNull: false
        },
        description: {
          type: Sequelize.TEXT,
          allowNull: true
        },
        group_id: {
          type: Sequelize.INTEGER,
          allowNull: false,
          references: {
            model: 'permission_groups',
            key: 'id'
          },
          onUpdate: 'CASCADE',
          onDelete: 'CASCADE'
        },
        tenant_id: {
          type: Sequelize.INTEGER,
          allowNull: true,
          references: {
            model: 'tenants',
            key: 'id'
          },
          onUpdate: 'CASCADE',
          onDelete: 'CASCADE'
        },
        created_by: {
          type: Sequelize.INTEGER,
          allowNull: true
        },
        is_active: {
          type: Sequelize.BOOLEAN,
          allowNull: false,
          defaultValue: true
        },
        created_at: {
          type: Sequelize.DATE,
          allowNull: false,
          defaultValue: Sequelize.fn('NOW')
        },
        updated_at: {
          type: Sequelize.DATE,
          allowNull: false,
          defaultValue: Sequelize.fn('NOW')
        }
      }, { transaction });

      // Pivot tables
      await queryInterface.createTable('role_permissions', {
        role_id: {
          type: Sequelize.INTEGER,
          allowNull: false,
          references: {
            model: 'roles',
            key: 'id'
          },
          onUpdate: 'CASCADE',
          onDelete: 'CASCADE'
        },
        permission_id: {
          type: Sequelize.INTEGER,
          allowNull: false,
          references: {
            model: 'permissions',
            key: 'id'
          },
          onUpdate: 'CASCADE',
          onDelete: 'CASCADE'
        },
        created_at: {
          type: Sequelize.DATE,
          allowNull: false,
          defaultValue: Sequelize.fn('NOW')
        },
        updated_at: {
          type: Sequelize.DATE,
          allowNull: false,
          defaultValue: Sequelize.fn('NOW')
        }
      }, { transaction });

      await queryInterface.addConstraint('role_permissions', {
        fields: ['role_id', 'permission_id'],
        type: 'primary key',
        name: 'role_permissions_pkey',
        transaction
      });

      await queryInterface.createTable('user_roles', {
        user_id: {
          type: Sequelize.INTEGER,
          allowNull: false,
          references: {
            model: 'users',
            key: 'id'
          },
          onUpdate: 'CASCADE',
          onDelete: 'CASCADE'
        },
        role_id: {
          type: Sequelize.INTEGER,
          allowNull: false,
          references: {
            model: 'roles',
            key: 'id'
          },
          onUpdate: 'CASCADE',
          onDelete: 'CASCADE'
        },
        is_default: {
          type: Sequelize.BOOLEAN,
          allowNull: false,
          defaultValue: false
        },
        created_at: {
          type: Sequelize.DATE,
          allowNull: false,
          defaultValue: Sequelize.fn('NOW')
        },
        updated_at: {
          type: Sequelize.DATE,
          allowNull: false,
          defaultValue: Sequelize.fn('NOW')
        }
      }, { transaction });

      await queryInterface.addConstraint('user_roles', {
        fields: ['user_id', 'role_id'],
        type: 'primary key',
        name: 'user_roles_pkey',
        transaction
      });

      await queryInterface.createTable('user_direct_permissions', {
        user_id: {
          type: Sequelize.INTEGER,
          allowNull: false,
          references: {
            model: 'users',
            key: 'id'
          },
          onUpdate: 'CASCADE',
          onDelete: 'CASCADE'
        },
        permission_id: {
          type: Sequelize.INTEGER,
          allowNull: false,
          references: {
            model: 'permissions',
            key: 'id'
          },
          onUpdate: 'CASCADE',
          onDelete: 'CASCADE'
        },
        created_at: {
          type: Sequelize.DATE,
          allowNull: false,
          defaultValue: Sequelize.fn('NOW')
        },
        updated_at: {
          type: Sequelize.DATE,
          allowNull: false,
          defaultValue: Sequelize.fn('NOW')
        }
      }, { transaction });

      await queryInterface.addConstraint('user_direct_permissions', {
        fields: ['user_id', 'permission_id'],
        type: 'primary key',
        name: 'user_direct_permissions_pkey',
        transaction
      });

      await queryInterface.createTable('user_revoked_permissions', {
        user_id: {
          type: Sequelize.INTEGER,
          allowNull: false,
          references: {
            model: 'users',
            key: 'id'
          },
          onUpdate: 'CASCADE',
          onDelete: 'CASCADE'
        },
        permission_id: {
          type: Sequelize.INTEGER,
          allowNull: false,
          references: {
            model: 'permissions',
            key: 'id'
          },
          onUpdate: 'CASCADE',
          onDelete: 'CASCADE'
        },
        created_at: {
          type: Sequelize.DATE,
          allowNull: false,
          defaultValue: Sequelize.fn('NOW')
        },
        updated_at: {
          type: Sequelize.DATE,
          allowNull: false,
          defaultValue: Sequelize.fn('NOW')
        }
      }, { transaction });

      await queryInterface.addConstraint('user_revoked_permissions', {
        fields: ['user_id', 'permission_id'],
        type: 'primary key',
        name: 'user_revoked_permissions_pkey',
        transaction
      });

      // Remove legacy JSON columns (only if they exist)
      const [rolesPermColumns] = await queryInterface.sequelize.query(
        `SELECT column_name FROM information_schema.columns 
         WHERE table_name = 'roles' AND column_name = 'permissions'`,
        { transaction }
      );
      if (rolesPermColumns.length > 0) {
        await queryInterface.removeColumn('roles', 'permissions', { transaction });
      }

      const [usersPermColumns] = await queryInterface.sequelize.query(
        `SELECT column_name FROM information_schema.columns 
         WHERE table_name = 'users' AND column_name = 'permissions'`,
        { transaction }
      );
      if (usersPermColumns.length > 0) {
        await queryInterface.removeColumn('users', 'permissions', { transaction });
      }

      const now = new Date();

      // Seed permission groups
      const permissionGroupRows = Object.values(PERMISSION_GROUPS).map(group => ({
        code: group.code,
        name: group.name,
        description: group.description,
        is_system: true,
        created_at: now,
        updated_at: now
      }));

      await queryInterface.bulkInsert('permission_groups', permissionGroupRows, { transaction });

      const [permissionGroupRecords] = await queryInterface.sequelize.query(
        'SELECT id, code FROM permission_groups',
        { transaction }
      );

      const permissionGroupMap = new Map(permissionGroupRecords.map(record => [record.code, record.id]));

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

      const [permissionRecords] = await queryInterface.sequelize.query(
        'SELECT id, code FROM permissions',
        { transaction }
      );

      const permissionMap = new Map(permissionRecords.map(record => [record.code, record.id]));

      // Seed role groups
      const roleGroupRows = Object.values(ROLE_GROUPS).map(group => ({
        code: group.code,
        name: group.name,
        description: group.description,
        scope: group.code === ROLE_GROUPS.SYSTEM_DEFAULT.code ? 'system' : 'tenant',
        created_at: now,
        updated_at: now
      }));

      await queryInterface.bulkInsert('role_groups', roleGroupRows, { transaction });

      const [roleGroupRecords] = await queryInterface.sequelize.query(
        'SELECT id, code FROM role_groups',
        { transaction }
      );

      const roleGroupMap = new Map(roleGroupRecords.map(record => [record.code, record.id]));

      const systemRoleGroupId = roleGroupMap.get(ROLE_GROUPS.SYSTEM_DEFAULT.code);
      const tenantRoleGroupId = roleGroupMap.get(ROLE_GROUPS.TENANT_DEFAULT.code);

      // Normalise existing roles
      await queryInterface.sequelize.query(
        "UPDATE roles SET name = 'superAdmin' WHERE name = 'super_admin'",
        { transaction }
      );

      await queryInterface.sequelize.query(
        `UPDATE roles
         SET group_id = CASE
           WHEN is_system_role = TRUE OR tenant_id IS NULL THEN ?
           ELSE ?
         END,
         description = COALESCE(description, 'Managed system role'),
         is_active = TRUE
        `,
        {
          transaction,
          replacements: [systemRoleGroupId, tenantRoleGroupId]
        }
      );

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
        } else {
          await queryInterface.sequelize.query(
            `UPDATE roles SET description = ?, group_id = ?, is_system_role = TRUE, is_active = TRUE WHERE id = ?`,
            {
              transaction,
              replacements: [role.description, systemRoleGroupId, existing[0].id]
            }
          );
        }
      }

      const [roleRecords] = await queryInterface.sequelize.query(
        'SELECT id, name FROM roles',
        { transaction }
      );

      const roleMap = new Map(roleRecords.map(record => [record.name, record.id]));

      // Seed role permissions
      await queryInterface.bulkDelete('role_permissions', null, { transaction });

      for (const [roleKey, permissionCodes] of Object.entries(ROLE_PERMISSIONS)) {
        const roleId = roleMap.get(roleKey);
        if (!roleId) continue;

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
        }
      }

      // Ensure each user has a primary role entry
      await queryInterface.sequelize.query(
        `INSERT INTO user_roles (user_id, role_id, is_default, created_at, updated_at)
         SELECT id, role_id, TRUE, NOW(), NOW()
         FROM users
         WHERE role_id IS NOT NULL
         ON CONFLICT ON CONSTRAINT user_roles_pkey 
         DO UPDATE SET is_default = EXCLUDED.is_default, updated_at = NOW()`,
        { transaction }
      );

      await transaction.commit();
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  },

  down: async (queryInterface, Sequelize) => {
    const transaction = await queryInterface.sequelize.transaction();

    try {
      await queryInterface.addColumn('roles', 'permissions', {
        type: Sequelize.JSONB,
        allowNull: false,
        defaultValue: {}
      }, { transaction });

      await queryInterface.addColumn('users', 'permissions', {
        type: Sequelize.JSONB,
        allowNull: false,
        defaultValue: {}
      }, { transaction });

      await queryInterface.removeColumn('roles', 'description', { transaction });
      await queryInterface.removeColumn('roles', 'group_id', { transaction });
      await queryInterface.removeColumn('roles', 'is_active', { transaction });

      await queryInterface.dropTable('user_revoked_permissions', { transaction });
      await queryInterface.dropTable('user_direct_permissions', { transaction });
      await queryInterface.dropTable('user_roles', { transaction });
      await queryInterface.dropTable('role_permissions', { transaction });
      await queryInterface.dropTable('permissions', { transaction });
      await queryInterface.dropTable('role_groups', { transaction });
      await queryInterface.dropTable('permission_groups', { transaction });

      await transaction.commit();
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  }
};

