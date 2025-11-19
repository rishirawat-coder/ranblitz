const tenantContextMiddleware = (req, res, next) => {
  if (!req.user || !req.user.tenant_id) {
    return res
      .status(403)
      .json({ message: 'Tenant context missing. Please re-authenticate.' });
  }

  req.tenant_id = req.user.tenant_id;
  req.context = {
    tenantId: req.user.tenant_id,
    userId: req.user.id,
    userName: req.user.name || req.user.email
  };

  next();
};

module.exports = {
  tenantContextMiddleware
};

