const { body, param } = require('express-validator');

/**
 * Validation rules for updating usage
 */
const validateUpdateUsage = [
  param('subscriptionId')
    .isInt()
    .withMessage('Subscription ID must be an integer'),
  
  body('posts_used')
    .optional()
    .custom((value) => {
      if (value === '' || value === null || value === undefined) {
        return true;
      }
      const numValue = parseInt(value, 10);
      if (isNaN(numValue) || numValue < 0) {
        throw new Error('Posts used must be an empty string or a non-negative integer');
      }
      return true;
    })
    .withMessage('Posts used must be an empty string or a non-negative integer'),
  
  body('social_accounts_used')
    .optional()
    .isInt({ min: 0 })
    .withMessage('Social accounts used must be a non-negative integer'),
  
  body('storage_used_mb')
    .optional()
    .isInt({ min: 0 })
    .withMessage('Storage used must be a non-negative integer'),

  body('no_of_tenant')
    .optional()
    .isInt({ min: 0 })
    .withMessage('Number of tenants must be a non-negative integer')
];

/**
 * Validation rules for incrementing usage
 */
const validateIncrementUsage = [
  param('subscriptionId')
    .isInt()
    .withMessage('Subscription ID must be an integer'),
  
  body('posts_increment')
    .optional()
    .isInt({ min: 0 })
    .withMessage('Posts increment must be a non-negative integer'),
  
  body('social_accounts_increment')
    .optional()
    .isInt({ min: 0 })
    .withMessage('Social accounts increment must be a non-negative integer'),
  
  body('storage_mb_increment')
    .optional()
    .isInt({ min: 0 })
    .withMessage('Storage increment must be a non-negative integer'),

  body('no_of_tenant_increment')
    .optional()
    .isInt({ min: 0 })
    .withMessage('Tenant increment must be a non-negative integer')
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
  validateUpdateUsage,
  validateIncrementUsage,
  handleValidationErrors
};


