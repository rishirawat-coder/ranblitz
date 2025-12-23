const { body, param } = require('express-validator');

/**
 * Validation rules for creating a tenant
 */
const validateCreateTenant = [
  body('name')
    .trim()
    .notEmpty()
    .withMessage('Tenant name is required')
    .isLength({ min: 2, max: 100 })
    .withMessage('Tenant name must be between 2 and 100 characters'),
  
  // body('domain')
  //   .optional()
  //   .trim()
  //   .isLength({ min: 3, max: 255 })
  //   .withMessage('Domain must be between 3 and 255 characters')
  //   .matches(/^[a-z0-9]+([\-\.]{1}[a-z0-9]+)*\.[a-z]{2,}$/i)
  //   .withMessage('Must be a valid domain name'),
  
  body('plan')
    .optional()
    .isIn(['free', 'basic', 'premium', 'enterprise'])
    .withMessage('Plan must be one of: free, basic, premium, enterprise'),
  
  body('timezone')
    .trim()
    .notEmpty()
    .withMessage('Timezone is required')
    .isLength({ min: 2, max: 100 })
    .withMessage('Timezone must be between 2 and 100 characters')
    .matches(/^[A-Za-z_]+\/[A-Za-z_]+$|^UTC$/)
    .withMessage('Timezone must be in IANA timezone format (e.g., America/New_York, Europe/London, UTC)'),
  body('country')
    .optional()
    .trim()
    .isLength({ min: 2, max: 100 })
    .withMessage('Country must be between 2 and 100 characters')
];

/**
 * Validation rules for updating a tenant
 */
const validateUpdateTenant = [
  body('name')
    .optional()
    .trim()
    .isLength({ min: 2, max: 100 })
    .withMessage('Tenant name must be between 2 and 100 characters'),
  
  // body('domain')
  //   .optional()
  //   .trim()
  //   .isLength({ min: 3, max: 255 })
  //   .withMessage('Domain must be between 3 and 255 characters')
  //   .matches(/^[a-z0-9]+([\-\.]{1}[a-z0-9]+)*\.[a-z]{2,}$/i)
  //   .withMessage('Must be a valid domain name'),
  
  body('plan')
    .optional()
    .isIn(['free', 'basic', 'premium', 'enterprise'])
    .withMessage('Plan must be one of: free, basic, premium, enterprise'),
  
  body('status')
    .optional()
    .isIn(['active', 'suspended', 'cancelled'])
    .withMessage('Status must be one of: active, suspended, cancelled'),
  
  body('timezone')
    .optional()
    .trim()
    .isLength({ min: 2, max: 100 })
    .withMessage('Timezone must be between 2 and 100 characters')
    .matches(/^[A-Za-z_]+\/[A-Za-z_]+$|^UTC$/)
    .withMessage('Timezone must be in IANA timezone format (e.g., America/New_York, Europe/London, UTC)'),
  body('country')
    .optional()
    .trim()
    .isLength({ min: 2, max: 100 })
    .withMessage('Country must be between 2 and 100 characters')
];

/**
 * Validation rules for tenant ID parameter
 */
const validateTenantId = [
  param('id')
    .notEmpty()
    .withMessage('Tenant ID is required')
    .isInt({ min: 1 })
    .withMessage('Tenant ID must be a valid integer')
];

/**
 * Validation rules for creating a sub-tenant
 */
const validateCreateSubTenant = [
  body('name')
    .optional()
    .trim()
    .isLength({ min: 2, max: 100 })
    .withMessage('Tenant name must be between 2 and 100 characters'),
  
  // body('domain')
  //   .optional()
  //   .trim()
  //   .isLength({ min: 3, max: 255 })
  //   .withMessage('Domain must be between 3 and 255 characters')
  //   .matches(/^[a-z0-9]+([\-\.]{1}[a-z0-9]+)*\.[a-z]{2,}$/i)
  //   .withMessage('Must be a valid domain name'),
  
  body('timezone')
    .optional()
    .trim()
    .isLength({ min: 2, max: 100 })
    .withMessage('Timezone must be between 2 and 100 characters')
    .matches(/^[A-Za-z_]+\/[A-Za-z_]+$|^UTC$/)
    .withMessage('Timezone must be in IANA timezone format (e.g., America/New_York, Europe/London, UTC)'),
  
  body('admin_email')
    .trim()
    .notEmpty()
    .withMessage('Admin email is required')
    .isEmail()
    .withMessage('Must be a valid email address'),
  
  body('admin_name')
    .trim()
    .notEmpty()
    .withMessage('Admin name is required')
    .isLength({ min: 2, max: 100 })
    .withMessage('Admin name must be between 2 and 100 characters'),
  
  body('admin_password')
    .trim()
    .notEmpty()
    .withMessage('Admin password is required')
    .isLength({ min: 8 })
    .withMessage('Password must be at least 8 characters long')
];

module.exports = {
  validateCreateTenant,
  validateUpdateTenant,
  validateTenantId,
  validateCreateSubTenant
};

