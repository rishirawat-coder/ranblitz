const { body, param } = require('express-validator');

/**
 * Validation rules for creating a plan
 */
const validateCreatePlan = [
  body('plan_name')
    .trim()
    .notEmpty()
    .withMessage('Plan name is required')
    .isLength({ min: 2, max: 100 })
    .withMessage('Plan name must be between 2 and 100 characters'),
  
  body('plan_type')
    .isIn(['Free', 'Individual', 'Business'])
    .withMessage('Plan type must be one of: Free, Individual, Business'),
  
  body('description')
    .optional()
    .trim()
    .isLength({ max: 1000 })
    .withMessage('Description must not exceed 1000 characters'),
  
  body('price')
    .optional()
    .isFloat({ min: 0 })
    .withMessage('Price must be a positive number'),
  
  body('currency')
    .optional()
    .trim()
    .isLength({ min: 3, max: 3 })
    .withMessage('Currency must be a 3-character ISO 4217 code (e.g., USD, EUR, GBP)')
    .matches(/^[A-Z]{3}$/)
    .withMessage('Currency must be uppercase 3-letter ISO 4217 code'),
  
  body('billing_cycle')
    .optional()
    .isIn(['Monthly', 'Yearly'])
    .withMessage('Billing cycle must be Monthly or Yearly'),
  
  body('trial_days')
    .optional()
    .isInt({ min: 0, max: 365 })
    .withMessage('Trial days must be between 0 and 365'),
  
  body('max_social_accounts')
    .optional()
    .isInt({ min: 0 })
    .withMessage('Max social accounts must be a non-negative integer'),
  
  body('max_posts_per_month')
    .optional()
    .custom((value) => {
      if (value === 'unlimited') {
        return true;
      }
      const numValue = parseInt(value, 10);
      if (isNaN(numValue) || numValue < 0) {
        throw new Error('Max posts per month must be "unlimited" or a non-negative integer');
      }
      return true;
    })
    .withMessage('Max posts per month must be "unlimited" or a non-negative integer'),
  
  body('no_of_tenant')
    .optional()
    .isInt({ min: 1 })
    .withMessage('Number of tenants must be an integer greater than or equal to 1'),

  body('supported_channels')
    .optional()
    .isArray()
    .withMessage('Supported channels must be an array'),
  
  body('storage_limit_mb')
    .optional()
    .isInt({ min: 0 })
    .withMessage('Storage limit must be a non-negative integer'),
  
  body('enable_ai_features')
    .optional()
    .isBoolean()
    .withMessage('Enable AI features must be a boolean'),
  
  body('enable_approval_workflow')
    .optional()
    .isBoolean()
    .withMessage('Enable approval workflow must be a boolean'),
  
  body('enable_advanced_analytics')
    .optional()
    .isBoolean()
    .withMessage('Enable advanced analytics must be a boolean'),
  
  body('enable_inbox')
    .optional()
    .isBoolean()
    .withMessage('Enable inbox must be a boolean'),
  
  body('enable_review_management')
    .optional()
    .isBoolean()
    .withMessage('Enable review management must be a boolean'),
  
  body('custom_domain_support')
    .optional()
    .isBoolean()
    .withMessage('Custom domain support must be a boolean')
];

/**
 * Validation rules for updating a plan
 */
const validateUpdatePlan = [
  param('id')
    .isInt()
    .withMessage('Plan ID must be an integer'),
  
  body('plan_name')
    .optional()
    .trim()
    .notEmpty()
    .withMessage('Plan name cannot be empty')
    .isLength({ min: 2, max: 100 })
    .withMessage('Plan name must be between 2 and 100 characters'),
  
  body('plan_type')
    .optional()
    .isIn(['Free', 'Individual', 'Business'])
    .withMessage('Plan type must be one of: Free, Individual, Business'),
  
  body('description')
    .optional()
    .trim()
    .isLength({ max: 1000 })
    .withMessage('Description must not exceed 1000 characters'),
  
  body('price')
    .optional()
    .isFloat({ min: 0 })
    .withMessage('Price must be a positive number'),
  
  body('currency')
    .optional()
    .trim()
    .isLength({ min: 3, max: 3 })
    .withMessage('Currency must be a 3-character ISO 4217 code (e.g., USD, EUR, GBP)')
    .matches(/^[A-Z]{3}$/)
    .withMessage('Currency must be uppercase 3-letter ISO 4217 code'),
  
  body('billing_cycle')
    .optional()
    .isIn(['Monthly', 'Yearly'])
    .withMessage('Billing cycle must be Monthly or Yearly'),
  
  body('trial_days')
    .optional()
    .isInt({ min: 0, max: 365 })
    .withMessage('Trial days must be between 0 and 365'),
  
  body('max_social_accounts')
    .optional()
    .isInt({ min: 0 })
    .withMessage('Max social accounts must be a non-negative integer'),
  
  body('max_posts_per_month')
    .optional()
    .custom((value) => {
      if (value === 'unlimited') {
        return true;
      }
      const numValue = parseInt(value, 10);
      if (isNaN(numValue) || numValue < 0) {
        throw new Error('Max posts per month must be "unlimited" or a non-negative integer');
      }
      return true;
    })
    .withMessage('Max posts per month must be "unlimited" or a non-negative integer'),
  
  body('no_of_tenant')
    .optional()
    .isInt({ min: 1 })
    .withMessage('Number of tenants must be an integer greater than or equal to 1'),

  body('supported_channels')
    .optional()
    .isArray()
    .withMessage('Supported channels must be an array'),
  
  body('storage_limit_mb')
    .optional()
    .isInt({ min: 0 })
    .withMessage('Storage limit must be a non-negative integer'),
  
  body('is_active')
    .optional()
    .isBoolean()
    .withMessage('Is active must be a boolean')
];

/**
 * Middleware to handle validation errors
 */
const handleValidationErrors = (req, res, next) => {
  const errors = require('express-validator').validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({ 
      message: 'Validation failed',
      errors: errors.array() 
    });
  }
  next();
};

module.exports = {
  validateCreatePlan,
  validateUpdatePlan,
  handleValidationErrors
};

