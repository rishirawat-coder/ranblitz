'use strict';

module.exports = {
  up: async (queryInterface, Sequelize) => {
    const now = new Date();
    
    const defaultRoles = [
      {
        name: 'admin',
        permissions: JSON.stringify({
          users: ['create', 'read', 'update', 'delete'],
          roles: ['create', 'read', 'update', 'delete'],
          tenants: ['create', 'read', 'update', 'delete'],
          subscriptions: ['create', 'read', 'update', 'delete'],
          invitations: ['create', 'read', 'update', 'delete'],
          audit_logs: ['read'],
          settings: ['read', 'update']
        }),
        tenant_id: null,
        is_system_role: true,
        created_at: now,
        updated_at: now
      },
      {
        name: 'editor',
        permissions: JSON.stringify({
          users: ['read', 'update'],
          roles: ['read'],
          tenants: ['read', 'update'],
          subscriptions: ['read'],
          invitations: ['create', 'read'],
          audit_logs: ['read'],
          settings: ['read']
        }),
        tenant_id: null,
        is_system_role: true,
        created_at: now,
        updated_at: now
      },
      {
        name: 'viewer',
        permissions: JSON.stringify({
          users: ['read'],
          roles: ['read'],
          tenants: ['read'],
          subscriptions: ['read'],
          invitations: ['read'],
          audit_logs: ['read'],
          settings: ['read']
        }),
        tenant_id: null,
        is_system_role: true,
        created_at: now,
        updated_at: now
      },
      {
        name: 'approver',
        permissions: JSON.stringify({
          users: ['read', 'update'],
          roles: ['read'],
          tenants: ['read'],
          subscriptions: ['read', 'update'],
          invitations: ['read', 'update', 'delete'],
          audit_logs: ['read'],
          settings: ['read']
        }),
        tenant_id: null,
        is_system_role: true,
        created_at: now,
        updated_at: now
      }
    ];

    await queryInterface.bulkInsert('roles', defaultRoles);
  },

  down: async (queryInterface, Sequelize) => {
    await queryInterface.bulkDelete('roles', {
      name: {
        [Sequelize.Op.in]: ['admin', 'editor', 'viewer', 'approver']
      },
      is_system_role: true
    });
  }
};

