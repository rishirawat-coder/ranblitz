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
const MediaAsset = require('../modules/media/models/MediaAsset');
const Post = require('../modules/posts/models/Post');
const PostAttachment = require('../modules/posts/models/PostAttachment');
const PostAssignment = require('../modules/posts/models/PostAssignment');
const Comment = require('../modules/posts/models/Comment');
const PostChangeLog = require('../modules/posts/models/PostChangeLog');
const ScheduledPost = require('../modules/posts/models/ScheduledPost');
const RecurringPaymentTransaction = require('../modules/recurring-payments/models/RecurringPaymentTransaction');
const LateProfile = require('../modules/social-integrations/models/LateProfile');
const LateAccount = require('../modules/social-integrations/models/LateAccount');
const LatePost = require('../modules/social-integrations/models/LatePost');
const LateAnalytics = require('../modules/social-integrations/models/LateAnalytics');
const Notification = require('../modules/notifications/models/Notification');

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

// Posts module relationships
Post.belongsTo(Tenant, { foreignKey: 'tenant_id' });
Tenant.hasMany(Post, { foreignKey: 'tenant_id', as: 'posts' });

Post.belongsTo(User, { foreignKey: 'created_by', as: 'creator' });
User.hasMany(Post, { foreignKey: 'created_by', as: 'createdPosts' });

Post.hasMany(PostAttachment, { foreignKey: 'post_id', as: 'attachments' });
PostAttachment.belongsTo(Post, { foreignKey: 'post_id' });

Post.hasMany(PostAssignment, { foreignKey: 'post_id', as: 'assignments' });
PostAssignment.belongsTo(Post, { foreignKey: 'post_id' });
PostAssignment.belongsTo(User, { foreignKey: 'user_id', as: 'assignee' });
User.hasMany(PostAssignment, { foreignKey: 'user_id', as: 'postAssignments' });

Post.hasMany(Comment, { foreignKey: 'post_id', as: 'comments' });
Comment.belongsTo(Post, { foreignKey: 'post_id' });
Comment.belongsTo(User, { foreignKey: 'user_id', as: 'author' });
Comment.hasMany(Comment, { foreignKey: 'parent_comment_id', as: 'replies' });

Post.hasMany(PostChangeLog, { foreignKey: 'post_id', as: 'changeLogs' });
PostChangeLog.belongsTo(Post, { foreignKey: 'post_id' });
PostChangeLog.belongsTo(User, { foreignKey: 'changed_by', as: 'changer' });

Post.hasOne(ScheduledPost, { foreignKey: 'post_id', as: 'schedule' });
ScheduledPost.belongsTo(Post, { foreignKey: 'post_id' });

// Media assets module
MediaAsset.belongsTo(Tenant, { foreignKey: 'tenant_id' });
Tenant.hasMany(MediaAsset, { foreignKey: 'tenant_id', as: 'mediaAssets' });

MediaAsset.belongsTo(User, { foreignKey: 'uploaded_by', as: 'uploader' });
User.hasMany(MediaAsset, { foreignKey: 'uploaded_by', as: 'uploadedMediaAssets' });

// Social integrations module
LateProfile.belongsTo(Tenant, { foreignKey: 'tenant_id' });
Tenant.hasMany(LateProfile, { foreignKey: 'tenant_id', as: 'lateProfiles' });

LateAccount.belongsTo(Tenant, { foreignKey: 'tenant_id' });
Tenant.hasMany(LateAccount, { foreignKey: 'tenant_id', as: 'lateAccounts' });

LatePost.belongsTo(Tenant, { foreignKey: 'tenant_id' });
Tenant.hasMany(LatePost, { foreignKey: 'tenant_id', as: 'latePosts' });

LatePost.belongsTo(User, { foreignKey: 'created_by', as: 'creator' });
User.hasMany(LatePost, { foreignKey: 'created_by', as: 'createdLatePosts' });

LateAnalytics.belongsTo(Tenant, { foreignKey: 'tenant_id' });
Tenant.hasMany(LateAnalytics, { foreignKey: 'tenant_id', as: 'lateAnalytics' });

LateProfile.hasMany(LateAccount, {
  foreignKey: 'late_profile_id',
  sourceKey: 'late_profile_id',
  as: 'accounts'
});

LateAccount.belongsTo(LateProfile, {
  foreignKey: 'late_profile_id',
  targetKey: 'late_profile_id',
  as: 'profile'
});

LateProfile.hasMany(LatePost, {
  foreignKey: 'late_profile_id',
  sourceKey: 'late_profile_id',
  as: 'posts'
});

LatePost.belongsTo(LateProfile, {
  foreignKey: 'late_profile_id',
  targetKey: 'late_profile_id',
  as: 'profile'
});

// Link LatePost to Post model
LatePost.belongsTo(Post, {
  foreignKey: 'post_id',
  targetKey: 'post_id',
  as: 'post'
});
Post.hasMany(LatePost, {
  foreignKey: 'post_id',
  sourceKey: 'post_id',
  as: 'latePosts'
});

// Notifications relationships
Notification.belongsTo(Tenant, { foreignKey: 'tenant_id' });
Tenant.hasMany(Notification, { foreignKey: 'tenant_id', as: 'notifications' });
Notification.belongsTo(User, { foreignKey: 'user_id', as: 'recipient' });
User.hasMany(Notification, { foreignKey: 'user_id', as: 'notifications' });
Notification.belongsTo(Post, { foreignKey: 'post_id', as: 'post' });
Post.hasMany(Notification, { foreignKey: 'post_id', sourceKey: 'post_id', as: 'notifications' });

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
  UserRevokedPermission,
  MediaAsset,
  Post,
  PostAttachment,
  PostAssignment,
  Comment,
  PostChangeLog,
  ScheduledPost,
  RecurringPaymentTransaction,
  LateProfile,
  LateAccount,
  LatePost,
  LateAnalytics
  , Notification
};