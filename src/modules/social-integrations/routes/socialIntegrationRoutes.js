const express = require('express');
const router = express.Router();
const authMiddleware = require('../../../middlewares/authMiddleware');
const tenantScopeMiddleware = require('../../../middlewares/tenantScopeMiddleware');
const { requirePermission } = require('../../../middlewares/rbacMiddleware');
const { checkSubscriptionLimit } = require('../../../middlewares/checkSubscriptionLimitMiddleware');
const { PERMISSIONS } = require('../../../constants/permissions');
const {
  createLateProfile,
  getLateProfiles,
  getLateProfileById,
  deleteLateProfile,
  getProfileAccounts,
  initiateChannelConnectionHandler,
  handleChannelConnectionCallback,
  completeChannelConnectionHandler,
  connectBluesky,
  selectLinkedInOrg,
  getLateAccounts,
  getLateAccountById,
  updateAccountMetadata,
  disconnectAccountHandler,
  cloneChannelConnection,
  publishLatePost,
  getLatePosts,
  getLatePostStatus,
  rescheduleLatePost,
  getLateAnalytics
} = require('../controllers/socialIntegrationController');
const {
  validateCreateProfile,
  validateInitiateConnection,
  validateCompleteConnection,
  validateBlueskyCredentials,
  validateLinkedInOrgSelection,
  validateUpdateAccount,
  validateCloneConnection,
  validatePublishPost,
  validatePostStatusParams,
  validateReschedulePost,
  validateAnalyticsQuery
} = require('../validations/socialIntegrationValidation');
const { handleValidationErrors } = require('../../../validations/validationMiddleware');
const { handleLateWebhook } = require('../webhooks/lateWebhook');

const protectedMiddlewares = [
  authMiddleware,
  tenantScopeMiddleware
];

// Webhook endpoint (no auth required - verified by signature if implemented)
// Late API will POST to this endpoint when post status changes
router.post('/webhooks/late', handleLateWebhook);

// Profile routes
router.post(
  '/profiles',
  ...protectedMiddlewares,
  requirePermission(PERMISSIONS.social.profiles.code),
  checkSubscriptionLimit('social_accounts'),
  validateCreateProfile,
  handleValidationErrors,
  createLateProfile
);

router.get(
  '/profiles',
  ...protectedMiddlewares,
  requirePermission(PERMISSIONS.social.profiles.code),
  getLateProfiles
);

router.get(
  '/profiles/:id',
  ...protectedMiddlewares,
  requirePermission(PERMISSIONS.social.profiles.code),
  getLateProfileById
);

router.delete(
  '/profiles/:id',
  ...protectedMiddlewares,
  requirePermission(PERMISSIONS.social.profiles.code),
  deleteLateProfile
);

router.get(
  '/profiles/:profileId/accounts',
  ...protectedMiddlewares,
  requirePermission(PERMISSIONS.social.channels.code),
  getProfileAccounts
);

// Initiate OAuth connection (GET) - Returns redirect URL or authUrl
// When redirect_url is provided, Late redirects user there after OAuth
router.get(
  '/connect/:platform',
  ...protectedMiddlewares,
  requirePermission(PERMISSIONS.social.channels.code),
  checkSubscriptionLimit('social_accounts'),
  validateInitiateConnection,
  handleValidationErrors,
  initiateChannelConnectionHandler
);

// Handle OAuth callback (GET) - Late redirects here after successful OAuth
// Query params: connected=platform&profileId=xxx&username=xxx&accountId=xxx
// Note: Late redirects do not include our auth headers, so this route is intentionally unauthenticated.
router.get('/connect/:platform/callback', handleChannelConnectionCallback);

// Complete OAuth token exchange (POST) - Only for server-side OAuth flows
// Use this only if handling OAuth code/state manually (not using redirect_url)
router.post(
  '/connect/:platform',
  ...protectedMiddlewares,
  requirePermission(PERMISSIONS.social.channels.code),
  checkSubscriptionLimit('social_accounts'),
  validateCompleteConnection,
  handleValidationErrors,
  completeChannelConnectionHandler
);

// Connect Bluesky with credentials
router.post(
  '/connect/bluesky/credentials',
  ...protectedMiddlewares,
  requirePermission(PERMISSIONS.social.channels.code),
  checkSubscriptionLimit('social_accounts'),
  validateBlueskyCredentials,
  handleValidationErrors,
  connectBluesky
);

// Select LinkedIn organization
router.post(
  '/connect/linkedin/select-organization',
  ...protectedMiddlewares,
  requirePermission(PERMISSIONS.social.channels.code),
  checkSubscriptionLimit('social_accounts'),
  validateLinkedInOrgSelection,
  handleValidationErrors,
  selectLinkedInOrg
);

// Account routes
router.get(
  '/accounts',
  ...protectedMiddlewares,
  requirePermission(PERMISSIONS.social.channels.code),
  getLateAccounts
);

router.get(
  '/accounts/:accountId',
  ...protectedMiddlewares,
  requirePermission(PERMISSIONS.social.channels.code),
  getLateAccountById
);

// Update account metadata
router.put(
  '/accounts/:accountId',
  ...protectedMiddlewares,
  requirePermission(PERMISSIONS.social.channels.code),
  validateUpdateAccount,
  handleValidationErrors,
  updateAccountMetadata
);

// Disconnect account
router.delete(
  '/accounts/:accountId',
  ...protectedMiddlewares,
  requirePermission(PERMISSIONS.social.channels.code),
  disconnectAccountHandler
);

// Clone connection from one profile to another
router.post(
  '/profiles/:profileId/clone-connection',
  ...protectedMiddlewares,
  requirePermission(PERMISSIONS.social.channels.code),
  checkSubscriptionLimit('social_accounts'),
  validateCloneConnection,
  handleValidationErrors,
  cloneChannelConnection
);

// Post routes
router.post(
  '/posts',
  ...protectedMiddlewares,
  requirePermission(PERMISSIONS.social.posts.code),
  checkSubscriptionLimit('posts'),
  validatePublishPost,
  handleValidationErrors,
  publishLatePost
);

router.get(
  '/posts',
  ...protectedMiddlewares,
  requirePermission(PERMISSIONS.social.posts.code),
  getLatePosts
);

router.get(
  '/posts/:postId',
  ...protectedMiddlewares,
  requirePermission(PERMISSIONS.social.posts.code),
  validatePostStatusParams,
  handleValidationErrors,
  getLatePostStatus
);

router.put(
  '/posts/:postId/reschedule',
  ...protectedMiddlewares,
  requirePermission(PERMISSIONS.social.posts.code),
  validateReschedulePost,
  handleValidationErrors,
  rescheduleLatePost
);

router.get(
  '/analytics',
  ...protectedMiddlewares,
  requirePermission(PERMISSIONS.social.analytics.code),
  validateAnalyticsQuery,
  handleValidationErrors,
  getLateAnalytics
);

module.exports = router;


