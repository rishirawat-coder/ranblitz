const PERMISSION_GROUPS = {
  USERS: {
    code: 'users',
    name: 'User Management',
    description: 'Manage user accounts within a tenant.'
  },
  ROLES: {
    code: 'roles',
    name: 'Role Management',
    description: 'Create and maintain RBAC roles.'
  },
  PERMISSIONS: {
    code: 'permissions',
    name: 'Permission Catalogue',
    description: 'View the list of permissions available in the system.'
  },
  TENANTS: {
    code: 'tenants',
    name: 'Tenant Operations',
    description: 'Manage tenant lifecycle actions.'
  },
  SUBSCRIPTIONS: {
    code: 'subscriptions',
    name: 'Subscription Management',
    description: 'Manage tenant subscription plans and limits.'
  },
  BILLING: {
    code: 'billing',
    name: 'Billing & Payments',
    description: 'Handle billing configuration and payment actions.'
  },
  INVITATIONS: {
    code: 'invitations',
    name: 'Invitations',
    description: 'Invite and manage pending user onboarding.'
  },
  AUDIT_LOGS: {
    code: 'audit_logs',
    name: 'Audit Logs',
    description: 'Access platform activity logs.'
  },
  SETTINGS: {
    code: 'settings',
    name: 'Workspace Settings',
    description: 'Configure workspace level preferences.'
  },
  RBAC: {
    code: 'rbac',
    name: 'RBAC Configuration',
    description: 'Manage role-based access control policies.'
  },
  FILES: {
    code: 'files',
    name: 'File Management',
    description: 'Upload and manage workspace files.'
  },
  POSTS: {
    code: 'posts',
    name: 'Posts',
    description: 'Plan, edit, and manage content posts and their workflow.'
  },
  REPORTS: {
    code: 'reports',
    name: 'Reports',
    description: 'View and export analytical reports.'
  },
  ME: {
    code: 'me',
    name: 'Self Service',
    description: 'Personal profile and account actions.'
  },
  SOCIAL: {
    code: 'social',
    name: 'Social Integrations',
    description: 'Manage connected social profiles, channels and analytics.'
  },
  SYSTEM: {
    code: 'system',
    name: 'System Operations',
    description: 'Platform wide administrative controls.'
  }
};

module.exports = {
  PERMISSION_GROUPS
};

