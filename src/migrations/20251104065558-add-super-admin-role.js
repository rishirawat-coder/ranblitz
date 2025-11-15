'use strict';

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up (queryInterface, Sequelize) {
    const now = new Date();
    
    const superAdminRole = {
      name: 'super_admin',
      permissions: JSON.stringify({
        users: ['create', 'read', 'update', 'delete', 'export', 'import'],
        roles: ['create', 'read', 'update', 'delete'],
        tenants: ['create', 'read', 'update', 'delete', 'suspend', 'activate'],
        subscriptions: ['create', 'read', 'update', 'delete', 'manage'],
        invitations: ['create', 'read', 'update', 'delete', 'resend'],
        audit_logs: ['read', 'export', 'delete'],
        settings: ['read', 'update', 'delete'],
        system: ['read', 'update', 'manage'],
        billing: ['read', 'update', 'manage'],
        reports: ['read', 'create', 'export'],
        notifications: ['read', 'create', 'update', 'delete'],
        webhooks: ['read', 'create', 'update', 'delete'],
        api_keys: ['read', 'create', 'update', 'delete'],
        backups: ['read', 'create', 'restore', 'delete']
      }),
      tenant_id: null,
      is_system_role: true,
      created_at: now,
      updated_at: now
    };

    await queryInterface.bulkInsert('roles', [superAdminRole]);
  },

  async down (queryInterface, Sequelize) {
    await queryInterface.bulkDelete('roles', {
      name: 'super_admin',
      is_system_role: true
    });
  }
};
