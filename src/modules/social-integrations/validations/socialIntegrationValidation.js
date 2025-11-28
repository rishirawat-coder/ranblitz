const { body, param, query } = require('express-validator');

const validateCreateProfile = [
  body('name')
    .trim()
    .notEmpty()
    .withMessage('Profile name is required')
    .isLength({ min: 2, max: 120 })
    .withMessage('Profile name must be between 2 and 120 characters'),
  body('timezone')
    .optional()
    .isString()
    .withMessage('Timezone must be a string')
];

// Validate GET /connect/:platform (initiate OAuth)
const validateInitiateConnection = [
  query('profileId')
    .notEmpty()
    .withMessage('profileId is required')
    .isString()
    .withMessage('profileId must be a string'),
  query('redirect_url')
    .optional()
    .isURL()
    .withMessage('redirect_url must be a valid URL'),
  query('headless')
    .optional()
    .isBoolean()
    .withMessage('headless must be a boolean')
    .toBoolean(),
  param('platform')
    .notEmpty()
    .withMessage('platform is required')
    .isString()
    .withMessage('platform must be a string')
];

// Validate POST /connect/:platform (complete OAuth)
const validateCompleteConnection = [
  body('code')
    .notEmpty()
    .withMessage('code is required')
    .isString()
    .withMessage('code must be a string'),
  body('state')
    .optional()
    .isString()
    .withMessage('state must be a string'),
  body('profileId')
    .notEmpty()
    .withMessage('profileId is required')
    .isString()
    .withMessage('profileId must be a string'),
  param('platform')
    .notEmpty()
    .withMessage('platform is required')
    .isString()
    .withMessage('platform must be a string')
];

// Validate POST /connect/bluesky/credentials
const validateBlueskyCredentials = [
  body('identifier')
    .notEmpty()
    .withMessage('identifier is required')
    .isString()
    .withMessage('identifier must be a string'),
  body('appPassword')
    .notEmpty()
    .withMessage('appPassword is required')
    .isString()
    .withMessage('appPassword must be a string'),
  body('state')
    .optional()
    .isString()
    .withMessage('state must be a string'),
  body('redirectUri')
    .optional()
    .isURL()
    .withMessage('redirectUri must be a valid URL')
];

// Validate POST /connect/linkedin/select-organization
const validateLinkedInOrgSelection = [
  body('profileId')
    .notEmpty()
    .withMessage('profileId is required')
    .isString()
    .withMessage('profileId must be a string'),
  body('tempToken')
    .notEmpty()
    .withMessage('tempToken is required')
    .isString()
    .withMessage('tempToken must be a string'),
  body('userProfile')
    .optional()
    .isObject()
    .withMessage('userProfile must be an object'),
  body('accountType')
    .optional()
    .isIn(['personal', 'organization'])
    .withMessage('accountType must be personal or organization'),
  body('selectedOrganization')
    .optional()
    .isObject()
    .withMessage('selectedOrganization must be an object')
];

// Validate PUT /accounts/:accountId
const validateUpdateAccount = [
  param('accountId')
    .notEmpty()
    .withMessage('accountId is required'),
  body('username')
    .optional()
    .isString()
    .withMessage('username must be a string'),
  body('displayName')
    .optional()
    .isString()
    .withMessage('displayName must be a string')
];

// Validate POST /profiles/:profileId/clone-connection
const validateCloneConnection = [
  param('profileId')
    .notEmpty()
    .withMessage('profileId is required')
    .isString()
    .withMessage('profileId must be a string'),
  body('sourceAccountId')
    .notEmpty()
    .withMessage('sourceAccountId is required')
    .isString()
    .withMessage('sourceAccountId must be a string'),
  body('targetPageId')
    .optional()
    .isString()
    .withMessage('targetPageId must be a string'),
  body('targetPageName')
    .optional()
    .isString()
    .withMessage('targetPageName must be a string'),
  body('targetPageAccessToken')
    .optional()
    .isString()
    .withMessage('targetPageAccessToken must be a string'),
  body('targetOrganizationId')
    .optional()
    .isString()
    .withMessage('targetOrganizationId must be a string'),
  body('targetOrganizationUrn')
    .optional()
    .isString()
    .withMessage('targetOrganizationUrn must be a string'),
  body('targetOrganizationName')
    .optional()
    .isString()
    .withMessage('targetOrganizationName must be a string'),
  body('targetAccountType')
    .optional()
    .isIn(['personal', 'organization'])
    .withMessage('targetAccountType must be personal or organization')
];

const validatePublishPost = [
  body('postId')
    .notEmpty()
    .withMessage('postId is required')
    .isInt({ min: 1 })
    .withMessage('postId must be a valid post ID from your system. Create the post first using /posts endpoint.'),
  body('scheduledFor')
    .optional()
    .isISO8601()
    .withMessage('scheduledFor must be a valid ISO8601 date'),
  body('accountIds')
    .optional()
    .isObject()
    .withMessage('accountIds must be an object mapping platform to Late account ID'),
  body('mediaItems')
    .optional()
    .isArray()
    .withMessage('mediaItems must be an array'),
  body('mediaItems.*.type')
    .optional()
    .isIn(['image', 'video'])
    .withMessage('media item type must be image or video'),
  body('mediaItems.*.url')
    .optional()
    .isURL()
    .withMessage('media item url must be a valid URL')
];

const validatePostStatusParams = [
  param('postId')
    .notEmpty()
    .withMessage('postId is required')
];

const validateReschedulePost = [
  param('postId')
    .notEmpty()
    .withMessage('postId is required'),
  body('scheduledFor')
    .notEmpty()
    .withMessage('scheduledFor is required')
    .isISO8601()
    .withMessage('scheduledFor must be a valid ISO8601 date')
];

const validateAnalyticsQuery = [
  query('profileId')
    .optional()
    .isString()
    .withMessage('profileId must be a string'),
  query('accountId')
    .optional()
    .isString()
    .withMessage('accountId must be a string'),
  query('postId')
    .optional()
    .isString()
    .withMessage('postId must be a string'),
  (req, res, next) => {
    if (!req.query.profileId && !req.query.accountId && !req.query.postId) {
      return res.status(400).json({
        success: false,
        message: 'At least one of profileId, accountId or postId is required'
      });
    }
    return next();
  }
];

module.exports = {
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
};


