const { Tenant } = require('../models');
const { convertDatesToTimezone } = require('../utils/dateUtils');

/**
 * Middleware to convert all dates in response to tenant timezone
 * This should be used after all routes to format dates before sending
 */
const tenantTimezoneResponseMiddleware = (req, res, next) => {
  // Store original json method
  const originalJson = res.json.bind(res);
  
  // Override json method to convert dates
  res.json = function(data) {
    try {
      // Check if this is a social integration route - always use UTC for these
      // Social integration routes are under /api/v1/social/*
      const isSocialIntegrationRoute = req.path && (
        req.path.startsWith('/social/') || 
        req.path.includes('/social/') ||
        req.originalUrl?.includes('/social/') ||
        req.baseUrl?.includes('/social/')
      );
      
      // Get tenant timezone from request (set by tenantScopeMiddleware or authMiddleware)
      // For social integration routes, always use UTC to match frontend expectations
      const tenantTimezone = isSocialIntegrationRoute ? 'UTC' : (req.tenant_timezone || 'UTC');
      
      if (isSocialIntegrationRoute) {
        console.log('[Timezone Middleware] Using UTC for social integration route:', req.path);
      }
      
      // Convert all dates in the response to tenant timezone (or UTC for social routes)
      const convertedData = convertDatesToTimezone(data, tenantTimezone);
      
      // Call original json method with converted data
      return originalJson(convertedData);
    } catch (error) {
      console.error('Error converting dates to tenant timezone:', error);
      // If conversion fails, return original data
      return originalJson(data);
    }
  };
  
  next();
};

/**
 * Middleware to load tenant timezone and attach to request
 * This should be used before tenantTimezoneResponseMiddleware
 */
const loadTenantTimezone = async (req, res, next) => {
  try {
    if (req.tenant_id) {
      const tenant = await Tenant.findByPk(req.tenant_id, {
        attributes: ['id', 'timezone']
      });
      
      if (tenant && tenant.timezone) {
        req.tenant_timezone = tenant.timezone;
      } else {
        req.tenant_timezone = 'UTC';
      }
    } else {
      req.tenant_timezone = 'UTC';
    }
    
    next();
  } catch (error) {
    console.error('Error loading tenant timezone:', error);
    req.tenant_timezone = 'UTC';
    next();
  }
};

module.exports = {
  tenantTimezoneResponseMiddleware,
  loadTenantTimezone
};

