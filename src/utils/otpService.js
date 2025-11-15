const crypto = require('crypto');
const { getRedisClient } = require('../loaders/redis');

/**
 * Generate a 6-digit OTP
 * @returns {string} 6-digit OTP
 */
const generateOTP = () => {
  return crypto.randomInt(100000, 999999).toString();
};

/**
 * Store OTP in Redis with expiration
 * @param {number} userId - User ID
 * @param {string} otp - Generated OTP
 * @param {number} expiryMinutes - OTP expiry time in minutes (default 5)
 */
const storeOTP = async (userId, otp, expiryMinutes = 5) => {
  const redisClient = getRedisClient();
  const key = `otp:${userId}`;
  await redisClient.set(key, otp, {
    EX: expiryMinutes * 60 // Convert minutes to seconds
  });
};

/**
 * Verify OTP
 * @param {number} userId - User ID
 * @param {string} otp - OTP to verify
 * @returns {Promise<boolean>} True if OTP is valid
 */
const verifyOTP = async (userId, otp) => {
  const redisClient = getRedisClient();
  const key = `otp:${userId}`;
  const storedOTP = await redisClient.get(key);
  
  if (!storedOTP) {
    return false; // OTP expired or doesn't exist
  }
  
  if (storedOTP === otp) {
    // Delete OTP after successful verification (one-time use)
    await redisClient.del(key);
    return true;
  }
  
  return false;
};

/**
 * Delete OTP from Redis
 * @param {number} userId - User ID
 */
const deleteOTP = async (userId) => {
  const redisClient = getRedisClient();
  const key = `otp:${userId}`;
  await redisClient.del(key);
};

/**
 * Check if OTP exists for user
 * @param {number} userId - User ID
 * @returns {Promise<boolean>} True if OTP exists
 */
const otpExists = async (userId) => {
  const redisClient = getRedisClient();
  const key = `otp:${userId}`;
  const exists = await redisClient.exists(key);
  return exists === 1;
};

module.exports = {
  generateOTP,
  storeOTP,
  verifyOTP,
  deleteOTP,
  otpExists
};

