'use strict';

module.exports = {
  up: async (queryInterface, Sequelize) => {
    // Add composite index for the common query pattern: tenant_id + is_system_role
    // This significantly improves performance for getAllRoles query
    // Note: For production, you may want to create this index concurrently using raw SQL
    // CREATE INDEX CONCURRENTLY idx_roles_tenant_system ON roles(tenant_id, is_system_role);
    await queryInterface.addIndex('roles', ['tenant_id', 'is_system_role'], {
      name: 'idx_roles_tenant_system'
    });

    // Add composite index for tenant_id + name (for filtering and sorting)
    await queryInterface.addIndex('roles', ['tenant_id', 'name'], {
      name: 'idx_roles_tenant_name'
    });
  },

  down: async (queryInterface, Sequelize) => {
    await queryInterface.removeIndex('roles', 'idx_roles_tenant_system');
    await queryInterface.removeIndex('roles', 'idx_roles_tenant_name');
  }
};

