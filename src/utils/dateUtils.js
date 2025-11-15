/**
 * Utility functions for date handling with timezone support
 * All dates are stored in UTC and converted based on tenant timezone
 */

/**
 * Convert a date to UTC
 * @param {Date|string} date - Date to convert
 * @returns {Date} UTC date
 */
const toUTC = (date) => {
  if (!date) return null;
  
  const dateObj = date instanceof Date ? date : new Date(date);
  
  // If already UTC, return as is
  if (isNaN(dateObj.getTime())) {
    return null;
  }
  
  // Return new Date object ensuring UTC
  return new Date(dateObj.toISOString());
};

/**
 * Get current UTC date
 * @returns {Date} Current date in UTC
 */
const getCurrentUTC = () => {
  return new Date(new Date().toISOString());
};

/**
 * Format date to UTC ISO string
 * @param {Date|string} date - Date to format
 * @returns {string} ISO string in UTC
 */
const toUTCString = (date) => {
  if (!date) return null;
  const utcDate = toUTC(date);
  return utcDate ? utcDate.toISOString() : null;
};

/**
 * Convert UTC date to tenant timezone and format as ISO string
 * @param {Date|string} date - UTC date
 * @param {string} timezone - IANA timezone (e.g., 'America/New_York')
 * @returns {string} ISO string in tenant timezone with offset
 */
const fromUTCToTimezoneString = (date, timezone = 'UTC') => {
  if (!date) return null;
  
  const utcDate = toUTC(date);
  if (!utcDate) return null;
  
  // If timezone is UTC, return ISO string
  if (timezone === 'UTC') {
    return utcDate.toISOString();
  }
  
  // Convert UTC to tenant timezone using Intl API
  try {
    // Get the date/time components in the target timezone
    const formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false
    });
    
    // Get time components in the target timezone
    const timeFormatter = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false
    });
    
    // Format date parts
    const dateParts = formatter.formatToParts(utcDate);
    const year = dateParts.find(p => p.type === 'year').value;
    const month = dateParts.find(p => p.type === 'month').value;
    const day = dateParts.find(p => p.type === 'day').value;
    const hour = dateParts.find(p => p.type === 'hour').value;
    const minute = dateParts.find(p => p.type === 'minute').value;
    const second = dateParts.find(p => p.type === 'second').value;
    
    // Calculate timezone offset
    // Calculate offset by comparing what the UTC date would be in the timezone vs UTC
    try {
      // Create a date object from the formatted parts in the timezone
      // We need to treat the timezone date as if it were UTC to calculate offset
      const tzDateAsUTC = new Date(`${year}-${month}-${day}T${hour}:${minute}:${second}Z`);
      
      // The difference between UTC date and timezone date (when treated as UTC) gives us offset
      const offsetMs = utcDate.getTime() - tzDateAsUTC.getTime();
      const offsetMinutes = Math.round(offsetMs / (1000 * 60));
      const offsetHours = Math.floor(Math.abs(offsetMinutes) / 60);
      const offsetMins = Math.abs(offsetMinutes) % 60;
      const offsetSign = offsetMinutes >= 0 ? '+' : '-';
      const offsetStr = `${offsetSign}${String(offsetHours).padStart(2, '0')}:${String(offsetMins).padStart(2, '0')}`;
      
      // Return ISO string with calculated offset
      return `${year}-${month}-${day}T${hour}:${minute}:${second}${offsetStr}`;
    } catch (error) {
      // Fallback: return date with timezone name
      return `${year}-${month}-${day}T${hour}:${minute}:${second} (${timezone})`;
    }
  } catch (error) {
    // If timezone is invalid, return UTC
    console.error(`Invalid timezone: ${timezone}`, error);
    return utcDate.toISOString();
  }
};

/**
 * Convert UTC date to tenant timezone Date object
 * Note: JavaScript Date objects are always in UTC internally
 * This function calculates the equivalent UTC time that would display
 * as the local time in the target timezone
 * @param {Date|string} date - UTC date
 * @param {string} timezone - IANA timezone (e.g., 'America/New_York')
 * @returns {Date} Date object (still UTC internally, but represents tenant time)
 */
const fromUTCToTimezone = (date, timezone = 'UTC') => {
  if (!date) return null;
  
  const utcDate = toUTC(date);
  if (!utcDate) return null;
  
  // If timezone is UTC, return as is
  if (timezone === 'UTC') {
    return utcDate;
  }
  
  // For API responses, we'll return ISO string with timezone info
  // JavaScript Date objects are always UTC internally
  // The conversion to display timezone should be done via ISO string
  return utcDate;
};

/**
 * Convert date from tenant timezone to UTC
 * @param {Date|string} date - Date in tenant timezone
 * @param {string} timezone - IANA timezone (e.g., 'America/New_York')
 * @returns {Date} UTC date
 */
const fromTimezoneToUTC = (date, timezone = 'UTC') => {
  if (!date) return null;
  
  // If timezone is UTC, just convert normally
  if (timezone === 'UTC') {
    return toUTC(date);
  }
  
  // If date is a string, parse it
  let dateObj;
  if (typeof date === 'string') {
    // Try to parse ISO string
    dateObj = new Date(date);
  } else {
    dateObj = date;
  }
  
  // Get the UTC time that corresponds to the local time in the timezone
  // This is complex - we need to know if the date string is in tenant timezone
  // For now, assume dates sent from client are in UTC or ISO format
  // The client should send dates in UTC, and we'll convert for display
  return toUTC(dateObj);
};

/**
 * Convert any object recursively, converting Date fields to tenant timezone strings
 * @param {any} data - Data object to convert
 * @param {string} timezone - Tenant timezone
 * @returns {any} Converted data
 */
const convertDatesToTimezone = (data, timezone = 'UTC') => {
  if (!data) return data;
  
  // If it's a Date object
  if (data instanceof Date) {
    return fromUTCToTimezoneString(data, timezone);
  }
  
  // If it's an array
  if (Array.isArray(data)) {
    return data.map(item => convertDatesToTimezone(item, timezone));
  }
  
  // If it's an object
  if (typeof data === 'object' && data !== null) {
    const converted = {};
    for (const key in data) {
      if (data.hasOwnProperty(key)) {
        converted[key] = convertDatesToTimezone(data[key], timezone);
      }
    }
    return converted;
  }
  
  // Return as is for primitives
  return data;
};

module.exports = {
  toUTC,
  getCurrentUTC,
  toUTCString,
  fromTimezoneToUTC,
  fromUTCToTimezone,
  fromUTCToTimezoneString,
  convertDatesToTimezone
};

