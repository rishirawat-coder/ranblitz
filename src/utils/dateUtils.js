/**
 * Utility functions for date handling
 * All dates are stored and returned in UTC format
 * No timezone conversions are performed
 */

/**
 * Get current date (already in UTC)
 * @returns {Date} Current date
 */
const getCurrentUTC = () => {
  return new Date();
};

/**
 * Format date to UTC ISO string
 * @param {Date|string} date - Date to format
 * @returns {string} ISO string in UTC
 */
const toUTCString = (date) => {
  if (!date) return null;
  const dateObj = date instanceof Date ? date : new Date(date);
  if (isNaN(dateObj.getTime())) {
    return null;
    }
  return dateObj.toISOString();
};

module.exports = {
  getCurrentUTC,
  toUTCString
};

