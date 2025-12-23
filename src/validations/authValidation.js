const { body } = require('express-validator');

/**
 * Password validation regex:
 * - At least 8 characters
 * - At least one uppercase letter
 * - At least one lowercase letter
 * - At least one digit
 * - At least one special character
 */
const passwordRegex = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&])[A-Za-z\d@$!%*?&]{8,}$/;

/**
 * Phone number validation regex (international format)
 */
const phoneRegex = /^\+?[1-9]\d{1,14}$/;

/**
 * Registration validation rules
 */
const validateRegistration = [
  body('email')
    .trim()
    .notEmpty()
    .withMessage('Email is required')
    .isEmail()
    .withMessage('Must be a valid email address')
    .normalizeEmail(),
  
  body('password')
    .notEmpty()
    .withMessage('Password is required')
    .isLength({ min: 8 })
    .withMessage('Password must be at least 8 characters long')
    .matches(passwordRegex)
    .withMessage('Password must contain at least one uppercase letter, one lowercase letter, one digit, and one special character (@$!%*?&)'),
  
  body('name')
    .trim()
    .notEmpty()
    .withMessage('Name is required')
    .isLength({ min: 2, max: 100 })
    .withMessage('Name must be between 2 and 100 characters'),
  
  body('phone_number')
    .optional()
    .trim()
    .matches(phoneRegex)
    .withMessage('Phone number must be in valid international format (e.g., +1234567890)'),
  
  body('tenant_name')
    .optional()
    .trim()
    .isLength({ min: 2, max: 100 })
    .withMessage('Tenant name must be between 2 and 100 characters'),

  body('country')
    .optional()
    .trim()
    .isLength({ min: 2, max: 100 })
    .withMessage('Country must be between 2 and 100 characters'),

  body('timezone')
    .optional()
    .trim()
    .isLength({ min: 2, max: 100 })
    .withMessage('Timezone must be between 2 and 100 characters')
    .matches(/^[A-Za-z_]+\/[A-Za-z_]+$|^UTC$/)
    .withMessage('Timezone must be in IANA format (e.g., Asia/Kolkata, Europe/London, UTC)')
  ,
  body('timezone_code')
    .optional()
    .trim()
    .matches(/^UTC[+-]\d{2}:\d{2}$/)
    .withMessage('Timezone code must be in format UTC±HH:MM (e.g., UTC+05:30)')
];

/**
 * Login validation rules
 */
const validateLogin = [
  body('email')
    .trim()
    .notEmpty()
    .withMessage('Email is required')
    .isEmail()
    .withMessage('Must be a valid email address')
    .normalizeEmail(),
  
  body('password')
    .notEmpty()
    .withMessage('Password is required'),
  
  body('token')
    .optional()
    .isString()
    .isLength({ min: 6, max: 6 })
    .withMessage('2FA token must be 6 digits')
];

/**
 * Forgot password validation rules
 */
const validateForgotPassword = [
  body('email')
    .trim()
    .notEmpty()
    .withMessage('Email is required')
    .isEmail()
    .withMessage('Must be a valid email address')
    .normalizeEmail()
];

/**
 * Reset password validation rules
 */
const validateResetPassword = [
  body('token')
    .trim()
    .notEmpty()
    .withMessage('Reset token is required')
    .isString()
    .withMessage('Reset token must be a string')
    .isLength({ min: 20 })
    .withMessage('Invalid reset token format'),
  
  body('newPassword')
    .notEmpty()
    .withMessage('New password is required')
    .isLength({ min: 8 })
    .withMessage('Password must be at least 8 characters long')
    .matches(passwordRegex)
    .withMessage('Password must contain at least one uppercase letter, one lowercase letter, one digit, and one special character (@$!%*?&)')
];

/**
 * Refresh token validation rules
 */
const validateRefreshToken = [
  body('refreshToken')
    .notEmpty()
    .withMessage('Refresh token is required')
    .isString()
    .withMessage('Invalid refresh token format')
];

/**
 * 2FA token validation rules
 */
const validate2FAToken = [
  body('token')
    .notEmpty()
    .withMessage('2FA token is required')
    .isString()
    .isLength({ min: 6, max: 6 })
    .withMessage('2FA token must be 6 digits')
];

/**
 * OTP verification validation rules
 */
const validateOTPVerification = [
  body('email')
    .notEmpty()
    .withMessage('Email is required')
    .isEmail()
    .withMessage('Please provide a valid email address')
    .normalizeEmail(),
  body('otp')
    .notEmpty()
    .withMessage('OTP is required')
    .isString()
    .withMessage('OTP must be a string')
    .isLength({ min: 6, max: 6 })
    .withMessage('OTP must be exactly 6 digits')
    .matches(/^\d{6}$/)
    .withMessage('OTP must contain only numbers')
];

module.exports = {
  validateRegistration,
  validateLogin,
  validateForgotPassword,
  validateResetPassword,
  validateRefreshToken,
  validate2FAToken,
  validateOTPVerification,
  passwordRegex,
  phoneRegex
};

