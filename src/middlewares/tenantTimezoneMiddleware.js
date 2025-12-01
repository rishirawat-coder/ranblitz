/**
 * Tenant timezone middleware
 * Note: Date conversion has been removed - all dates are now handled in UTC format
 * This file is kept for backward compatibility but the middleware no longer performs conversions
 */

/**
 * Middleware to load tenant timezone and attach to request (for reference only)
 * Dates are no longer converted - kept for backward compatibility
 */
const loadTenantTimezone = async (req, res, next) => {
  // No longer needed, but kept for backward compatibility
  // All dates are now handled in UTC format
  next();
};

module.exports = {
  loadTenantTimezone
};

