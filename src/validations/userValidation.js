const { body, param, query } = require('express-validator');
const { phoneRegex } = require('./authValidation');
const { handleValidationErrors } = require('./validationMiddleware');

/**
 * Validation rules for updating user profile
 */
const validateUpdateProfile = [
  body('name')
    .optional()
    .trim()
    .isLength({ min: 2, max: 100 })
    .withMessage('Name must be between 2 and 100 characters'),
  
  body('phone_number')
    .optional()
    .trim()
    .matches(phoneRegex)
    .withMessage('Phone number must be in valid international format (e.g., +1234567890)'),
  
  body('email')
    .not().exists()
    .withMessage('Email cannot be updated. Please contact support if you need to change your email.')
];

/**
 * Validation rules for creating a user
 */
const validateCreateUser = [
  body('email')
    .trim()
    .notEmpty()
    .withMessage('Email is required')
    .isEmail()
    .withMessage('Must be a valid email address')
    .normalizeEmail(),
  
  body('name')
    .trim()
    .notEmpty()
    .withMessage('Name is required')
    .isLength({ min: 2, max: 100 })
    .withMessage('Name must be between 2 and 100 characters'),
  
  body('phone_number')
    .optional()
    .trim()
    .matches(phoneRegex)
    .withMessage('Phone number must be in valid international format (e.g., +1234567890)'),
  
  body('role_id')
    .notEmpty()
    .withMessage('Role ID is required')
    .isInt({ min: 1 })
    .withMessage('Role ID must be a valid integer'),
  
  body('tenant_id')
    .optional()
    .isInt({ min: 1 })
    .withMessage('Tenant ID must be a valid integer')
];

/**
 * Validation rules for user ID parameter
 */
const validateUserId = [
  param('id')
    .notEmpty()
    .withMessage('User ID is required')
    .isInt({ min: 1 })
    .withMessage('User ID must be a valid integer')
];

/**
 * Validation rules for pagination
 */
const validatePagination = [
  query('page')
    .optional()
    .isInt({ min: 1 })
    .withMessage('Page must be a positive integer'),
  
  query('limit')
    .optional()
    .isInt({ min: 1, max: 100 })
    .withMessage('Limit must be between 1 and 100')
];

/**
 * Validation rules for adding single direct permission
 */
const validateAddDirectPermission = [
  param('userId')
    .notEmpty()
    .withMessage('User ID is required')
    .isInt({ min: 1 })
    .withMessage('User ID must be a valid integer'),
  
  body('permission_code')
    .trim()
    .notEmpty()
    .withMessage('Permission code is required')
    .isLength({ min: 3, max: 100 })
    .withMessage('Permission code must be between 3 and 100 characters')
];

/**
 * Validation rules for adding multiple direct permissions
 */
const validateAddMultipleDirectPermissions = [
  param('userId')
    .notEmpty()
    .withMessage('User ID is required')
    .isInt({ min: 1 })
    .withMessage('User ID must be a valid integer'),
  
  body('permission_codes')
    .isArray({ min: 1 })
    .withMessage('Permission codes must be a non-empty array')
    .custom((codes) => {
      if (!codes.every(code => typeof code === 'string' && code.trim().length >= 3 && code.trim().length <= 100)) {
        throw new Error('All permission codes must be strings between 3 and 100 characters');
      }
      return true;
    })
];

/**
 * Validation rules for revoking permission
 */
const validateRevokePermission = [
  param('userId')
    .notEmpty()
    .withMessage('User ID is required')
    .isInt({ min: 1 })
    .withMessage('User ID must be a valid integer'),
  
  body('permission_code')
    .trim()
    .notEmpty()
    .withMessage('Permission code is required')
    .isLength({ min: 3, max: 100 })
    .withMessage('Permission code must be between 3 and 100 characters')
];

/**
 * Validation rules for resetting user permissions
 */
const validateResetPermissions = [
  param('userId')
    .notEmpty()
    .withMessage('User ID is required')
    .isInt({ min: 1 })
    .withMessage('User ID must be a valid integer'),
  
  body('permission_codes')
    .optional()
    .isArray()
    .withMessage('Permission codes must be an array')
    .custom((codes) => {
      if (codes && codes.length > 0) {
        if (!codes.every(code => typeof code === 'string' && code.trim().length >= 3 && code.trim().length <= 100)) {
          throw new Error('All permission codes must be strings between 3 and 100 characters');
        }
      }
      return true;
    })
];

module.exports = {
  validateUpdateProfile,
  validateCreateUser,
  validateUserId,
  validatePagination,
  validateAddDirectPermission,
  validateAddMultipleDirectPermissions,
  validateRevokePermission,
  validateResetPermissions
};

