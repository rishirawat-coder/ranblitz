const DEFAULT_ROLES = {
  SUPER_ADMIN: 'superAdmin',
  ADMIN: 'admin',
  MANAGER: 'manager',
  EDITOR: 'editor',
  APPROVER: 'approver'
};

const ROLE_GROUPS = {
  SYSTEM_DEFAULT: {
    code: 'system_default',
    name: 'System Default Roles',
    description: 'Preconfigured roles available across the platform.'
  },
  TENANT_DEFAULT: {
    code: 'tenant_default',
    name: 'Tenant Default Roles',
    description: 'Roles that belong to an individual tenant.'
  }
};

module.exports = {
  DEFAULT_ROLES,
  ROLE_GROUPS
};

