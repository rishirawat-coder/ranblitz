const { body, param } = require('express-validator');

/**
 * Validation rules for creating a role
 */
const validateCreateRole = [
  body('name')
    .trim()
    .notEmpty()
    .withMessage('Role name is required')
    .isLength({ min: 2, max: 50 })
    .withMessage('Role name must be between 2 and 50 characters')
    .matches(/^[a-zA-Z0-9_-]+$/)
    .withMessage('Role name can only contain letters, numbers, hyphens, and underscores'),
  
  body('permissions')
    .isArray({ min: 1 })
    .withMessage('Permissions must be a non-empty array of permission codes'),
  
  body('tenant_id')
    .optional()
    .isInt({ min: 1 })
    .withMessage('Tenant ID must be a valid integer')
];

/**
 * Validation rules for updating a role
 */
const validateUpdateRole = [
  body('name')
    .optional()
    .trim()
    .isLength({ min: 2, max: 50 })
    .withMessage('Role name must be between 2 and 50 characters')
    .matches(/^[a-zA-Z0-9_-]+$/)
    .withMessage('Role name can only contain letters, numbers, hyphens, and underscores'),
  
  body('permissions')
    .optional()
    .isArray()
    .withMessage('Permissions must be an array of permission codes')
];

/**
 * Validation rules for role ID parameter
 */
const validateRoleId = [
  param('id')
    .notEmpty()
    .withMessage('Role ID is required')
    .isInt({ min: 1 })
    .withMessage('Role ID must be a valid integer')
];

const { handleValidationErrors } = require('./validationMiddleware');

module.exports = {
  validateCreateRole,
  validateUpdateRole,
  validateRoleId,
  handleValidationErrors
};

