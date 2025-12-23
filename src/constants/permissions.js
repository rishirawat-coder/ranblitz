const { PERMISSION_GROUPS } = require('./permissionGroups');

const PERMISSIONS = {
  users: {
    create: {
      code: 'users:create',
      groupCode: PERMISSION_GROUPS.USERS.code,
      name: 'Create Users',
      description: 'Allows creating new users within the tenant.'
    },
    read: {
      code: 'users:read',
      groupCode: PERMISSION_GROUPS.USERS.code,
      name: 'Read Users',
      description: 'Allows viewing user details.'
    },
    update: {
      code: 'users:update',
      groupCode: PERMISSION_GROUPS.USERS.code,
      name: 'Update Users',
      description: 'Allows updating existing user accounts.'
    },
    delete: {
      code: 'users:delete',
      groupCode: PERMISSION_GROUPS.USERS.code,
      name: 'Delete Users',
      description: 'Allows deleting user accounts.'
    },
    list: {
      code: 'users:list',
      groupCode: PERMISSION_GROUPS.USERS.code,
      name: 'List Users',
      description: 'Allows listing all users within the tenant.'
    },
    invite: {
      code: 'users:invite',
      groupCode: PERMISSION_GROUPS.USERS.code,
      name: 'Invite Users',
      description: 'Allows inviting new users to the tenant.'
    }
  },
  roles: {
    create: {
      code: 'roles:create',
      groupCode: PERMISSION_GROUPS.ROLES.code,
      name: 'Create Roles',
      description: 'Allows creating new roles.'
    },
    read: {
      code: 'roles:read',
      groupCode: PERMISSION_GROUPS.ROLES.code,
      name: 'Read Roles',
      description: 'Allows viewing role definitions.'
    },
    update: {
      code: 'roles:update',
      groupCode: PERMISSION_GROUPS.ROLES.code,
      name: 'Update Roles',
      description: 'Allows updating roles and their permissions.'
    },
    delete: {
      code: 'roles:delete',
      groupCode: PERMISSION_GROUPS.ROLES.code,
      name: 'Delete Roles',
      description: 'Allows deleting roles.'
    },
    list: {
      code: 'roles:list',
      groupCode: PERMISSION_GROUPS.ROLES.code,
      name: 'List Roles',
      description: 'Allows listing roles.'
    },
    assign: {
      code: 'roles:assign',
      groupCode: PERMISSION_GROUPS.ROLES.code,
      name: 'Assign Roles',
      description: 'Allows assigning roles to users.'
    }
  },
  permissions: {
    list: {
      code: 'permissions:list',
      groupCode: PERMISSION_GROUPS.PERMISSIONS.code,
      name: 'List Permissions',
      description: 'Allows listing all permissions in the system.'
    },
    read: {
      code: 'permissions:read',
      groupCode: PERMISSION_GROUPS.PERMISSIONS.code,
      name: 'Read Permissions',
      description: 'Allows viewing permission details.'
    },
    sync: {
      code: 'permissions:sync',
      groupCode: PERMISSION_GROUPS.PERMISSIONS.code,
      name: 'Sync Permissions',
      description: 'Allows synchronising permission catalogue.'
    }
  },
  tenants: {
    read: {
      code: 'tenants:read',
      groupCode: PERMISSION_GROUPS.TENANTS.code,
      name: 'Read Tenants',
      description: 'Allows viewing tenant details.'
    },
    update: {
      code: 'tenants:update',
      groupCode: PERMISSION_GROUPS.TENANTS.code,
      name: 'Update Tenants',
      description: 'Allows updating tenant settings.'
    },
    createSubtenant: {
      code: 'tenants:create_subtenant',
      groupCode: PERMISSION_GROUPS.TENANTS.code,
      name: 'Create Sub-Tenant',
      description: 'Allows creating sub-tenants (child tenants) under the parent tenant.'
    },
    suspend: {
      code: 'tenants:suspend',
      groupCode: PERMISSION_GROUPS.TENANTS.code,
      name: 'Suspend Tenants',
      description: 'Allows suspending tenant accounts.'
    },
    activate: {
      code: 'tenants:activate',
      groupCode: PERMISSION_GROUPS.TENANTS.code,
      name: 'Activate Tenants',
      description: 'Allows activating tenant accounts.'
    }
  },
  subscriptions: {
    create: {
      code: 'subscriptions:create',
      groupCode: PERMISSION_GROUPS.SUBSCRIPTIONS.code,
      name: 'Create Subscriptions',
      description: 'Allows creating new subscriptions and plans.'
    },
    read: {
      code: 'subscriptions:read',
      groupCode: PERMISSION_GROUPS.SUBSCRIPTIONS.code,
      name: 'Read Subscriptions',
      description: 'Allows viewing subscriptions.'
    },
    update: {
      code: 'subscriptions:update',
      groupCode: PERMISSION_GROUPS.SUBSCRIPTIONS.code,
      name: 'Update Subscriptions',
      description: 'Allows updating subscription details.'
    },
    manage: {
      code: 'subscriptions:manage',
      groupCode: PERMISSION_GROUPS.SUBSCRIPTIONS.code,
      name: 'Manage Subscriptions',
      description: 'Allows managing subscription plans and limits.'
    }
  },
  billing: {
    read: {
      code: 'billing:read',
      groupCode: PERMISSION_GROUPS.BILLING.code,
      name: 'Read Billing',
      description: 'Allows viewing billing configuration and invoices.'
    },
    manage: {
      code: 'billing:manage',
      groupCode: PERMISSION_GROUPS.BILLING.code,
      name: 'Manage Billing',
      description: 'Allows managing billing methods and payments.'
    }
  },
  invitations: {
    create: {
      code: 'invitations:create',
      groupCode: PERMISSION_GROUPS.INVITATIONS.code,
      name: 'Create Invitations',
      description: 'Allows creating invitations for new users.'
    },
    read: {
      code: 'invitations:read',
      groupCode: PERMISSION_GROUPS.INVITATIONS.code,
      name: 'Read Invitations',
      description: 'Allows viewing invitations.'
    },
    update: {
      code: 'invitations:update',
      groupCode: PERMISSION_GROUPS.INVITATIONS.code,
      name: 'Update Invitations',
      description: 'Allows updating invitations.'
    },
    delete: {
      code: 'invitations:delete',
      groupCode: PERMISSION_GROUPS.INVITATIONS.code,
      name: 'Delete Invitations',
      description: 'Allows deleting invitations.'
    },
    resend: {
      code: 'invitations:resend',
      groupCode: PERMISSION_GROUPS.INVITATIONS.code,
      name: 'Resend Invitations',
      description: 'Allows resending invitations.'
    }
  },
  auditLogs: {
    read: {
      code: 'audit_logs:read',
      groupCode: PERMISSION_GROUPS.AUDIT_LOGS.code,
      name: 'Read Audit Logs',
      description: 'Allows viewing audit log entries.'
    },
    export: {
      code: 'audit_logs:export',
      groupCode: PERMISSION_GROUPS.AUDIT_LOGS.code,
      name: 'Export Audit Logs',
      description: 'Allows exporting audit log entries.'
    }
  },
  settings: {
    read: {
      code: 'settings:read',
      groupCode: PERMISSION_GROUPS.SETTINGS.code,
      name: 'Read Settings',
      description: 'Allows viewing workspace settings.'
    },
    update: {
      code: 'settings:update',
      groupCode: PERMISSION_GROUPS.SETTINGS.code,
      name: 'Update Settings',
      description: 'Allows updating workspace settings.'
    }
  },
  rbac: {
    read: {
      code: 'rbac:read',
      groupCode: PERMISSION_GROUPS.RBAC.code,
      name: 'Read RBAC',
      description: 'Allows viewing RBAC configuration.'
    },
    update: {
      code: 'rbac:update',
      groupCode: PERMISSION_GROUPS.RBAC.code,
      name: 'Update RBAC',
      description: 'Allows updating RBAC configuration.'
    }
  },
  files: {
    upload: {
      code: 'files:upload',
      groupCode: PERMISSION_GROUPS.FILES.code,
      name: 'Upload Files',
      description: 'Allows uploading files.'
    },
    delete: {
      code: 'files:delete',
      groupCode: PERMISSION_GROUPS.FILES.code,
      name: 'Delete Files',
      description: 'Allows deleting uploaded files.'
    }
  },
  posts: {
    create: {
      code: 'posts:create',
      groupCode: PERMISSION_GROUPS.POSTS.code,
      name: 'Create Posts',
      description: 'Allows creating new content posts.'
    },
    read: {
      code: 'posts:read',
      groupCode: PERMISSION_GROUPS.POSTS.code,
      name: 'Read Posts',
      description: 'Allows viewing posts and their details.'
    },
    update: {
      code: 'posts:update',
      groupCode: PERMISSION_GROUPS.POSTS.code,
      name: 'Update Posts',
      description: 'Allows editing existing posts.'
    },
    delete: {
      code: 'posts:delete',
      groupCode: PERMISSION_GROUPS.POSTS.code,
      name: 'Delete Posts',
      description: 'Allows deleting posts.'
    },
    statusUpdate: {
      code: 'posts:status_update',
      groupCode: PERMISSION_GROUPS.POSTS.code,
      name: 'Update Post Status / Workflow',
      description: 'Allows changing post workflow status (approve, schedule, publish now, etc.).'
    }
  },

  // Comment permissions (scoped under Posts group)
  comments: {
    create: {
      code: 'comments:create',
      groupCode: PERMISSION_GROUPS.POSTS.code,
      name: 'Create Comments',
      description: 'Allows adding comments on posts.'
    },
    read: {
      code: 'comments:read',
      groupCode: PERMISSION_GROUPS.POSTS.code,
      name: 'Read Comments',
      description: 'Allows viewing comments on posts.'
    },
    update: {
      code: 'comments:update',
      groupCode: PERMISSION_GROUPS.POSTS.code,
      name: 'Update Comments',
      description: 'Allows editing existing comments on posts.'
    },
    delete: {
      code: 'comments:delete',
      groupCode: PERMISSION_GROUPS.POSTS.code,
      name: 'Delete Comments',
      description: 'Allows deleting comments on posts.'
    }
  },
  reports: {
    read: {
      code: 'reports:read',
      groupCode: PERMISSION_GROUPS.REPORTS.code,
      name: 'Read Reports',
      description: 'Allows viewing reports.'
    },
    export: {
      code: 'reports:export',
      groupCode: PERMISSION_GROUPS.REPORTS.code,
      name: 'Export Reports',
      description: 'Allows exporting reports.'
    }
  },
  social: {
    profiles: {
      code: 'social:profiles',
      groupCode: PERMISSION_GROUPS.SOCIAL.code,
      name: 'Manage Social Profiles',
      description: 'Allows creating and managing Late profiles.'
    },
    channels: {
      code: 'social:channels',
      groupCode: PERMISSION_GROUPS.SOCIAL.code,
      name: 'Connect Social Channels',
      description: 'Allows connecting and sharing Late channels.'
    },
    posts: {
      code: 'social:posts',
      groupCode: PERMISSION_GROUPS.SOCIAL.code,
      name: 'Publish Social Posts',
      description: 'Allows scheduling and monitoring posts through Late.'
    },
    analytics: {
      code: 'social:analytics',
      groupCode: PERMISSION_GROUPS.SOCIAL.code,
      name: 'Read Social Analytics',
      description: 'Allows fetching performance analytics from Late.'
    }
  },
  me: {
    read: {
      code: 'me:read',
      groupCode: PERMISSION_GROUPS.ME.code,
      name: 'View Profile',
      description: 'Allows viewing own profile.'
    },
    update: {
      code: 'me:update',
      groupCode: PERMISSION_GROUPS.ME.code,
      name: 'Update Profile',
      description: 'Allows updating own profile.'
    }
  },
  system: {
    monitor: {
      code: 'system:monitor',
      groupCode: PERMISSION_GROUPS.SYSTEM.code,
      name: 'Monitor System',
      description: 'Allows viewing system status and metrics.'
    },
    manage: {
      code: 'system:manage',
      groupCode: PERMISSION_GROUPS.SYSTEM.code,
      name: 'Manage System',
      description: 'Allows executing critical system wide operations.'
    }
  }
};

const ALL_PERMISSIONS = Object.values(PERMISSIONS).reduce((acc, resourcePermissions) => {
  const items = Object.values(resourcePermissions);
  items.forEach(item => acc.push(item));
  return acc;
}, []);

const ROLE_PERMISSIONS = {
  superAdmin: ALL_PERMISSIONS.map(permission => permission.code),
  admin: ALL_PERMISSIONS
    .filter(permission => 
      permission.code !== PERMISSIONS.system.manage.code && 
      permission.code !== PERMISSIONS.system.monitor.code
    )
    .map(permission => permission.code),
  manager: [
    // User management
    PERMISSIONS.users.read.code,
    PERMISSIONS.users.list.code,
    PERMISSIONS.users.update.code,
    PERMISSIONS.users.invite.code,
    // Role management
    PERMISSIONS.roles.read.code,
    PERMISSIONS.roles.list.code,
    PERMISSIONS.roles.assign.code,
    // Permissions
    PERMISSIONS.permissions.list.code,
    PERMISSIONS.permissions.read.code,
    // Tenant management
    PERMISSIONS.tenants.read.code,
    PERMISSIONS.tenants.update.code,
    // Subscriptions
    PERMISSIONS.subscriptions.read.code,
    PERMISSIONS.subscriptions.update.code,
    // Billing
    PERMISSIONS.billing.read.code,
    // Invitations
    PERMISSIONS.invitations.create.code,
    PERMISSIONS.invitations.read.code,
    PERMISSIONS.invitations.update.code,
    PERMISSIONS.invitations.resend.code,
    // Reports
    PERMISSIONS.reports.read.code,
    PERMISSIONS.reports.export.code,
    // Posts (content lifecycle)
    PERMISSIONS.posts.create.code,
    PERMISSIONS.posts.read.code,
    PERMISSIONS.posts.update.code,
    PERMISSIONS.posts.delete.code,
    PERMISSIONS.posts.statusUpdate.code,
    // Comment permissions
    PERMISSIONS.comments.create.code,
    PERMISSIONS.comments.read.code,
    PERMISSIONS.comments.update.code,
    PERMISSIONS.comments.delete.code,
    // Files (assets for posts)
    PERMISSIONS.files.upload.code,
    PERMISSIONS.files.delete.code,
    // Social integrations
    PERMISSIONS.social.profiles.code,
    PERMISSIONS.social.channels.code,
    PERMISSIONS.social.posts.code,
    PERMISSIONS.social.analytics.code,
    // Settings
    PERMISSIONS.settings.read.code,
    PERMISSIONS.settings.update.code,
    // RBAC
    PERMISSIONS.rbac.read.code,
    // Audit logs
    PERMISSIONS.auditLogs.read.code,
    // Self service
    PERMISSIONS.me.read.code,
    PERMISSIONS.me.update.code
  ],
  editor: [
    PERMISSIONS.users.read.code,
    PERMISSIONS.users.list.code,
    PERMISSIONS.users.update.code,
    PERMISSIONS.users.invite.code,
    PERMISSIONS.roles.read.code,
    PERMISSIONS.roles.list.code,
    PERMISSIONS.permissions.list.code,
    PERMISSIONS.invitations.read.code,
    PERMISSIONS.reports.read.code,
    PERMISSIONS.subscriptions.read.code,
    // Posts (creators can create/edit/delete but not change workflow status)
    PERMISSIONS.posts.create.code,
    PERMISSIONS.posts.read.code,
    PERMISSIONS.posts.update.code,
    PERMISSIONS.posts.delete.code,
    // Comment permissions
    PERMISSIONS.comments.create.code,
    PERMISSIONS.comments.read.code,
    PERMISSIONS.comments.update.code,
    PERMISSIONS.comments.delete.code,
    // Files (assets for posts)
    PERMISSIONS.files.upload.code,
    PERMISSIONS.files.delete.code,
    // Social integrations (creators can manage profiles/channels but not schedule/publish posts)
    PERMISSIONS.social.profiles.code,
    PERMISSIONS.social.channels.code,
    PERMISSIONS.social.analytics.code,
    PERMISSIONS.settings.read.code,
    PERMISSIONS.me.read.code,
    PERMISSIONS.me.update.code
  ],
  approver: [
    PERMISSIONS.users.read.code,
    PERMISSIONS.users.list.code,
    PERMISSIONS.roles.read.code,
    PERMISSIONS.roles.list.code,
    PERMISSIONS.permissions.list.code,
    PERMISSIONS.invitations.read.code,
    PERMISSIONS.invitations.update.code,
    PERMISSIONS.reports.read.code,
    PERMISSIONS.reports.export.code,
    PERMISSIONS.auditLogs.read.code,
    PERMISSIONS.subscriptions.read.code,
    // Posts (approvers can read and change workflow status, but not create/delete)
    PERMISSIONS.posts.read.code,
    PERMISSIONS.posts.statusUpdate.code,
    // Comment permissions
    PERMISSIONS.comments.create.code,
    PERMISSIONS.comments.read.code,
    PERMISSIONS.comments.update.code,
    PERMISSIONS.comments.delete.code,
    // Social integrations (approve/schedule/publish and review performance)
    PERMISSIONS.social.posts.code,
    PERMISSIONS.social.analytics.code,
    PERMISSIONS.settings.read.code,
    PERMISSIONS.me.read.code,
    PERMISSIONS.me.update.code
  ]
};

module.exports = {
  PERMISSIONS,
  ALL_PERMISSIONS,
  ROLE_PERMISSIONS
};

