const axios = require('axios');

class LateApiError extends Error {
  constructor(message, statusCode, details) {
    super(message);
    this.name = 'LateApiError';
    this.statusCode = statusCode;
    this.details = details;
  }
}

const baseURL = process.env.LATE_API_BASE_URL || 'https://getlate.dev/api/v1';
const apiKey = process.env.LATE_API_KEY;

const lateAxiosInstance = axios.create({
  baseURL,
  timeout: 30000 // Increased to 30 seconds for operations that may take longer
});

lateAxiosInstance.interceptors.request.use((config) => {
  if (!apiKey) {
    throw new LateApiError('LATE_API_KEY is not configured', 500);
  }

  const headers = {
    ...config.headers,
    Authorization: `Bearer ${apiKey}`
  };

  // Only set Content-Type for POST/PUT/PATCH requests
  if (['post', 'put', 'patch'].includes(config.method?.toLowerCase())) {
    headers['Content-Type'] = 'application/json';
  }

  return {
    ...config,
    headers
  };
});

const performRequest = async (options) => {
  const startTime = Date.now();
  try {
    console.log('[Late API Request] Starting request:', {
      method: options.method?.toUpperCase(),
      url: options.url,
      timeout: options.timeout || 30000,
      hasData: !!options.data
    });
    
    const response = await lateAxiosInstance.request(options);
    const duration = Date.now() - startTime;
    console.log('[Late API Request] Request completed in', duration, 'ms');
    return response.data;
  } catch (error) {
    const duration = Date.now() - startTime;
    
    // Check if it's a timeout error
    const isTimeout = error.code === 'ECONNABORTED' || error.message?.includes('timeout');
    
    // Extract error details from response
    let details = { message: 'Unexpected Late API error' };
    let message = 'Late API request failed';
    let statusCode = error.response?.status || error.statusCode || 500;
    
    if (isTimeout) {
      message = `Request timeout after ${duration}ms. The Late API may be slow or unavailable.`;
      details = {
        message: message,
        timeout: duration,
        code: error.code || 'TIMEOUT',
        url: options.url,
        method: options.method
      };
      statusCode = 504; // Gateway Timeout
    } else if (error.response?.data) {
      // If response.data is an object, use it directly
      if (typeof error.response.data === 'object') {
        details = error.response.data;
        message = details.message || details.error || message;
      } else if (typeof error.response.data === 'string') {
        // If it's a string, wrap it
        details = { message: error.response.data };
        message = error.response.data;
      }
    } else if (error.message) {
      // Use axios error message if available
      message = error.message;
      details = { message: error.message };
    }
    
    // Log the full error for debugging
    console.error('[Late API Error]', {
      statusCode,
      message,
      details,
      duration: duration + 'ms',
      isTimeout,
      url: options.url,
      method: options.method,
      requestData: options.data ? JSON.stringify(options.data).substring(0, 500) : null,
      responseData: error.response?.data,
      responseStatus: error.response?.status,
      responseHeaders: error.response?.headers,
      errorCode: error.code
    });
    
    throw new LateApiError(message, statusCode, details);
  }
};

const createProfile = (payload) => performRequest({
  method: 'post',
  url: '/profiles',
  data: payload
});

// Initiate OAuth connection (GET) - returns redirect URL or authUrl
const initiateChannelConnection = (platform, queryParams) => {
  // Remove undefined/null values
  const cleanParams = {};
  Object.keys(queryParams).forEach(key => {
    if (queryParams[key] !== undefined && queryParams[key] !== null) {
      cleanParams[key] = queryParams[key];
    }
  });
  
  return performRequest({
    method: 'get',
    url: `/connect/${platform}`,
    params: cleanParams
  });
};

// Complete OAuth token exchange (POST)
const completeChannelConnection = (platform, payload) => performRequest({
  method: 'post',
  url: `/connect/${platform}`,
  data: payload
});

// Connect Bluesky with credentials
const connectBlueskyCredentials = (payload) => performRequest({
  method: 'post',
  url: '/connect/bluesky/credentials',
  data: payload
});

// Select LinkedIn organization
const selectLinkedInOrganization = (payload) => performRequest({
  method: 'post',
  url: '/connect/linkedin/select-organization',
  data: payload
});

// Update account metadata
const updateAccount = (accountId, payload) => performRequest({
  method: 'put',
  url: `/accounts/${accountId}`,
  data: payload
});

// Disconnect account
const disconnectAccount = (accountId) => performRequest({
  method: 'delete',
  url: `/accounts/${accountId}`
});

// Clone connection from one profile to another
const cloneConnection = (profileId, payload) => performRequest({
  method: 'post',
  url: `/profiles/${profileId}/clone-connection`,
  data: payload
});

const publishPost = (payload) => performRequest({
  method: 'post',
  url: '/posts',
  data: payload,
  timeout: 60000 // 60 seconds for post publishing (may need to process media)
});

const getPostStatus = (postId) => performRequest({
  method: 'get',
  url: `/posts/${postId}`
});

const getAnalytics = (query) => performRequest({
  method: 'get',
  url: '/analytics',
  params: query
});

// Delete profile
const deleteProfile = (profileId) => performRequest({
  method: 'delete',
  url: `/profiles/${profileId}`
});

// Reschedule post
const reschedulePost = (postId, payload) => performRequest({
  method: 'put',
  url: `/posts/${postId}`,
  data: payload
});

// Get all posts
const getPosts = (query) => performRequest({
  method: 'get',
  url: '/posts',
  params: query
});

// Get accounts for a profile from Late API
// Uses GET /v1/accounts?profileId=PROFILE_ID (as per Late docs)
const getLateProfileAccounts = (profileId) => performRequest({
  method: 'get',
  url: '/accounts',
  params: { profileId }
});

// Alternative endpoint: Get accounts by profile (if the above doesn't work)
const getAccountsByProfile = (profileId) => performRequest({
  method: 'get',
  url: `/profiles/${profileId}/accounts`
});

// Get a specific account
const getAccount = (accountId) => performRequest({
  method: 'get',
  url: `/accounts/${accountId}`
});

module.exports = {
  createProfile,
  deleteProfile,
  initiateChannelConnection,
  completeChannelConnection,
  connectBlueskyCredentials,
  selectLinkedInOrganization,
  updateAccount,
  disconnectAccount,
  cloneConnection,
  publishPost,
  reschedulePost,
  getPostStatus,
  getPosts,
  getAnalytics,
  getLateProfileAccounts,
  getAccountsByProfile,
  getAccount,
  LateApiError
};


