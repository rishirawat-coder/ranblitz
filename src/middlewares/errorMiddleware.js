const { AuditLog } = require('../models');

// Error logger middleware
const errorLogger = (err, req, res, next) => {
  console.error(`Error: ${err.message}`);
  console.error(err.stack);
  
  // Log to audit trail if user is authenticated
  if (req.user) {
    AuditLog.create({
      user_id: req.user.id,
      tenant_id: req.user.tenant_id,
      action: 'ERROR',
      entity: req.originalUrl,
      details: {
        error: err.message,
        stack: process.env.NODE_ENV === 'development' ? err.stack : undefined,
        method: req.method,
        path: req.path,
        query: req.query
      }
    }).catch(logErr => console.error('Error logging to audit trail:', logErr));
  }
  
  next(err);
};

// Error handler middleware
const errorHandler = (err, req, res, next) => {
  const statusCode = err.statusCode || 500;
  
  // Ensure CORS headers are set even on error responses
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS, PATCH');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With, Accept, Origin');
  res.setHeader('Access-Control-Expose-Headers', 'Content-Type, Authorization');
  
  // Handle CORS preflight
  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }
  
  res.status(statusCode).json({
    message: err.message || 'Internal Server Error',
    stack: process.env.NODE_ENV === 'development' ? err.stack : undefined
  });
};

// Not found middleware
const notFound = (req, res, next) => {
  const error = new Error(`Not Found - ${req.originalUrl}`);
  error.statusCode = 404;
  next(error);
};

module.exports = {
  errorLogger,
  errorHandler,
  notFound
};