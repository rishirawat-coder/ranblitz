const authValidation = require('./authValidation');
const userValidation = require('./userValidation');
const tenantValidation = require('./tenantValidation');
const roleValidation = require('./roleValidation');
const { handleValidationErrors } = require('./validationMiddleware');

module.exports = {
  // Auth validations
  ...authValidation,
  
  // User validations
  ...userValidation,
  
  // Tenant validations
  ...tenantValidation,
  
  // Role validations
  ...roleValidation,
  
  // Validation middleware
  handleValidationErrors
};

