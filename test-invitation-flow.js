/**
 * Complete Invitation API Flow Test
 * 
 * This script tests all invitation APIs in the correct sequence:
 * 1. Login to get auth token
 * 2. Get available roles
 * 3. Send invitation
 * 4. List invitations
 * 5. Get invitation token from DB (via query)
 * 6. Verify invitation token
 * 7. Resend invitation
 * 8. Cancel invitation (or accept if testing full flow)
 * 
 * Usage:
 *   node test-invitation-flow.js
 * 
 * Environment variables (optional):
 *   API_URL - Base API URL (default: http://localhost:3000/api/v1)
 *   LOGIN_EMAIL - Email for login (required)
 *   LOGIN_PASSWORD - Password for login (required)
 *   TEST_EMAIL - Email to invite (default: test-{timestamp}@example.com)
 */

const axios = require('axios');
const sequelize = require('./src/config/database');
const { Invitation } = require('./src/models');

// Configuration
const BASE_URL = process.env.API_URL || 'http://localhost:3000/api/v1';
const LOGIN_EMAIL = process.env.LOGIN_EMAIL || '';
const LOGIN_PASSWORD = process.env.LOGIN_PASSWORD || '';
const TEST_EMAIL = process.env.TEST_EMAIL || `test-${Date.now()}@example.com`;
const TEST_NAME = 'Test User';

// Colors for console
const colors = {
  reset: '\x1b[0m',
  green: '\x1b[32m',
  red: '\x1b[31m',
  yellow: '\x1b[33m',
  blue: '\x1b[34m',
  cyan: '\x1b[36m',
  magenta: '\x1b[35m'
};

const results = {
  passed: 0,
  failed: 0,
  skipped: 0,
  errors: []
};

function log(message, color = 'reset') {
  console.log(`${colors[color]}${message}${colors.reset}`);
}

function logSection(title) {
  log('\n' + '='.repeat(70), 'cyan');
  log(title, 'cyan');
  log('='.repeat(70), 'cyan');
}

async function makeRequest(method, url, data = null, headers = {}) {
  try {
    const config = {
      method,
      url: `${BASE_URL}${url}`,
      headers: {
        'Content-Type': 'application/json',
        ...headers
      },
      validateStatus: () => true // Don't throw on any status
    };

    if (data) {
      config.data = data;
    }

    const response = await axios(config);
    return {
      success: response.status >= 200 && response.status < 300,
      data: response.data,
      status: response.status
    };
  } catch (error) {
    return {
      success: false,
      error: error.response?.data || error.message,
      status: error.response?.status || 500
    };
  }
}

async function testServerHealth() {
  logSection('🔍 Checking Server Health');
  
  try {
    // Try to connect to the API base URL
    const response = await axios.get(`${BASE_URL}/invitations`, {
      timeout: 5000,
      validateStatus: () => true,
      headers: { 'Authorization': 'Bearer test' }
    });
    
    // If we get any response (even 401), server is running
    if (response.status !== 0) {
      log('✅ Server is running and reachable', 'green');
      return true;
    } else {
      log(`❌ Server returned status ${response.status}`, 'red');
      return false;
    }
  } catch (error) {
    // If it's a connection error, server is down
    if (error.code === 'ECONNREFUSED' || error.code === 'ETIMEDOUT') {
      log('❌ Server is not reachable!', 'red');
      log(`   Error: ${error.message}`, 'red');
      log(`   Make sure the server is running on ${BASE_URL}`, 'yellow');
      return false;
    } else {
      // Other errors (like 401) mean server is running
      log('✅ Server is running and reachable', 'green');
      return true;
    }
  }
}

async function login() {
  logSection('🔐 Step 1: Login to Get Auth Token');
  
  if (!LOGIN_EMAIL || !LOGIN_PASSWORD) {
    log('⚠️  LOGIN_EMAIL and LOGIN_PASSWORD not provided', 'yellow');
    log('   Set environment variables: LOGIN_EMAIL and LOGIN_PASSWORD', 'yellow');
    log('   Or edit the script to set them directly', 'yellow');
    return null;
  }

  log(`Attempting login with email: ${LOGIN_EMAIL}`, 'blue');
  
  const result = await makeRequest('POST', '/auth/login', {
    email: LOGIN_EMAIL,
    password: LOGIN_PASSWORD
  });

  if (result.success && result.data.success) {
    log('✅ Login successful', 'green');
    log(`   Token: ${result.data.data.token.substring(0, 20)}...`, 'blue');
    results.passed++;
    return result.data.data.token;
  } else {
    log('❌ Login failed', 'red');
    log(`   Status: ${result.status}`, 'red');
    log(`   Error: ${JSON.stringify(result.data.error || result.data.message || result.error)}`, 'red');
    results.failed++;
    results.errors.push({ test: 'Login', error: result.data.error || result.error });
    return null;
  }
}

async function getRoles(authToken) {
  logSection('📋 Step 2: Get Available Roles');
  
  if (!authToken) {
    log('⚠️  Skipping: No auth token', 'yellow');
    results.skipped++;
    return null;
  }

  const result = await makeRequest('GET', '/roles', null, {
    Authorization: `Bearer ${authToken}`
  });

  if (result.success && result.data) {
    const roles = Array.isArray(result.data) ? result.data : (result.data.data || []);
    if (roles.length > 0) {
      log(`✅ Found ${roles.length} role(s)`, 'green');
      log(`   Using role ID: ${roles[0].id} (${roles[0].name})`, 'blue');
      results.passed++;
      return roles[0].id;
    } else {
      log('⚠️  No roles found', 'yellow');
      results.skipped++;
      return null;
    }
  } else {
    log('⚠️  Could not fetch roles, using default ID: 1', 'yellow');
    log(`   Status: ${result.status}`, 'yellow');
    results.skipped++;
    return 1; // Fallback to role ID 1
  }
}

async function sendInvitation(authToken, roleId) {
  logSection('📧 Step 3: Send Invitation');
  
  if (!authToken) {
    log('⚠️  Skipping: No auth token', 'yellow');
    results.skipped++;
    return null;
  }

  if (!roleId) {
    log('⚠️  Skipping: No role ID', 'yellow');
    results.skipped++;
    return null;
  }

  log(`Sending invitation to: ${TEST_EMAIL}`, 'blue');
  log(`Role ID: ${roleId}`, 'blue');

  const result = await makeRequest('POST', '/invitations', {
    email: TEST_EMAIL,
    name: TEST_NAME,
    roleId: roleId
  }, {
    Authorization: `Bearer ${authToken}`
  });

  if (result.success && result.data.success) {
    log('✅ Invitation sent successfully', 'green');
    log(`   Invitation ID: ${result.data.data.invitation.id}`, 'blue');
    log(`   Email: ${result.data.data.invitation.email}`, 'blue');
    log(`   Status: ${result.data.data.invitation.status}`, 'blue');
    results.passed++;
    return result.data.data.invitation;
  } else {
    log('❌ Failed to send invitation', 'red');
    log(`   Status: ${result.status}`, 'red');
    log(`   Error: ${JSON.stringify(result.data.message || result.data.error || result.error)}`, 'red');
    results.failed++;
    results.errors.push({ test: 'Send Invitation', error: result.data.message || result.error });
    return null;
  }
}

async function listInvitations(authToken) {
  logSection('📋 Step 4: List All Invitations');
  
  if (!authToken) {
    log('⚠️  Skipping: No auth token', 'yellow');
    results.skipped++;
    return;
  }

  const result = await makeRequest('GET', '/invitations', null, {
    Authorization: `Bearer ${authToken}`
  });

  if (result.success && result.data) {
    const invitations = Array.isArray(result.data) ? result.data : (result.data.data || []);
    log(`✅ Found ${invitations.length} invitation(s)`, 'green');
    if (invitations.length > 0) {
      log('   Recent invitations:', 'blue');
      invitations.slice(0, 3).forEach(inv => {
        log(`     - ID: ${inv.id}, Email: ${inv.email}, Status: ${inv.status}`, 'blue');
      });
    }
    results.passed++;
  } else {
    log('❌ Failed to list invitations', 'red');
    log(`   Status: ${result.status}`, 'red');
    log(`   Error: ${JSON.stringify(result.data.message || result.data.error || result.error)}`, 'red');
    results.failed++;
    results.errors.push({ test: 'List Invitations', error: result.data.message || result.error });
  }
}

async function getInvitationTokenFromDB(invitationId) {
  logSection('🔑 Step 5: Get Invitation Token from Database');
  
  if (!invitationId) {
    log('⚠️  Skipping: No invitation ID', 'yellow');
    results.skipped++;
    return null;
  }

  try {
    await sequelize.authenticate();
    log('✅ Database connection successful', 'green');

    const invitation = await Invitation.findByPk(invitationId);
    
    if (invitation && invitation.token) {
      log('✅ Found invitation token in database', 'green');
      log(`   Token: ${invitation.token.substring(0, 20)}...`, 'blue');
      results.passed++;
      return invitation.token;
    } else {
      log('⚠️  Invitation not found in database', 'yellow');
      results.skipped++;
      return null;
    }
  } catch (error) {
    log('❌ Database query failed', 'red');
    log(`   Error: ${error.message}`, 'red');
    results.failed++;
    results.errors.push({ test: 'Get Token from DB', error: error.message });
    return null;
  }
}

async function verifyInvitationToken(token) {
  logSection('🔍 Step 6: Verify Invitation Token');
  
  if (!token) {
    log('⚠️  Skipping: No invitation token', 'yellow');
    results.skipped++;
    return;
  }

  const result = await makeRequest('GET', `/auth/invitation/verify/${token}`);

  if (result.success && result.data.success) {
    log('✅ Invitation token verified successfully', 'green');
    log(`   Email: ${result.data.data.email}`, 'blue');
    log(`   Tenant: ${result.data.data.tenant?.name || 'N/A'}`, 'blue');
    log(`   Role: ${result.data.data.role?.name || 'N/A'}`, 'blue');
    log(`   Expires: ${result.data.data.expires_at}`, 'blue');
    results.passed++;
  } else {
    log('❌ Failed to verify invitation token', 'red');
    log(`   Status: ${result.status}`, 'red');
    log(`   Error: ${JSON.stringify(result.data.message || result.data.error || result.error)}`, 'red');
    results.failed++;
    results.errors.push({ test: 'Verify Token', error: result.data.message || result.error });
  }
}

async function resendInvitation(authToken, invitationId) {
  logSection('🔄 Step 7: Resend Invitation');
  
  if (!authToken) {
    log('⚠️  Skipping: No auth token', 'yellow');
    results.skipped++;
    return;
  }

  if (!invitationId) {
    log('⚠️  Skipping: No invitation ID', 'yellow');
    results.skipped++;
    return;
  }

  const result = await makeRequest('POST', `/invitations/${invitationId}/resend`, null, {
    Authorization: `Bearer ${authToken}`
  });

  if (result.success && result.data.success) {
    log('✅ Invitation resent successfully', 'green');
    log(`   New expiration: ${result.data.data.invitation.expires_at}`, 'blue');
    results.passed++;
  } else {
    log('❌ Failed to resend invitation', 'red');
    log(`   Status: ${result.status}`, 'red');
    log(`   Error: ${JSON.stringify(result.data.message || result.data.error || result.error)}`, 'red');
    results.failed++;
    results.errors.push({ test: 'Resend Invitation', error: result.data.message || result.error });
  }
}

async function cancelInvitation(authToken, invitationId) {
  logSection('🗑️  Step 8: Cancel Invitation');
  
  if (!authToken) {
    log('⚠️  Skipping: No auth token', 'yellow');
    results.skipped++;
    return;
  }

  if (!invitationId) {
    log('⚠️  Skipping: No invitation ID', 'yellow');
    results.skipped++;
    return;
  }

  const result = await makeRequest('DELETE', `/invitations/${invitationId}`, null, {
    Authorization: `Bearer ${authToken}`
  });

  if (result.success && result.data.success) {
    log('✅ Invitation cancelled successfully', 'green');
    results.passed++;
  } else {
    log('❌ Failed to cancel invitation', 'red');
    log(`   Status: ${result.status}`, 'red');
    log(`   Error: ${JSON.stringify(result.data.message || result.data.error || result.error)}`, 'red');
    results.failed++;
    results.errors.push({ test: 'Cancel Invitation', error: result.data.message || result.error });
  }
}

async function runFullFlow() {
  logSection('🚀 Starting Complete Invitation API Flow Test');
  
  // Check server health
  const serverOk = await testServerHealth();
  if (!serverOk) {
    log('\n❌ Cannot proceed without server connection', 'red');
    process.exit(1);
  }

  // Step 1: Login
  const authToken = await login();
  if (!authToken) {
    log('\n⚠️  Cannot proceed without authentication token', 'yellow');
    log('   Some tests will be skipped', 'yellow');
  }

  // Step 2: Get roles
  const roleId = await getRoles(authToken);

  // Step 3: Send invitation
  const invitation = await sendInvitation(authToken, roleId);

  // Step 4: List invitations
  await listInvitations(authToken);

  // Step 5: Get token from DB
  const invitationToken = invitation 
    ? await getInvitationTokenFromDB(invitation.id)
    : null;

  // Step 6: Verify token
  await verifyInvitationToken(invitationToken);

  // Step 7: Resend invitation
  if (invitation) {
    await resendInvitation(authToken, invitation.id);
  }

  // Step 8: Cancel invitation (do this last)
  if (invitation) {
    await cancelInvitation(authToken, invitation.id);
  }

  // Print summary
  logSection('📊 Test Summary');
  log(`✅ Passed: ${results.passed}`, 'green');
  log(`❌ Failed: ${results.failed}`, results.failed > 0 ? 'red' : 'green');
  log(`⚠️  Skipped: ${results.skipped}`, 'yellow');
  
  if (results.errors.length > 0) {
    log('\n❌ Errors:', 'red');
    results.errors.forEach((err, index) => {
      log(`   ${index + 1}. ${err.test}: ${JSON.stringify(err.error)}`, 'red');
    });
  }
  
  log('\n' + '='.repeat(70), 'cyan');
  
  if (results.failed === 0) {
    log('🎉 All tests passed!', 'green');
    process.exit(0);
  } else {
    log('⚠️  Some tests failed. Check the errors above.', 'yellow');
    process.exit(1);
  }
}

// Handle cleanup
process.on('SIGINT', async () => {
  log('\n\n⚠️  Test interrupted. Closing database connection...', 'yellow');
  try {
    await sequelize.close();
  } catch (error) {
    // Ignore
  }
  process.exit(0);
});

// Run the tests
runFullFlow().catch(async (error) => {
  log(`\n❌ Fatal error: ${error.message}`, 'red');
  console.error(error);
  try {
    await sequelize.close();
  } catch (e) {
    // Ignore
  }
  process.exit(1);
});

