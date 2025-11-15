const express = require('express');
const passport = require('passport');
const authMiddleware = require('../../middlewares/authMiddleware');
const authController = require('../../controllers/authController');
const {
  validateRegistration,
  validateLogin,
  validateOTPVerification,
  validateForgotPassword,
  validateResetPassword,
  validateRefreshToken,
  handleValidationErrors
} = require('../../validations');

const router = express.Router();

// Register a new user
router.post(
  '/register',
  validateRegistration,
  handleValidationErrors,
  authController.register
);

// Login
router.post(
  '/login',
  validateLogin,
  handleValidationErrors,
  authController.login
);

// Verify OTP for 2FA login
router.post(
  '/verify-otp',
  validateOTPVerification,
  handleValidationErrors,
  authController.verifyOTPLogin
);

// Google OAuth login
router.get('/google', passport.authenticate('google', { scope: ['profile', 'email'] }));

// Google OAuth callback
router.get(
  '/google/callback',
  passport.authenticate('google', { session: false }),
  authController.googleCallback
);

// Legacy callback redirect (for backward compatibility)
// Redirects old /auth/callback to new /api/v1/auth/google/callback
router.get('/callback', (req, res) => {
  const queryString = new URLSearchParams(req.query).toString();
  res.redirect(`/api/v1/auth/google/callback?${queryString}`);
});

// Enable 2FA
router.post('/enable-2fa', authMiddleware, authController.enable2FA);

// Disable 2FA
router.post('/disable-2fa', authMiddleware, authController.disable2FA);

// Refresh token
router.post('/refresh-token',
  validateRefreshToken,
  handleValidationErrors,
  authController.refreshToken
);

// Logout
router.post('/logout', authMiddleware, authController.logout);

// Forgot password
router.post(
  '/forgot-password',
  validateForgotPassword,
  handleValidationErrors,
  authController.forgotPassword
);

// Reset password
router.post(
  '/reset-password',
  validateResetPassword,
  handleValidationErrors,
  authController.resetPassword
);

module.exports = router;