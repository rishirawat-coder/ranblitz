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
  timeout: 15000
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
  try {
    const response = await lateAxiosInstance.request(options);
    return response.data;
  } catch (error) {
    const statusCode = error.response?.status || error.statusCode || 500;
    const details = error.response?.data || { message: 'Unexpected Late API error' };
    const message = details.message || error.message || 'Late API request failed';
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
  data: payload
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


