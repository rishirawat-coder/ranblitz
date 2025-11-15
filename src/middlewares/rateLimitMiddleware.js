const rateLimit = require('express-rate-limit');

// Create rate limiter
const createRateLimiter = (options = {}) => {
  // Basic rate limiter configuration
  const config = {
    windowMs: options.windowMs || 15 * 60 * 1000, // 15 minutes by default
    max: options.max || 100, // Limit each IP to 100 requests per windowMs
    standardHeaders: true, // Return rate limit info in the `RateLimit-*` headers
    legacyHeaders: false, // Disable the `X-RateLimit-*` headers
    message: options.message || 'Too many requests, please try again later.',
    // Skip rate limiting for trusted IPs or in development
    skip: (req) => {
      const trustedIps = process.env.TRUSTED_IPS ? process.env.TRUSTED_IPS.split(',') : [];
      return process.env.NODE_ENV === 'development' || trustedIps.includes(req.ip);
    }
  };
  
  // Use memory store by default
  return rateLimit(config);
};

// API rate limiter (100 requests per 15 minutes)
const apiLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 100
});

// Auth rate limiter (20 requests per 15 minutes)
const authLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 20,
  message: 'Too many authentication attempts, please try again later.'
});

module.exports = {
  apiLimiter,
  authLimiter,
  createRateLimiter
};