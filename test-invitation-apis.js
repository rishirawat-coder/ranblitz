/**
 * Test script for Invitation APIs
 * Run with: node test-invitation-apis.js
 * 
 * Make sure your server is running on PORT 3000 (or update BASE_URL)
 * You'll need to provide valid credentials and roleId for testing
 */

const axios = require('axios');

// Configuration
const BASE_URL = process.env.API_URL || 'http://localhost:3000/api/v1';
const TEST_EMAIL = `test-${Date.now()}@example.com`;
const TEST_NAME = 'Test User';

// You'll need to provide these values
const AUTH_TOKEN = process.env.AUTH_TOKEN || ''; // Your JWT token
const ROLE_ID = process.env.ROLE_ID || 1; // A valid role ID for your tenant

// Colors for console output
const colors = {
  reset: '\x1b[0m',
  green: '\x1b[32m',
  red: '\x1b[31m',
  yellow: '\x1b[33m',
  blue: '\x1b[34m',
  cyan: '\x1b[36m'
};

// Test results
const results = {
  passed: 0,
  failed: 0,
  errors: []
};

// Helper function to print colored messages
function log(message, color = 'reset') {
  console.log(`${colors[color]}${message}${colors.reset}`);
}

// Helper function to make API requests
async function makeRequest(method, url, data = null, headers = {}) {
  try {
    const config = {
      method,
      url: `${BASE_URL}${url}`,
      headers: {
        'Content-Type': 'application/json',
        ...headers
      }
    };

    if (data) {
      config.data = data;
    }

    const response = await axios(config);
    return { success: true, data: response.data, status: response.status };
  } catch (error) {
    return {
      success: false,
      error: error.response?.data || error.message,
      status: error.response?.status || 500
    };
  }
}

// Test functions
async function testSendInvitation() {
  log('\n📧 Testing POST /invitations - Send Invitation', 'cyan');
  
  if (!AUTH_TOKEN) {
    log('⚠️  Skipping: AUTH_TOKEN not provided', 'yellow');
    return null;
  }

  const result = await makeRequest('POST', '/invitations', {
    email: TEST_EMAIL,
    name: TEST_NAME,
    roleId: ROLE_ID
  }, {
    Authorization: `Bearer ${AUTH_TOKEN}`
  });

  if (result.success && result.status === 201) {
    log('✅ PASS: Invitation sent successfully', 'green');
    log(`   Invitation ID: ${result.data.data?.invitation?.id}`, 'blue');
    log(`   Email: ${result.data.data?.invitation?.email}`, 'blue');
    results.passed++;
    return result.data.data?.invitation;
  } else {
    log('❌ FAIL: Failed to send invitation', 'red');
    log(`   Status: ${result.status}`, 'red');
    log(`   Error: ${JSON.stringify(result.error)}`, 'red');
    results.failed++;
    results.errors.push({ test: 'Send Invitation', error: result.error });
    return null;
  }
}

async function testListInvitations() {
  log('\n📋 Testing GET /invitations - List Invitations', 'cyan');
  
  if (!AUTH_TOKEN) {
    log('⚠️  Skipping: AUTH_TOKEN not provided', 'yellow');
    return;
  }

  const result = await makeRequest('GET', '/invitations', null, {
    Authorization: `Bearer ${AUTH_TOKEN}`
  });

  if (result.success && result.status === 200) {
    log('✅ PASS: Invitations listed successfully', 'green');
    log(`   Count: ${Array.isArray(result.data) ? result.data.length : 'N/A'}`, 'blue');
    results.passed++;
  } else {
    log('❌ FAIL: Failed to list invitations', 'red');
    log(`   Status: ${result.status}`, 'red');
    log(`   Error: ${JSON.stringify(result.error)}`, 'red');
    results.failed++;
    results.errors.push({ test: 'List Invitations', error: result.error });
  }
}

async function testResendInvitation(invitationId) {
  log('\n🔄 Testing POST /invitations/:id/resend - Resend Invitation', 'cyan');
  
  if (!AUTH_TOKEN) {
    log('⚠️  Skipping: AUTH_TOKEN not provided', 'yellow');
    return;
  }

  if (!invitationId) {
    log('⚠️  Skipping: No invitation ID available', 'yellow');
    return;
  }

  const result = await makeRequest('POST', `/invitations/${invitationId}/resend`, null, {
    Authorization: `Bearer ${AUTH_TOKEN}`
  });

  if (result.success && result.status === 200) {
    log('✅ PASS: Invitation resent successfully', 'green');
    results.passed++;
  } else {
    log('❌ FAIL: Failed to resend invitation', 'red');
    log(`   Status: ${result.status}`, 'red');
    log(`   Error: ${JSON.stringify(result.error)}`, 'red');
    results.failed++;
    results.errors.push({ test: 'Resend Invitation', error: result.error });
  }
}

async function testVerifyInvitationToken(token) {
  log('\n🔍 Testing GET /auth/invitation/verify/:token - Verify Invitation Token', 'cyan');
  
  if (!token) {
    log('⚠️  Skipping: No invitation token available', 'yellow');
    return;
  }

  const result = await makeRequest('GET', `/auth/invitation/verify/${token}`);

  if (result.success && result.status === 200) {
    log('✅ PASS: Invitation token verified successfully', 'green');
    log(`   Email: ${result.data.data?.email}`, 'blue');
    log(`   Status: ${result.data.data?.expires_at ? 'Valid' : 'N/A'}`, 'blue');
    results.passed++;
  } else {
    log('❌ FAIL: Failed to verify invitation token', 'red');
    log(`   Status: ${result.status}`, 'red');
    log(`   Error: ${JSON.stringify(result.error)}`, 'red');
    results.failed++;
    results.errors.push({ test: 'Verify Invitation Token', error: result.error });
  }
}

async function testCancelInvitation(invitationId) {
  log('\n🗑️  Testing DELETE /invitations/:id - Cancel Invitation', 'cyan');
  
  if (!AUTH_TOKEN) {
    log('⚠️  Skipping: AUTH_TOKEN not provided', 'yellow');
    return;
  }

  if (!invitationId) {
    log('⚠️  Skipping: No invitation ID available', 'yellow');
    return;
  }

  const result = await makeRequest('DELETE', `/invitations/${invitationId}`, null, {
    Authorization: `Bearer ${AUTH_TOKEN}`
  });

  if (result.success && result.status === 200) {
    log('✅ PASS: Invitation cancelled successfully', 'green');
    results.passed++;
  } else {
    log('❌ FAIL: Failed to cancel invitation', 'red');
    log(`   Status: ${result.status}`, 'red');
    log(`   Error: ${JSON.stringify(result.error)}`, 'red');
    results.failed++;
    results.errors.push({ test: 'Cancel Invitation', error: result.error });
  }
}

// Main test runner
async function runTests() {
  log('\n🚀 Starting Invitation API Tests', 'cyan');
  log('='.repeat(60), 'cyan');
  
  // Check if server is reachable
  try {
    await axios.get(`${BASE_URL.replace('/api/v1', '')}/health`);
    log('✅ Server is reachable', 'green');
  } catch (error) {
    log('❌ Server is not reachable. Make sure the server is running!', 'red');
    log(`   URL: ${BASE_URL}`, 'red');
    process.exit(1);
  }

  let invitation = null;
  let invitationToken = null;

  // Test 1: Send Invitation
  invitation = await testSendInvitation();
  
  // If invitation was created, get the token from database
  // Note: In a real scenario, you'd query the DB or get it from the response
  // For now, we'll skip token verification if we can't get it
  
  // Test 2: List Invitations
  await testListInvitations();

  // Test 3: Resend Invitation (if we have an invitation)
  if (invitation?.id) {
    await testResendInvitation(invitation.id);
  }

  // Test 4: Verify Invitation Token
  // Note: You'll need to get the token from the database
  // This is a placeholder - you'd need to query the DB to get the actual token
  if (invitationToken) {
    await testVerifyInvitationToken(invitationToken);
  } else {
    log('\n⚠️  Skipping token verification - token not available', 'yellow');
    log('   To test this, query the database: SELECT token FROM invitations WHERE id = ?', 'yellow');
  }

  // Test 5: Cancel Invitation (do this last)
  if (invitation?.id) {
    await testCancelInvitation(invitation.id);
  }

  // Print summary
  log('\n' + '='.repeat(60), 'cyan');
  log('📊 Test Summary', 'cyan');
  log('='.repeat(60), 'cyan');
  log(`✅ Passed: ${results.passed}`, 'green');
  log(`❌ Failed: ${results.failed}`, results.failed > 0 ? 'red' : 'green');
  
  if (results.errors.length > 0) {
    log('\n❌ Errors:', 'red');
    results.errors.forEach((err, index) => {
      log(`   ${index + 1}. ${err.test}: ${JSON.stringify(err.error)}`, 'red');
    });
  }
  
  log('\n' + '='.repeat(60), 'cyan');
  
  if (results.failed === 0) {
    log('🎉 All tests passed!', 'green');
    process.exit(0);
  } else {
    log('⚠️  Some tests failed. Check the errors above.', 'yellow');
    process.exit(1);
  }
}

// Run tests
runTests().catch(error => {
  log(`\n❌ Fatal error: ${error.message}`, 'red');
  console.error(error);
  process.exit(1);
});

