const { validationResult } = require('express-validator');

/**
 * Middleware to handle validation errors
 * This should be used after validation rules in route definitions
 */
const handleValidationErrors = (req, res, next) => {
  const errors = validationResult(req);
  
  if (!errors.isEmpty()) {
    return res.status(400).json({
      success: false,
      message: 'Validation failed',
      error: 'Validation error',
      details: errors.array().map(err => ({
        field: err.path || err.param || err.location,
        message: err.msg,
        value: err.value
      }))
    });
  }
  
  next();
};

module.exports = {
  handleValidationErrors
};

