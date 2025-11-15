const { Tenant } = require('../models');

const tenantScopeMiddleware = async (req, res, next) => {
  try {
    if (!req.tenant_id) {
      return res.status(403).json({ message: 'Forbidden - Tenant context required' });
    }
    
    // Load tenant timezone
    try {
      const tenant = await Tenant.findByPk(req.tenant_id, {
        attributes: ['id', 'timezone']
      });
      
      if (tenant && tenant.timezone) {
        req.tenant_timezone = tenant.timezone;
      } else {
        req.tenant_timezone = 'UTC';
      }
    } catch (error) {
      console.error('Error loading tenant timezone:', error);
      req.tenant_timezone = 'UTC';
    }
    
    // Add tenant_id to any query or body if not present
    if (req.method === 'GET' || req.method === 'DELETE') {
      req.query = { ...req.query, tenant_id: req.tenant_id };
    } else {
      req.body = { ...req.body, tenant_id: req.tenant_id };
    }
    
    next();
  } catch (error) {
    return res.status(500).json({ message: 'Internal server error' });
  }
};

module.exports = tenantScopeMiddleware;