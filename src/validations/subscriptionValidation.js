const { body, param } = require('express-validator');

/**
 * Validation rules for subscribing to a plan
 */
const validateSubscribe = [
  body('plan_id')
    .isInt()
    .withMessage('Plan ID must be an integer')
    .notEmpty()
    .withMessage('Plan ID is required'),
  
  body('tenant_id')
    .optional()
    .isInt()
    .withMessage('Tenant ID must be an integer'),
  
  body('payment_gateway')
    .optional()
    .isIn(['PayPal'])
    .withMessage('Payment gateway must be PayPal (for manual tracking only)'),
  
  body('transaction_id')
    .optional()
    .trim()
    .isLength({ max: 255 })
    .withMessage('Transaction ID must not exceed 255 characters')
];

/**
 * Validation rules for renewing a subscription
 */
const validateRenew = [
  param('id')
    .isInt()
    .withMessage('Subscription ID must be an integer'),
  
  body('plan_id')
    .optional()
    .isInt()
    .withMessage('Plan ID must be an integer'),
  
  body('payment_gateway')
    .optional()
    .isIn(['PayPal'])
    .withMessage('Payment gateway must be PayPal (for manual tracking only)'),
  
  body('transaction_id')
    .optional()
    .trim()
    .isLength({ max: 255 })
    .withMessage('Transaction ID must not exceed 255 characters')
];

/**
 * Validation rules for creating a subscription (Free or Paid)
 */
const validateCreateSubscription = [
  body('plan_id')
    .isInt()
    .withMessage('Plan ID must be an integer')
    .notEmpty()
    .withMessage('Plan ID is required'),
  
  body('tenant_id')
    .optional()
    .isInt()
    .withMessage('Tenant ID must be an integer'),
  
  body('provider')
    .optional()
    .isIn(['paypal', 'cashfree', 'razorpay'])
    .withMessage('Provider must be either "paypal", "cashfree", or "razorpay"'),
  
  body('customer_email')
    .optional()
    .isEmail()
    .withMessage('Customer email must be a valid email address'),
  
  body('customer_phone')
    .optional()
    .isString()
    .withMessage('Customer phone must be a string')
];

/**
 * Validation rules for capturing payment
 */
const validateCapturePayment = [
  body('order_id')
    .trim()
    .notEmpty()
    .withMessage('Order ID is required')
    .isLength({ min: 1, max: 255 })
    .withMessage('Order ID must be between 1 and 255 characters'),
  
  body('plan_id')
    .isInt()
    .withMessage('Plan ID must be an integer')
    .notEmpty()
    .withMessage('Plan ID is required'),
  
  body('tenant_id')
    .optional()
    .isInt()
    .withMessage('Tenant ID must be an integer'),
  
  body('provider')
    .optional()
    .isIn(['paypal', 'cashfree', 'razorpay'])
    .withMessage('Provider must be either "paypal", "cashfree", or "razorpay"'),
  
  body('razorpay_payment_id')
    .optional()
    .trim()
    .isLength({ min: 1, max: 255 })
    .withMessage('Razorpay payment ID must be between 1 and 255 characters')
    .custom((value, { req }) => {
      // If provider is razorpay, razorpay_payment_id is required
      if (req.body.provider === 'razorpay' && !value) {
        throw new Error('razorpay_payment_id is required when provider is razorpay');
      }
      return true;
    })
];

/**
 * Validation rules for force activating an upcoming plan
 */
const validateForceActivate = [
  body('subscription_id')
    .isInt()
    .withMessage('Subscription ID must be an integer')
    .notEmpty()
    .withMessage('Subscription ID is required'),
  
  body('tenant_id')
    .optional()
    .isInt()
    .withMessage('Tenant ID must be an integer')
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
  validateSubscribe,
  validateRenew,
  validateCreateSubscription,
  validateCapturePayment,
  validateForceActivate,
  handleValidationErrors
};

