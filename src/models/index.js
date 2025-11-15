const sequelize = require('../config/database');
const { getCurrentUTC } = require('../utils/dateUtils');

const User = require('./User');
const Tenant = require('./Tenant');
const Role = require('./Role');
const Subscription = require('./Subscription');
const Plan = require('./Plan');
const PlanUsage = require('./PlanUsage');
const PaymentTransaction = require('./PaymentTransaction');
const Invitation = require('./Invitation');
const AuditLog = require('./AuditLog');
const PermissionGroup = require('./PermissionGroup');
const Permission = require('./Permission');
const RoleGroup = require('./RoleGroup');
const RolePermission = require('./RolePermission');
const UserRole = require('./UserRole');
const UserDirectPermission = require('./UserDirectPermission');
const UserRevokedPermission = require('./UserRevokedPermission');

// Define relationships
User.belongsTo(Tenant, { foreignKey: 'tenant_id' });
Tenant.hasMany(User, { foreignKey: 'tenant_id' });

// Hierarchical tenant relationships
Tenant.hasMany(Tenant, { as: 'SubTenants', foreignKey: 'parent_tenant_id' });
Tenant.belongsTo(Tenant, { as: 'ParentTenant', foreignKey: 'parent_tenant_id' });

Tenant.hasOne(Subscription, { foreignKey: 'tenant_id' });
Subscription.belongsTo(Tenant, { foreignKey: 'tenant_id' });

Plan.hasMany(Subscription, { foreignKey: 'plan_id' });
Subscription.belongsTo(Plan, { foreignKey: 'plan_id' });

Tenant.hasOne(PlanUsage, { foreignKey: 'tenant_id' });
PlanUsage.belongsTo(Tenant, { foreignKey: 'tenant_id' });

Tenant.hasMany(PaymentTransaction, { foreignKey: 'tenant_id' });
PaymentTransaction.belongsTo(Tenant, { foreignKey: 'tenant_id' });

Subscription.hasMany(PaymentTransaction, { foreignKey: 'subscription_id' });
PaymentTransaction.belongsTo(Subscription, { foreignKey: 'subscription_id' });

Tenant.hasMany(Invitation, { foreignKey: 'tenant_id' });
Invitation.belongsTo(Tenant, { foreignKey: 'tenant_id' });

Role.hasMany(Invitation, { foreignKey: 'role_id' });
Invitation.belongsTo(Role, { foreignKey: 'role_id' });

User.hasMany(Invitation, { foreignKey: 'invited_by', as: 'sentInvitations' });
Invitation.belongsTo(User, { foreignKey: 'invited_by', as: 'inviter' });

Permission.belongsTo(PermissionGroup, { foreignKey: 'group_id' });
PermissionGroup.hasMany(Permission, { foreignKey: 'group_id' });

Role.belongsTo(RoleGroup, { foreignKey: 'group_id' });
RoleGroup.hasMany(Role, { foreignKey: 'group_id' });

Role.belongsToMany(Permission, {
  through: RolePermission,
  foreignKey: 'role_id',
  otherKey: 'permission_id'
});

Permission.belongsToMany(Role, {
  through: RolePermission,
  foreignKey: 'permission_id',
  otherKey: 'role_id'
});

User.belongsToMany(Role, {
  through: UserRole,
  foreignKey: 'user_id',
  otherKey: 'role_id'
});

Role.belongsToMany(User, {
  through: UserRole,
  foreignKey: 'role_id',
  otherKey: 'user_id'
});

UserRole.belongsTo(User, { foreignKey: 'user_id' });
UserRole.belongsTo(Role, { foreignKey: 'role_id' });
User.hasMany(UserRole, { foreignKey: 'user_id' });
Role.hasMany(UserRole, { foreignKey: 'role_id' });

UserDirectPermission.belongsTo(User, { foreignKey: 'user_id' });
UserDirectPermission.belongsTo(Permission, { foreignKey: 'permission_id' });
User.hasMany(UserDirectPermission, { foreignKey: 'user_id' });

UserRevokedPermission.belongsTo(User, { foreignKey: 'user_id' });
UserRevokedPermission.belongsTo(Permission, { foreignKey: 'permission_id' });
User.hasMany(UserRevokedPermission, { foreignKey: 'user_id' });

// Note: Sequelize is configured with timezone: '+00:00' in database.js
// This ensures all dates are stored in UTC automatically
// The dateUtils.js utility functions are available for manual date operations

module.exports = {
  User,
  Tenant,
  Role,
  Subscription,
  Plan,
  PlanUsage,
  PaymentTransaction,
  Invitation,
  AuditLog,
  PermissionGroup,
  Permission,
  RoleGroup,
  RolePermission,
  UserRole,
  UserDirectPermission,
  UserRevokedPermission
};