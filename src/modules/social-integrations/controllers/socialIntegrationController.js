const {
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
} = require('../services/lateApiService');
const { LateProfile, LateAccount, LatePost, LateAnalytics, User, Post, PostAttachment, PlanUsage, Subscription } = require('../../../models');
const { Op } = require('sequelize');
const { getCurrentUTC } = require('../../../utils/dateUtils');
const { POST_STATUSES } = require('../../posts/constants');

const handleLateApiError = (res, error) => {
  if (error instanceof LateApiError) {
    return res.status(error.statusCode || 500).json({
      success: false,
      message: error.message,
      details: error.details
    });
  }

  console.error('Unhandled social integration error:', error);
  return res.status(500).json({
    success: false,
    message: 'Internal server error'
  });
};

const resolveLateProfileId = (payload) => {
  const possibleProfiles = [
    payload,
    payload?.profile,
    payload?.data,
    payload?.data?.profile,
    payload?.data?.data,
    payload?.data?.data?.profile
  ];

  for (const candidate of possibleProfiles) {
    if (!candidate) continue;
    if (candidate._id) return candidate._id;
    if (candidate.id) return candidate.id;
    if (candidate.profileId) return candidate.profileId;
  }

  return null;
};

/**
 * Extract access_token, refresh_token, and profile_picture from Late API response
 * Handles various response structures from Late API
 */
const extractAccountTokensAndPicture = (accountData, payload = null) => {
  // Try multiple possible locations for tokens and profile picture
  const sources = [
    accountData,
    payload?.account,
    payload?.connection,
    payload?.data?.account,
    payload?.data?.connection,
    payload
  ].filter(Boolean);

  let accessToken = null;
  let refreshToken = null;
  let profilePicture = null;

  for (const source of sources) {
    if (!source) continue;

    // Access token
    if (!accessToken) {
      accessToken = source.access_token || source.accessToken || source.token || null;
    }

    // Refresh token
    if (!refreshToken) {
      refreshToken = source.refresh_token || source.refreshToken || null;
    }

    // Profile picture
    if (!profilePicture) {
      profilePicture = 
        source.profile_picture || 
        source.profilePicture || 
        source.avatar || 
        source.avatar_url || 
        source.profileImage || 
        source.profile_image_url ||
        source.picture ||
        null;
    }

    // If we found all three, break early
    if (accessToken && refreshToken && profilePicture) break;
  }

  return {
    access_token: accessToken,
    refresh_token: refreshToken,
    profile_picture: profilePicture
  };
};

/**
 * Helper function to check if usage should be reset
 */
function shouldResetUsage(resetDate, billingCycle, startDate) {
  if (!resetDate) return true;
  if (!billingCycle || !startDate) return false;

  const now = getCurrentUTC();
  const reset = new Date(resetDate);
  const start = new Date(startDate);

  if (billingCycle === 'Monthly') {
    const monthsDiff = (now.getFullYear() - reset.getFullYear()) * 12 + 
                       (now.getMonth() - reset.getMonth());
    return monthsDiff >= 1;
  } else if (billingCycle === 'Yearly') {
    const yearsDiff = now.getFullYear() - reset.getFullYear();
    return yearsDiff >= 1;
  }

  return false;
}

/**
 * Increment social account usage count
 */
const incrementSocialAccountUsage = async (tenantId) => {
  try {
    console.log(`[Usage] Attempting to increment social account usage for tenant ${tenantId}`);
    
    // Get active subscription
    const subscription = await Subscription.findOne({
      where: {
        tenant_id: tenantId,
        status: { [Op.in]: ['Active', 'Trial'] }
      }
    });

    if (!subscription) {
      console.warn(`[Usage] No active subscription found for tenant ${tenantId}, skipping usage increment`);
      return;
    }

    console.log(`[Usage] Found subscription for tenant ${tenantId}, subscription ID: ${subscription.id}`);

    // Get or create usage record
    let usage = await PlanUsage.findOne({
      where: { tenant_id: tenantId },
      order: [['reset_date', 'DESC']]
    });

    const now = getCurrentUTC();

    if (!usage) {
      usage = await PlanUsage.create({
        tenant_id: tenantId,
        posts_used: '',
        social_accounts_used: 1,
        storage_used_mb: 0,
        no_of_tenant: 0,
        reset_date: now
      });
      console.log(`[Usage] ✓ Created new usage record for tenant ${tenantId}, social_accounts_used: 1`);
    } else {
      // Check if we need to reset usage
      const resetNeeded = shouldResetUsage(
        usage.reset_date,
        subscription.billing_cycle,
        subscription.start_date
      );

      if (resetNeeded) {
        usage = await PlanUsage.create({
          tenant_id: tenantId,
          posts_used: '',
          social_accounts_used: 1,
          storage_used_mb: usage.storage_used_mb || 0,
          no_of_tenant: usage.no_of_tenant || 0,
          reset_date: now
        });
        console.log(`[Usage] ✓ Reset usage for tenant ${tenantId}, social_accounts_used: 1`);
      } else {
        // Increment usage
        const oldCount = usage.social_accounts_used;
        const newCount = oldCount + 1;
        await usage.update({
          social_accounts_used: newCount
        });
        console.log(`[Usage] ✓ Incremented social_accounts_used for tenant ${tenantId}: ${oldCount} -> ${newCount}`);
      }
    }
  } catch (error) {
    console.error('[Usage] ✗ Error incrementing social account usage:', error);
    console.error('[Usage] Error stack:', error.stack);
    // Don't throw - usage tracking shouldn't break account creation
  }
};

const createLateProfile = async (req, res) => {
  try {
    const tenantId = req.tenant?.id || req.user?.tenant_id;
    if (!tenantId) {
      return res.status(400).json({
        success: false,
        message: 'Tenant ID is required'
      });
    }

    // Create profile in Late API
    const payload = await createProfile(req.body);
    
    // Extract Late profile ID from response
    const lateProfileId = resolveLateProfileId(payload);
    
    if (!lateProfileId) {
      console.warn('Late API response missing profile ID:', payload);
      // Still return success but log warning
      return res.status(201).json({
        success: true,
        message: 'Late profile created successfully (not stored locally)',
        data: payload
      });
    }

    // Store profile in our database
    const [profile, created] = await LateProfile.findOrCreate({
      where: {
        late_profile_id: lateProfileId,
        tenant_id: tenantId
      },
      defaults: {
        tenant_id: tenantId,
        late_profile_id: lateProfileId,
        name: req.body.name || payload.name || 'Untitled Profile',
        timezone: req.body.timezone || payload.timezone || null,
        metadata: payload,
        is_active: true
      }
    });

    if (!created) {
      // Update existing profile
      await profile.update({
        name: req.body.name || payload.name || profile.name,
        timezone: req.body.timezone || payload.timezone || profile.timezone,
        metadata: payload,
        is_active: true
      });
    }

    return res.status(201).json({
      success: true,
      message: 'Late profile created successfully',
      data: {
        ...payload,
        localProfileId: profile.id,
        lateProfileId: profile.late_profile_id
      }
    });
  } catch (error) {
    console.error('Error creating late profile:', error);
    return handleLateApiError(res, error);
  }
};

// Initiate OAuth connection (GET)
const initiateChannelConnectionHandler = async (req, res) => {
  try {
    const { platform } = req.params;
    const queryParams = {
      profileId: req.query.profileId,
      redirect_url: req.query.redirect_url,
      headless: req.query.headless
    };
    
    // Remove undefined values
    Object.keys(queryParams).forEach(key => 
      queryParams[key] === undefined && delete queryParams[key]
    );
    
    const payload = await initiateChannelConnection(platform, queryParams);
    return res.status(200).json({
      success: true,
      message: 'OAuth connection initiated',
      data: payload
    });
  } catch (error) {
    console.error('Error initiating channel connection:', error);
    return handleLateApiError(res, error);
  }
};

// Handle OAuth callback/redirect (GET) - Late redirects here after OAuth
const handleChannelConnectionCallback = async (req, res) => {
  try {
    const { platform } = req.params;
    const { profileId, connected, username, accountId } = req.query;

    if (!connected || !profileId) {
      return res.status(400).json({
        success: false,
        message: 'Invalid callback - required parameters missing',
        receivedParams: req.query
      });
    }

    const platformKey = (connected || platform || '').toLowerCase();

    let profileRecord = await LateProfile.findOne({
      where: { late_profile_id: profileId }
    });

    if (!profileRecord && !Number.isNaN(Number(profileId))) {
      profileRecord = await LateProfile.findOne({
        where: { id: Number(profileId) }
      });
    }

    if (!profileRecord) {
      return res.status(404).json({
        success: false,
        message: 'Profile not found. Please create the profile first.',
        profileId
      });
    }

    const tenantId = req.tenant?.id || req.user?.tenant_id || profileRecord.tenant_id;
    if (!tenantId) {
      return res.status(400).json({
        success: false,
        message: 'Tenant ID could not be determined for this profile.'
      });
    }

    const lateProfileId = profileRecord.late_profile_id;
    let lateAccountId = accountId || null;
    let accountData = null;

    console.log(`[OAuth Callback] Processing callback for profile: ${lateProfileId}, platform: ${platformKey}, username: ${username || 'N/A'}, accountId: ${accountId || 'N/A'}`);

    const normalizeAccountPayload = (payload) => {
      if (!payload) return null;
      return payload.account || payload.data || payload;
    };

    if (lateAccountId) {
      try {
        console.log(`[OAuth Callback] Account ID provided in callback, fetching account details from Late API...`);
        accountData = normalizeAccountPayload(await getAccount(lateAccountId));
        console.log(`[OAuth Callback] Successfully fetched account by ID: ${lateAccountId}`);
      } catch (lateError) {
        console.error('[OAuth Callback] Error fetching Late account by ID:', lateError.message || lateError);
      }
    }

    if (!lateAccountId) {
      try {
        console.log(`[OAuth Callback] No account ID in callback, fetching all accounts for profile ${lateProfileId}...`);
        
        let accountsResponse = null;
        try {
          // Try primary endpoint: GET /v1/accounts?profileId=PROFILE_ID
          accountsResponse = await getLateProfileAccounts(lateProfileId);
          console.log(`[OAuth Callback] Successfully fetched accounts using primary endpoint`);
        } catch (primaryError) {
          console.warn(`[OAuth Callback] Primary endpoint failed, trying alternative endpoint...`);
          console.warn(`[OAuth Callback] Primary error:`, primaryError.message);
          try {
            // Fallback to alternative endpoint: GET /v1/profiles/{profileId}/accounts
            accountsResponse = await getAccountsByProfile(lateProfileId);
            console.log(`[OAuth Callback] Successfully fetched accounts using alternative endpoint`);
          } catch (fallbackError) {
            console.error('[OAuth Callback] Both endpoints failed:', fallbackError.message || fallbackError);
            throw fallbackError;
          }
        }
        
        console.log(`[OAuth Callback] Received accounts response:`, JSON.stringify(accountsResponse, null, 2));
        
        const rawAccounts =
          accountsResponse?.accounts ??
          accountsResponse?.data?.accounts ??
          accountsResponse?.data ??
          accountsResponse ??
          [];

        const accountsArray = Array.isArray(rawAccounts)
          ? rawAccounts
          : rawAccounts.accounts
          ? rawAccounts.accounts
          : [];

        console.log(`[OAuth Callback] Found ${accountsArray.length} account(s) for profile. Searching for match...`);
        console.log(`[OAuth Callback] Looking for: platform="${platformKey}", username="${username || 'any'}"`);

        // Improved account matching with case-insensitive username matching
        const matchingAccount =
          accountsArray.find((acc) => {
            const accPlatform = (acc.platform || acc.platformName || '').toLowerCase();
            const accUsername = (acc.username || acc.handle || acc.name || '').toLowerCase();
            const searchUsername = (username || '').toLowerCase();
            
            const platformMatches = accPlatform === platformKey;
            const usernameMatches = !username || accUsername === searchUsername;
            
            console.log(`[OAuth Callback] Checking account: platform="${accPlatform}", username="${acc.username || acc.handle || acc.name}" - platformMatch: ${platformMatches}, usernameMatch: ${usernameMatches}`);
            
            return platformMatches && usernameMatches;
          }) || accountsArray[accountsArray.length - 1];

        if (matchingAccount) {
          lateAccountId =
            matchingAccount._id || matchingAccount.id || matchingAccount.accountId || matchingAccount.account_id;
          accountData = matchingAccount;
          console.log(`[OAuth Callback] ✓ Found matching account! ID: ${lateAccountId}, Platform: ${matchingAccount.platform}, Username: ${matchingAccount.username || matchingAccount.handle || matchingAccount.name}`);
        } else {
          console.warn(`[OAuth Callback] ⚠ No exact match found. Using last account in list (if available).`);
        }
      } catch (lateError) {
        console.error('[OAuth Callback] Error fetching Late profile accounts:', lateError.message || lateError);
        console.error('[OAuth Callback] Full error:', lateError);
      }
    }

    if (!lateAccountId) {
      console.error(`[OAuth Callback] ✗ Failed to determine account ID from callback`);
      console.error(`[OAuth Callback] Callback parameters:`, req.query);
      return res.status(400).json({
        success: false,
        message: 'Account ID could not be determined from Late callback. Please check the server logs for details.',
        details: {
          profileId,
          platform: platformKey,
          username,
          receivedParams: req.query
        }
      });
    }

    const resolvedAccountData = accountData || {};
    const resolvedUsername =
      resolvedAccountData.username || resolvedAccountData.handle || resolvedAccountData.name || username || null;
    const resolvedDisplayName =
      resolvedAccountData.displayName ||
      resolvedAccountData.name ||
      resolvedAccountData.username ||
      resolvedAccountData.handle ||
      resolvedUsername;
    const resolvedAccountType = resolvedAccountData.accountType || resolvedAccountData.type || null;

    // Extract tokens and profile picture
    const tokensAndPicture = extractAccountTokensAndPicture(resolvedAccountData, accountData);

    console.log(`[OAuth Callback] Storing account in database...`);
    console.log(`[OAuth Callback] Account details:`, {
      lateAccountId,
      platform: platformKey,
      username: resolvedUsername,
      displayName: resolvedDisplayName,
      accountType: resolvedAccountType,
      hasAccessToken: !!tokensAndPicture.access_token,
      hasRefreshToken: !!tokensAndPicture.refresh_token,
      hasProfilePicture: !!tokensAndPicture.profile_picture
    });

    const [accountRecord, created] = await LateAccount.findOrCreate({
      where: {
        late_account_id: lateAccountId,
        tenant_id: tenantId
      },
      defaults: {
        tenant_id: tenantId,
        late_profile_id: lateProfileId,
        late_account_id: lateAccountId,
        platform: platformKey,
        username: resolvedUsername,
        display_name: resolvedDisplayName,
        account_type: resolvedAccountType,
        access_token: tokensAndPicture.access_token,
        refresh_token: tokensAndPicture.refresh_token,
        profile_picture: tokensAndPicture.profile_picture,
        metadata: {
          ...resolvedAccountData,
          connected_via: 'oauth_redirect',
          redirect_params: req.query
        },
        is_active: true
      }
    });

    if (!created) {
      console.log(`[OAuth Callback] Account already exists (ID: ${accountRecord.id}), updating...`);
      await accountRecord.update({
        late_profile_id: lateProfileId,
        platform: platformKey,
        username: resolvedUsername || accountRecord.username,
        display_name: resolvedDisplayName || accountRecord.display_name,
        account_type: resolvedAccountType || accountRecord.account_type,
        access_token: tokensAndPicture.access_token || accountRecord.access_token,
        refresh_token: tokensAndPicture.refresh_token || accountRecord.refresh_token,
        profile_picture: tokensAndPicture.profile_picture || accountRecord.profile_picture,
        metadata: {
          ...(resolvedAccountData || accountRecord.metadata || {}),
          connected_via: 'oauth_redirect',
          redirect_params: req.query
        },
        is_active: true
      });
      console.log(`[OAuth Callback] ✓ Account updated successfully`);
    } else {
      console.log(`[OAuth Callback] ✓ New account created in database (ID: ${accountRecord.id})`);
      
      // Increment social account usage count when channel is successfully connected
      await incrementSocialAccountUsage(tenantId);
    }

    console.log(`[OAuth Callback] ✅ Callback processing complete!`);
    console.log(`[OAuth Callback] Final result:`, {
      accountId: lateAccountId,
      localAccountId: accountRecord.id,
      platform: platformKey,
      username: resolvedUsername
    });

    return res.status(200).json({
      success: true,
      message: 'Channel connected successfully',
      data: {
        platform: platformKey,
        profileId: lateProfileId,
        localProfileId: profileRecord.id,
        accountId: lateAccountId,
        localAccountId: accountRecord.id,
        username: resolvedUsername,
        accountData: resolvedAccountData
      }
    });
  } catch (error) {
    console.error('Error handling connection callback:', error);
    return handleLateApiError(res, error);
  }
};

// Complete OAuth token exchange (POST) - Only for server-side OAuth flows
const completeChannelConnectionHandler = async (req, res) => {
  try {
    const tenantId = req.tenant?.id || req.user?.tenant_id;
    const { platform } = req.params;
    const { profileId } = req.body;
    
    // Only use this if code/state are provided (server-side OAuth)
    if (!req.body.code) {
      return res.status(400).json({
        success: false,
        message: 'For direct OAuth redirect flow, use GET /connect/:platform with redirect_url. This endpoint is for server-side OAuth flows with code/state.'
      });
    }
    
    // Complete connection in Late API
    const payload = await completeChannelConnection(platform, req.body);
    
    // Extract account information from response
    const accountData = payload.account || payload.connection || payload.data?.account || payload.data?.connection;
    const lateAccountId = accountData?._id || accountData?.id || accountData?.accountId;
    
    if (tenantId && lateAccountId && profileId) {
      try {
        // Extract tokens and profile picture
        const tokensAndPicture = extractAccountTokensAndPicture(accountData, payload);

        // Store account in our database
        const [accountRecord, created] = await LateAccount.findOrCreate({
          where: {
            late_account_id: lateAccountId,
            tenant_id: tenantId
          },
          defaults: {
            tenant_id: tenantId,
            late_profile_id: profileId,
            late_account_id: lateAccountId,
            platform: platform.toLowerCase(),
            username: accountData?.username || accountData?.handle || null,
            display_name: accountData?.displayName || accountData?.name || null,
            account_type: accountData?.accountType || accountData?.type || null,
            access_token: tokensAndPicture.access_token,
            refresh_token: tokensAndPicture.refresh_token,
            profile_picture: tokensAndPicture.profile_picture,
            metadata: accountData || payload,
            is_active: true
          }
        });

        if (!created) {
          await accountRecord.update({
            access_token: tokensAndPicture.access_token || accountRecord.access_token,
            refresh_token: tokensAndPicture.refresh_token || accountRecord.refresh_token,
            profile_picture: tokensAndPicture.profile_picture || accountRecord.profile_picture,
            username: accountData?.username || accountData?.handle || accountRecord.username,
            display_name: accountData?.displayName || accountData?.name || accountRecord.display_name,
            account_type: accountData?.accountType || accountData?.type || accountRecord.account_type,
            metadata: accountData || payload || accountRecord.metadata,
            is_active: true
          });
        }
      } catch (dbError) {
        // Log but don't fail the request if DB save fails
        console.error('Error saving account to database:', dbError);
      }
    }

    return res.status(200).json({
      success: true,
      message: 'Channel connected successfully',
      data: payload
    });
  } catch (error) {
    console.error('Error completing channel connection:', error);
    return handleLateApiError(res, error);
  }
};

// Connect Bluesky with credentials
const connectBluesky = async (req, res) => {
  try {
    const tenantId = req.tenant?.id || req.user?.tenant_id;
    const payload = await connectBlueskyCredentials(req.body);
    
    // Extract account information
    const accountData = payload.account || payload.connection || payload.data?.account || payload.data?.connection;
    const lateAccountId = accountData?._id || accountData?.id || accountData?.accountId;
    const profileId = req.body.profileId || payload.profileId;

    if (tenantId && lateAccountId && profileId) {
      try {
        // Extract tokens and profile picture
        const tokensAndPicture = extractAccountTokensAndPicture(accountData, payload);

        // Store account in our database
        const [accountRecord, created] = await LateAccount.findOrCreate({
          where: {
            late_account_id: lateAccountId,
            tenant_id: tenantId
          },
          defaults: {
            tenant_id: tenantId,
            late_profile_id: profileId,
            late_account_id: lateAccountId,
            platform: 'bluesky',
            username: accountData?.username || accountData?.handle || accountData?.identifier || null,
            display_name: accountData?.displayName || accountData?.name || null,
            account_type: accountData?.accountType || accountData?.type || null,
            access_token: tokensAndPicture.access_token,
            refresh_token: tokensAndPicture.refresh_token,
            profile_picture: tokensAndPicture.profile_picture,
            metadata: accountData || payload,
            is_active: true
          }
        });

        if (!created) {
          await accountRecord.update({
            access_token: tokensAndPicture.access_token || accountRecord.access_token,
            refresh_token: tokensAndPicture.refresh_token || accountRecord.refresh_token,
            profile_picture: tokensAndPicture.profile_picture || accountRecord.profile_picture,
            username: accountData?.username || accountData?.handle || accountData?.identifier || accountRecord.username,
            display_name: accountData?.displayName || accountData?.name || accountRecord.display_name,
            account_type: accountData?.accountType || accountData?.type || accountRecord.account_type,
            metadata: accountData || payload || accountRecord.metadata,
            is_active: true
          });
        }
      } catch (dbError) {
        console.error('Error saving Bluesky account to database:', dbError);
      }
    }

    return res.status(200).json({
      success: true,
      message: 'Bluesky account connected successfully',
      data: payload
    });
  } catch (error) {
    console.error('Error connecting Bluesky:', error);
    return handleLateApiError(res, error);
  }
};

// Select LinkedIn organization
const selectLinkedInOrg = async (req, res) => {
  try {
    const tenantId = req.tenant?.id || req.user?.tenant_id;
    const { profileId } = req.body;
    const payload = await selectLinkedInOrganization(req.body);
    
    // Extract account information
    const accountData = payload.account || payload.connection || payload.data?.account || payload.data?.connection;
    const lateAccountId = accountData?._id || accountData?.id || accountData?.accountId;

    if (tenantId && lateAccountId && profileId) {
      try {
        // Extract tokens and profile picture
        const tokensAndPicture = extractAccountTokensAndPicture(accountData, payload);

        const [accountRecord, created] = await LateAccount.findOrCreate({
          where: {
            late_account_id: lateAccountId,
            tenant_id: tenantId
          },
          defaults: {
            tenant_id: tenantId,
            late_profile_id: profileId,
            late_account_id: lateAccountId,
            platform: 'linkedin',
            username: accountData?.username || accountData?.handle || null,
            display_name: accountData?.displayName || accountData?.name || accountData?.selectedOrganization?.name || null,
            account_type: req.body.accountType || 'organization',
            access_token: tokensAndPicture.access_token,
            refresh_token: tokensAndPicture.refresh_token,
            profile_picture: tokensAndPicture.profile_picture,
            metadata: {
              ...(accountData || payload),
              selectedOrganization: req.body.selectedOrganization
            },
            is_active: true
          }
        });

        if (!created) {
          await accountRecord.update({
            access_token: tokensAndPicture.access_token || accountRecord.access_token,
            refresh_token: tokensAndPicture.refresh_token || accountRecord.refresh_token,
            profile_picture: tokensAndPicture.profile_picture || accountRecord.profile_picture,
            username: accountData?.username || accountData?.handle || accountRecord.username,
            display_name: accountData?.displayName || accountData?.name || accountData?.selectedOrganization?.name || accountRecord.display_name,
            account_type: req.body.accountType || accountRecord.account_type,
            metadata: {
              ...(accountData || payload || accountRecord.metadata || {}),
              selectedOrganization: req.body.selectedOrganization
            },
            is_active: true
          });
        }
      } catch (dbError) {
        console.error('Error saving LinkedIn account to database:', dbError);
      }
    }

    return res.status(200).json({
      success: true,
      message: 'LinkedIn organization selected successfully',
      data: payload
    });
  } catch (error) {
    console.error('Error selecting LinkedIn organization:', error);
    return handleLateApiError(res, error);
  }
};

// Update account metadata
const updateAccountMetadata = async (req, res) => {
  try {
    const tenantId = req.tenant?.id || req.user?.tenant_id;
    const { accountId } = req.params;

    // Find account in our database (try local ID first, then Late ID)
    let account = null;
    if (accountId && !isNaN(accountId)) {
      account = await LateAccount.findOne({
        where: {
          id: parseInt(accountId),
          tenant_id: tenantId
        }
      });
    }

    if (!account) {
      account = await LateAccount.findOne({
        where: {
          late_account_id: accountId,
          tenant_id: tenantId
        }
      });
    }

    if (!account) {
      return res.status(404).json({
        success: false,
        message: 'Account not found'
      });
    }

    // Update in Late API
    const payload = await updateAccount(account.late_account_id, req.body);

    // Update in our database
    const updateData = {};
    if (req.body.username !== undefined) updateData.username = req.body.username;
    if (req.body.displayName !== undefined) updateData.display_name = req.body.displayName;

    if (Object.keys(updateData).length > 0) {
      await account.update(updateData);
    }

    return res.status(200).json({
      success: true,
      message: 'Account updated successfully',
      data: {
        ...payload,
        localAccount: account
      }
    });
  } catch (error) {
    console.error('Error updating account:', error);
    return handleLateApiError(res, error);
  }
};

// Disconnect account
const disconnectAccountHandler = async (req, res) => {
  try {
    const tenantId = req.tenant?.id || req.user?.tenant_id;
    const { accountId } = req.params;

    // Find account in our database (try local ID first, then Late ID)
    let account = null;
    if (accountId && !isNaN(accountId)) {
      account = await LateAccount.findOne({
        where: {
          id: parseInt(accountId),
          tenant_id: tenantId
        }
      });
    }

    if (!account) {
      account = await LateAccount.findOne({
        where: {
          late_account_id: accountId,
          tenant_id: tenantId
        }
      });
    }

    if (!account) {
      return res.status(404).json({
        success: false,
        message: 'Account not found'
      });
    }

    // Disconnect from Late API
    try {
      await disconnectAccount(account.late_account_id);
    } catch (lateError) {
      // If Late API fails, still update our DB
      console.error('Error disconnecting from Late API:', lateError);
    }

    // Mark as inactive in our database (soft delete)
    await account.update({ is_active: false });

    return res.status(200).json({
      success: true,
      message: 'Account disconnected successfully'
    });
  } catch (error) {
    console.error('Error disconnecting account:', error);
    return handleLateApiError(res, error);
  }
};

// Clone connection from one profile to another
const cloneChannelConnection = async (req, res) => {
  try {
    const tenantId = req.tenant?.id || req.user?.tenant_id;
    const { profileId } = req.params;
    const { sourceAccountId } = req.body;

    // Find source account in our database
    const sourceAccount = await LateAccount.findOne({
      where: {
        late_account_id: sourceAccountId,
        tenant_id: tenantId
      }
    });

    if (!sourceAccount) {
      return res.status(404).json({
        success: false,
        message: 'Source account not found'
      });
    }

    // Get target profile
    const targetProfile = await LateProfile.findOne({
      where: {
        id: profileId,
        tenant_id: tenantId
      }
    });

    if (!targetProfile) {
      return res.status(404).json({
        success: false,
        message: 'Target profile not found'
      });
    }

    // Clone connection in Late API
    const payload = await cloneConnection(targetProfile.late_profile_id, req.body);
    
    // Extract new account information
    const accountData = payload.connection || payload.account || payload.data?.connection || payload.data?.account;
    const newLateAccountId = accountData?._id || accountData?.id || accountData?.accountId;

    if (newLateAccountId) {
      try {
        // Extract tokens and profile picture
        const tokensAndPicture = extractAccountTokensAndPicture(accountData, payload);

        const [accountRecord, created] = await LateAccount.findOrCreate({
          where: {
            late_account_id: newLateAccountId,
            tenant_id: tenantId
          },
          defaults: {
            tenant_id: tenantId,
            late_profile_id: targetProfile.late_profile_id,
            late_account_id: newLateAccountId,
            platform: sourceAccount.platform,
            username: accountData?.username || sourceAccount.username,
            display_name: accountData?.displayName || accountData?.name || sourceAccount.display_name,
            account_type: req.body.targetAccountType || sourceAccount.account_type,
            access_token: tokensAndPicture.access_token || sourceAccount.access_token,
            refresh_token: tokensAndPicture.refresh_token || sourceAccount.refresh_token,
            profile_picture: tokensAndPicture.profile_picture || sourceAccount.profile_picture,
            metadata: {
              ...(accountData || payload),
              clonedFrom: sourceAccount.late_account_id
            },
            is_active: true
          }
        });

        if (!created) {
          await accountRecord.update({
            access_token: tokensAndPicture.access_token || sourceAccount.access_token || accountRecord.access_token,
            refresh_token: tokensAndPicture.refresh_token || sourceAccount.refresh_token || accountRecord.refresh_token,
            profile_picture: tokensAndPicture.profile_picture || sourceAccount.profile_picture || accountRecord.profile_picture,
            username: accountData?.username || sourceAccount.username || accountRecord.username,
            display_name: accountData?.displayName || accountData?.name || sourceAccount.display_name || accountRecord.display_name,
            account_type: req.body.targetAccountType || sourceAccount.account_type || accountRecord.account_type,
            metadata: {
              ...(accountData || payload || accountRecord.metadata || {}),
              clonedFrom: sourceAccount.late_account_id
            },
            is_active: true
          });
        }
      } catch (dbError) {
        console.error('Error saving cloned account to database:', dbError);
      }
    }

    return res.status(200).json({
      success: true,
      message: 'Connection cloned successfully',
      data: payload
    });
  } catch (error) {
    console.error('Error cloning connection:', error);
    return handleLateApiError(res, error);
  }
};

const publishLatePost = async (req, res) => {
  try {
    const tenantId = req.tenant?.id || req.user?.tenant_id;
    const userId = req.user?.id;
    const { postId } = req.body;
    
    if (!tenantId) {
      return res.status(400).json({
        success: false,
        message: 'Tenant ID is required'
      });
    }

    if (!postId) {
      return res.status(400).json({
        success: false,
        message: 'postId is required. Create the post first using /posts endpoint, then schedule it here.'
      });
    }

    // Find the post in our system with attachments
    const post = await Post.findOne({
      where: {
        post_id: postId,
        tenant_id: tenantId
      },
      include: [{
        model: PostAttachment,
        as: 'attachments',
        required: false
      }]
    });

    if (!post) {
      return res.status(404).json({
        success: false,
        message: 'Post not found. Please create the post first using /posts endpoint.'
      });
    }

    // Restrict scheduling/publishing when post is in draft or review
    // Draft/review posts should not be scheduled or published to Late yet
    if (post.status === POST_STATUSES.DRAFT || post.status === POST_STATUSES.REVIEW) {
      return res.status(400).json({
        success: false,
        message: 'Post in draft or review status cannot be scheduled or published on Late. Please move it to an appropriate status first.'
      });
    }

    // Prepare Late API payload from our Post model
    // Build platforms array from accountIds if provided, otherwise use post.platforms
    let platforms = [];
    
    if (req.body.accountIds && Object.keys(req.body.accountIds).length > 0) {
      // Build platforms array from accountIds object
      platforms = Object.entries(req.body.accountIds)
        .map(([platform, accountId]) => ({
          platform: platform.toLowerCase(), // Ensure lowercase for Late API
          accountId: accountId
        }))
        .filter(p => p.accountId); // Filter out any with null/undefined accountId
    } else if (post.platforms && Array.isArray(post.platforms) && post.platforms.length > 0) {
      // Fallback to post.platforms if accountIds not provided
      platforms = post.platforms
        .map(platform => {
          if (typeof platform === 'string') {
            return {
              platform: platform.toLowerCase(),
              accountId: req.body.accountIds?.[platform] || null
            };
          } else if (platform && typeof platform === 'object') {
            return {
              platform: (platform.platform || '').toLowerCase(),
              accountId: platform.accountId || req.body.accountIds?.[platform.platform] || null
            };
          }
          return null;
        })
        .filter(p => p && p.accountId); // Filter out null entries and those without accountId
    }

    if (platforms.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'No valid platforms with accountIds provided. Please provide accountIds in the request body.'
      });
    }

    // Extract media items from database attachments if not provided in request
    let mediaItems = [];
    
    if (req.body.mediaItems && req.body.mediaItems.length > 0) {
      // Use mediaItems from request body if provided
      console.log('[Late Post Save] Using mediaItems from request body:', req.body.mediaItems.length);
      mediaItems = req.body.mediaItems.map(item => {
        if (item.url && !item.url.match(/^https?:\/\//)) {
          // Add https:// if protocol is missing
          return {
            ...item,
            url: `https://${item.url}`
          };
        }
        return item;
      });
    } else if (post.attachments && Array.isArray(post.attachments) && post.attachments.length > 0) {
      // Extract media items from post attachments in database
      console.log('[Late Post Save] Extracting media items from post attachments in database:', post.attachments.length);
      mediaItems = post.attachments.map(attachment => {
        // Determine media type from file_type
        let mediaType = 'image'; // default
        const fileType = (attachment.file_type || '').toLowerCase();
        
        if (fileType.includes('video') || fileType.includes('mp4') || fileType.includes('mov') || 
            fileType.includes('avi') || fileType.includes('webm') || fileType.includes('mkv')) {
          mediaType = 'video';
        } else if (fileType.includes('image') || fileType.includes('jpg') || fileType.includes('jpeg') || 
                   fileType.includes('png') || fileType.includes('gif') || fileType.includes('webp') ||
                   fileType.includes('bmp') || fileType.includes('svg')) {
          mediaType = 'image';
        }
        
        // Ensure URL has protocol
        let url = attachment.file_url;
        if (url && !url.match(/^https?:\/\//)) {
          url = `https://${url}`;
        }
        
        return {
          type: mediaType,
          url: url
        };
      });
      console.log('[Late Post Save] ✓ Extracted', mediaItems.length, 'media items from database attachments');
      console.log('[Late Post Save] Media items:', JSON.stringify(mediaItems, null, 2));
    } else {
      console.log('[Late Post Save] No media items provided in request and no attachments found in database for post:', postId);
    }

    // Check for publishNow flag for immediate publishing
    const publishNow = req.body.publishNow === true;

    // Determine scheduledFor - prioritize request body, then post.scheduled_time
    // But skip if publishNow is true (immediate publishing)
    let scheduledFor = null;
    let scheduledDate = null;
    
    // Validate that publishNow and scheduledFor are not both provided (mutually exclusive)
    if (publishNow && req.body.scheduledFor) {
      return res.status(400).json({
        success: false,
        message: 'Cannot use both publishNow: true and scheduledFor. Use publishNow: true for immediate publishing, or scheduledFor for future scheduling.'
      });
    }

    if (!publishNow) {
      // Only set scheduledFor if not publishing immediately
      if (req.body.scheduledFor) {
        console.log('[Late Post Save] Using scheduledFor from request body:', req.body.scheduledFor);
        scheduledDate = new Date(req.body.scheduledFor);
        if (isNaN(scheduledDate.getTime())) {
          return res.status(400).json({
            success: false,
            message: 'Invalid scheduledFor date format. Must be a valid ISO8601 date.'
          });
        }
        scheduledFor = scheduledDate.toISOString();
        console.log('[Late Post Save] Scheduled for:', scheduledFor);
      } else if (post.scheduled_time) {
        scheduledDate = new Date(post.scheduled_time);
        scheduledFor = scheduledDate.toISOString();
      }
    } else {
      console.log('[Late Post Save] Immediate publishing requested (publishNow: true)');
    }

    // Build payload according to Late API documentation: https://docs.getlate.dev/core/posts
    const latePayload = {
      content: post.description || '',
      platforms: platforms,
      isDraft: false, // Explicitly set to false when scheduling or publishing (per Late API docs)
      timezone: 'UTC' // Explicitly set timezone (defaults to UTC but being explicit)
    };

    // Handle scheduling vs immediate publishing
    if (publishNow) {
      // Immediate publishing: don't set scheduledFor, set isDraft to false, status to 'published' or omit status
      console.log('[Late Post Save] Publishing immediately - not setting scheduledFor');
      latePayload.isDraft = false;
      // Don't set status - let Late API handle immediate publishing
      // Or set to 'published' if Late API requires it
    } else if (scheduledFor) {
      // Validate that scheduledFor is in the future
      if (scheduledDate <= new Date()) {
        return res.status(400).json({
          success: false,
          message: 'scheduledFor must be a future date. Use publishNow: true for immediate publishing.'
        });
      }
      latePayload.scheduledFor = scheduledFor;
      // Explicitly set status to 'scheduled' when scheduling for a future date
      // This prevents the Late API from defaulting to 'draft'
      latePayload.status = 'scheduled';
    } else {
      // If no scheduledFor and no publishNow, default to draft
      console.log('[Late Post Save] No scheduledFor and publishNow not set - defaulting to draft');
      latePayload.isDraft = true;
      latePayload.status = 'draft';
    }

    // Only add mediaItems if there are any
    if (mediaItems.length > 0) {
      latePayload.mediaItems = mediaItems;
    }

    // Log the payload being sent to Late API for debugging
    console.log('[Late API Request] Publishing post with payload:', JSON.stringify(latePayload, null, 2));

    // Schedule post in Late API - but don't fail if it times out or errors
    let payload = null;
    let latePostId = null;
    let lateApiSuccess = false;
    
    try {
      payload = await publishPost(latePayload);
      console.log('[Late API Request] ✓ Late API call successful, payload:', payload);
      lateApiSuccess = true;
      
      // Extract Late post ID from response
      latePostId = payload._id || payload.id || payload.postId || payload.data?._id || payload.data?.id;
      
      if (!latePostId) {
        console.warn('[Late API Request] Late API response missing post ID:', payload);
      } else {
        console.log('[Late API Request] ✓ Late post ID extracted:', latePostId);
      }
    } catch (lateApiError) {
      console.error('[Late API Request] ✗ Late API call failed or timed out:', lateApiError.message);
      console.error('[Late API Request] Error details:', {
        message: lateApiError.message,
        statusCode: lateApiError.statusCode,
        details: lateApiError.details
      });
      // Cleanup any existing LatePost record for this post since scheduling failed
      try {
        const deleted = await LatePost.destroy({
          where: {
            post_id: post.post_id,
            tenant_id: tenantId
          }
        });
        console.log('[Late Post Save] Removed existing LatePost records after Late API failure. Deleted count:', deleted);
      } catch (cleanupError) {
        console.error('[Late Post Save] Failed to remove LatePost records after Late API failure:', cleanupError);
      }

      return res.status(502).json({
        success: false,
        message: 'Late API failed to schedule the post. No scheduling data was saved locally.',
        details: lateApiError.details || { error: lateApiError.message }
      });
    }

    // Extract profile ID from platforms (first platform's profileId)
    const firstPlatform = Array.isArray(latePayload.platforms) && latePayload.platforms.length > 0 
      ? latePayload.platforms[0] 
      : null;
    const profileId = firstPlatform?.profileId || req.body.profileId;

    // Get profile ID from account if not provided
    let lateProfileId = profileId;
    if (!lateProfileId && firstPlatform?.accountId) {
      const account = await LateAccount.findOne({
        where: {
          late_account_id: firstPlatform.accountId,
          tenant_id: tenantId
        }
      });
      if (account) {
        lateProfileId = account.late_profile_id;
      }
    }

    // late_profile_id is required, so we must have it before saving
    if (!lateProfileId) {
      console.error('[Late Post Save] Missing late_profile_id. Attempting to find from account...');
      // Try to get profile ID from any account in the platforms
      for (const platform of platforms) {
        if (platform.accountId) {
          const account = await LateAccount.findOne({
            where: {
              late_account_id: platform.accountId,
              tenant_id: tenantId
            }
          });
          if (account && account.late_profile_id) {
            lateProfileId = account.late_profile_id;
            console.log('[Late Post Save] Found late_profile_id from account:', lateProfileId);
            break;
          }
        }
      }
    }

    // If we still don't have a profile ID, we can't save (late_profile_id is required)
    if (!lateProfileId) {
      console.error('[Late Post Save] Cannot save LatePost: late_profile_id is required but not found');
      return res.status(400).json({
        success: false,
        message: 'Cannot save post: profile ID is required. Please ensure the account is properly connected to a profile.',
        details: {
          accountIds: req.body.accountIds,
          platforms: platforms
        }
      });
    }

    // Store Late post reference in our database
    let latePost;
    let created;
    try {
      console.log('[Late Post Save] ===== Starting database save =====');
      console.log('[Late Post Save] Input data:', {
        post_id: post.post_id,
        late_post_id: latePostId,
        late_profile_id: lateProfileId,
        tenant_id: tenantId,
        publishNow: publishNow,
        scheduledFor: scheduledFor,
        platforms_count: platforms.length
      });

      // Determine status based on publishNow vs scheduled
      let latePostStatus = 'pending';
      if (lateApiSuccess) {
        if (publishNow) {
          // For immediate publishing, check if Late API returned published status
          latePostStatus = (payload?.status === 'published' || payload?.post?.status === 'published') 
            ? 'published' 
            : 'pending'; // Will be updated when Late API confirms publication
        } else {
          // For scheduled posts
          latePostStatus = 'scheduled';
        }
      }

      // Prepare the data to save
      // Use the latePostId we got (either from Late API or generated temporary one)
      const latePostData = {
        tenant_id: tenantId,
        post_id: post.post_id,
        late_post_id: latePostId || 'PENDING_' + Date.now() + '_' + post.post_id,
        late_profile_id: lateProfileId,
        content: post.description || '',
        platforms: latePayload.platforms || [],
        scheduled_for: scheduledFor ? new Date(scheduledFor) : null,
        status: latePostStatus,
        media_items: mediaItems.length > 0 ? mediaItems : null,
        metadata: payload || {},
        created_by: userId || post.created_by || null
      };

      console.log('[Late Post Save] Prepared data:', JSON.stringify(latePostData, null, 2));

      // Try to find existing record first
      latePost = await LatePost.findOne({
        where: {
          post_id: post.post_id,
          tenant_id: tenantId
        }
      });

      if (latePost) {
        // Update existing record with all details
        console.log('[Late Post Save] Found existing record (ID: ' + latePost.id + '), updating with details...');
        await latePost.update({
          late_post_id: latePostId,
          late_profile_id: lateProfileId,
          content: post.description || latePost.content,
          platforms: latePayload.platforms || latePost.platforms || [],
          scheduled_for: scheduledFor ? new Date(scheduledFor) : (publishNow ? null : latePost.scheduled_for),
          status: latePostStatus, // Set status based on publishNow vs scheduled
          media_items: mediaItems.length > 0 ? mediaItems : latePost.media_items,
          metadata: payload || latePost.metadata || {}
        });
        created = false;
        console.log('[Late Post Save] ✓ Updated existing LatePost record with details');
      } else {
        // Create new record
        console.log('[Late Post Save] No existing record found, creating new one...');
        try {
          latePost = await LatePost.create(latePostData);
          created = true;
          console.log('[Late Post Save] ✓ Created new LatePost record with ID:', latePost.id);
        } catch (createError) {
          console.error('[Late Post Save] Create failed, trying findOrCreate as fallback:', createError.message);
          // Fallback to findOrCreate if direct create fails (e.g., unique constraint)
          [latePost, created] = await LatePost.findOrCreate({
            where: {
              post_id: post.post_id,
              tenant_id: tenantId
            },
            defaults: latePostData
          });
          if (!created) {
            // Update with all details including status
            await latePost.update({
              ...latePostData,
              status: latePostStatus // Ensure status is set correctly
            });
          }
          console.log('[Late Post Save] ✓ Used findOrCreate fallback, created:', created);
        }
      }

      // Reload the record to ensure we have the latest data from DB
      await latePost.reload();
      console.log('[Late Post Save] Reloaded record from database');
      
      // Verify the record was saved correctly by querying the database
      const savedRecord = await LatePost.findOne({
        where: {
          id: latePost.id,
          tenant_id: tenantId
        },
        raw: false
      });

      if (!savedRecord) {
        console.error('[Late Post Save] ✗ CRITICAL: Record not found after save!');
        throw new Error('Failed to verify LatePost was saved to database');
      }

      console.log('[Late Post Save] ✓✓✓ Record saved and verified successfully ✓✓✓');
      console.log('[Late Post Save] Complete saved record details:', {
        id: savedRecord.id,
        tenant_id: savedRecord.tenant_id,
        post_id: savedRecord.post_id,
        late_post_id: savedRecord.late_post_id,
        late_profile_id: savedRecord.late_profile_id,
        content: savedRecord.content ? savedRecord.content.substring(0, 50) + '...' : null,
        status: savedRecord.status,
        scheduled_for: savedRecord.scheduled_for,
        scheduled_for_formatted: savedRecord.scheduled_for ? new Date(savedRecord.scheduled_for).toISOString() : null,
        platforms: savedRecord.platforms,
        platforms_count: Array.isArray(savedRecord.platforms) ? savedRecord.platforms.length : 0,
        media_items: savedRecord.media_items,
        media_items_count: Array.isArray(savedRecord.media_items) ? savedRecord.media_items.length : 0,
        has_metadata: !!savedRecord.metadata,
        created_by: savedRecord.created_by,
        created_at: savedRecord.created_at,
        updated_at: savedRecord.updated_at
      });
      
      // Double-check: Query the database one more time to confirm it's persisted
      const finalCheck = await LatePost.findByPk(savedRecord.id);
      if (!finalCheck) {
        throw new Error('CRITICAL: Record not found in final database check!');
      }
      console.log('[Late Post Save] ✓ Final database check passed - record is persisted');

      // Update Post status based on publishNow vs scheduled
      // When publishing via Late API, we update status accordingly
      if (lateApiSuccess) {
        const currentStatus = post.status;
        if (publishNow) {
          // For immediate publishing, update to published if not already published
          if (currentStatus !== 'published') {
            await post.update({ status: 'published', scheduled_time: null });
            console.log('[Late Post Save] Updated Post status from', currentStatus, 'to published (immediate)');
          } else {
            console.log('[Late Post Save] Post is already published - no update needed');
          }
        } else {
          // For scheduled posts, update to scheduled if not already scheduled or published
          if (currentStatus !== 'scheduled' && currentStatus !== 'published') {
            await post.update({ status: 'scheduled' });
            console.log('[Late Post Save] Updated Post status from', currentStatus, 'to scheduled');
          } else if (currentStatus === 'scheduled') {
            console.log('[Late Post Save] Post status is already scheduled - no update needed');
          } else if (currentStatus === 'published') {
            console.log('[Late Post Save] Post is already published - not updating status');
          }
        }
      }

      console.log('[Late Post Save] ===== Database save completed successfully =====');
      
      // Determine response message based on Late API success and publishNow
      const responseMessage = lateApiSuccess 
        ? (publishNow 
          ? 'Post published immediately via Late and saved to database'
          : 'Post scheduled successfully via Late and saved to database')
        : 'Post details saved to database (Late API call failed or timed out, will retry later)';
      
      return res.status(lateApiSuccess ? 201 : 202).json({
        success: true,
        message: responseMessage,
        lateApiSuccess: lateApiSuccess,
        data: {
          ...(payload || {}),
          postId: post.post_id,
          localLatePostId: savedRecord.id,
          latePostId: savedRecord.late_post_id,
          latePost: {
            id: savedRecord.id,
            post_id: savedRecord.post_id,
            late_post_id: savedRecord.late_post_id,
            late_profile_id: savedRecord.late_profile_id,
            content: savedRecord.content,
            platforms: savedRecord.platforms,
            scheduled_for: savedRecord.scheduled_for,
            status: savedRecord.status,
            media_items: savedRecord.media_items,
            created_at: savedRecord.created_at,
            updated_at: savedRecord.updated_at
          }
        },
        ...(lateApiSuccess ? {} : {
          warning: 'Late API call failed. Post is saved locally and can be retried later.'
        })
      });
    } catch (dbError) {
      console.error('[Late Post Save] ===== DATABASE ERROR =====');
      console.error('[Late Post Save] Error type:', dbError.constructor.name);
      console.error('[Late Post Save] Error message:', dbError.message);
      console.error('[Late Post Save] Error name:', dbError.name);
      console.error('[Late Post Save] Error stack:', dbError.stack);
      
      if (dbError.errors && Array.isArray(dbError.errors)) {
        console.error('[Late Post Save] Validation errors:');
        dbError.errors.forEach((err, index) => {
          console.error(`  [${index}] ${err.path}: ${err.message} (value: ${err.value})`);
        });
      }
      
      if (dbError.parent) {
        console.error('[Late Post Save] Database parent error:', dbError.parent.message);
        console.error('[Late Post Save] SQL State:', dbError.parent.code);
      }
      
      // Try to save with minimal data as last resort
      console.log('[Late Post Save] Attempting emergency save with minimal data...');
      try {
        const emergencyData = {
          tenant_id: tenantId,
          post_id: post.post_id,
          late_post_id: latePostId || 'UNKNOWN_' + Date.now(),
          late_profile_id: lateProfileId,
          content: post.description || 'No content',
          platforms: [],
          status: publishNow ? 'published' : 'scheduled',
          scheduled_for: scheduledFor ? new Date(scheduledFor) : null
        };
        
        const emergencyRecord = await LatePost.create(emergencyData);
        console.log('[Late Post Save] ✓ Emergency save succeeded with ID:', emergencyRecord.id);
        
        return res.status(201).json({
          success: true,
          message: 'Post scheduled in Late API. Saved to database with minimal data due to initial save error.',
          warning: 'Some data may be incomplete. Check logs for details.',
          data: {
            ...payload,
            postId: post.post_id,
            localLatePostId: emergencyRecord.id,
            latePostId: emergencyRecord.late_post_id
          }
        });
      } catch (emergencyError) {
        console.error('[Late Post Save] ✗ Emergency save also failed:', emergencyError.message);
      }
      
      // Return error but don't fail the entire request since Late API call succeeded
      return res.status(500).json({
        success: false,
        message: 'Post scheduled in Late API but failed to save to database',
        details: {
          error: dbError.message,
          errorType: dbError.constructor.name,
          latePostId: latePostId,
          lateProfileId: lateProfileId,
          validationErrors: dbError.errors ? dbError.errors.map(e => ({
            field: e.path,
            message: e.message,
            value: e.value
          })) : null
        }
      });
    }
  } catch (error) {
    console.error('Error scheduling post:', error);
    return handleLateApiError(res, error);
  }
};

const getLatePostStatus = async (req, res) => {
  try {
    const tenantId = req.tenant?.id || req.user?.tenant_id;
    const { postId } = req.params;

    // Try to find by post_id (our Post model ID) first
    let latePost = null;
    let post = null;
    
    if (postId && !isNaN(postId)) {
      // Try to find by our Post ID
      post = await Post.findOne({
        where: {
          post_id: parseInt(postId),
          tenant_id: tenantId
        }
      });

      if (post) {
        latePost = await LatePost.findOne({
          where: {
            post_id: post.post_id,
            tenant_id: tenantId
          },
          include: [{
            model: Post,
            as: 'post',
            required: false
          }]
        });
      } else {
        // Try to find by LatePost ID
        latePost = await LatePost.findOne({
          where: {
            id: parseInt(postId),
            tenant_id: tenantId
          },
          include: [{
            model: Post,
            as: 'post',
            required: false
          }]
        });
        if (latePost) {
          post = latePost.post;
        }
      }
    }

    // If not found by ID, try by Late post ID
    if (!latePost) {
      latePost = await LatePost.findOne({
        where: {
          late_post_id: postId,
          tenant_id: tenantId
        },
        include: [{
          model: Post,
          as: 'post',
          required: false
        }]
      });
      if (latePost) {
        post = latePost.post;
      }
    }

    if (!latePost) {
      return res.status(404).json({
        success: false,
        message: 'Post not found. The post may not have been scheduled via Late yet.'
      });
    }

    // First check existing metadata for published status
    let payload = null;
    let status = latePost.status;
    let publishedAt = latePost.published_at;
    
    // Check metadata first before calling API
    if (latePost.metadata && latePost.metadata.post) {
      const metadataPost = latePost.metadata.post;
      const metadataStatus = metadataPost.status;
      const metadataPublishedAt = metadataPost.platforms?.[0]?.publishedAt 
        || metadataPost.publishedAt
        || metadataPost.updatedAt;
      
      if (metadataStatus === 'published' || metadataStatus === 'failed') {
        console.log('[Get Late Post Status] Found published status in metadata:', metadataStatus);
        status = metadataStatus;
        publishedAt = metadataPublishedAt;
        payload = latePost.metadata;
      }
    }
    
    // Only call Late API if we didn't find published status in metadata
    if (!payload) {
      // Check if late_post_id is a PENDING ID - if so, try to get real ID from metadata
      let realPostId = latePost.late_post_id;
      if (realPostId.startsWith('PENDING_') && latePost.metadata?.post?._id) {
        realPostId = latePost.metadata.post._id;
        console.log('[Get Late Post Status] Using real Late API post ID from metadata:', realPostId);
      }
      
      // Skip API call if still PENDING and no real ID found
      if (realPostId.startsWith('PENDING_')) {
        console.log('[Get Late Post Status] Skipping API call - no real post ID available');
        // Use existing metadata if available
        payload = latePost.metadata || {};
      } else {
        try {
          payload = await getPostStatus(realPostId);
        } catch (apiError) {
          console.error('[Get Late Post Status] Failed to fetch from Late API:', apiError.message);
          // Use existing metadata if API call fails
          payload = latePost.metadata || {};
        }
      }
    }

    // Extract status and published_at from response (handle nested structures)
    const extractedStatus = payload.status 
      || payload.data?.status 
      || payload.post?.status
      || payload.data?.post?.status
      || payload.metadata?.post?.status
      || status;
    
    const extractedPublishedAt = payload.publishedAt 
      || payload.published_at 
      || payload.data?.publishedAt
      || payload.post?.platforms?.[0]?.publishedAt
      || payload.data?.post?.platforms?.[0]?.publishedAt
      || payload.metadata?.post?.platforms?.[0]?.publishedAt
      || payload.post?.publishedAt
      || payload.data?.post?.publishedAt
      || publishedAt;
    
    // Update status and publishedAt if we found new values
    if (extractedStatus !== status || extractedPublishedAt !== publishedAt) {
      status = extractedStatus;
      publishedAt = extractedPublishedAt;
    }

    // Update local Late post
    await latePost.update({
      status: status,
      published_at: publishedAt ? new Date(publishedAt) : latePost.published_at,
      metadata: payload
    });

    // Update Post status if published
    if (post && status === 'published' && post.status !== 'published') {
      await post.update({ status: 'published' });
    }

    // Extract account info and platform post URLs from metadata
    const accountInfo = [];
    const platformPostUrls = [];
    
    if (latePost.metadata?.post?.platforms && Array.isArray(latePost.metadata.post.platforms)) {
      for (const platform of latePost.metadata.post.platforms) {
        // Extract account information
        const accountId = typeof platform.accountId === 'object' 
          ? (platform.accountId._id || platform.accountId.id || platform.accountId)
          : platform.accountId;
        
        if (accountId) {
          const accountData = typeof platform.accountId === 'object' ? platform.accountId : {};
          const platformName = (platform.platform || 'Unknown').charAt(0).toUpperCase() + (platform.platform || 'unknown').slice(1);
          
          accountInfo.push({
            platform: platform.platform || 'unknown',
            platformName: platformName,
            accountId: accountId,
            username: accountData.username || platform.username || 'N/A',
            displayName: accountData.displayName || accountData.profileData?.displayName || platform.displayName || 'N/A',
            accountType: accountData.accountType || 'N/A',
            profilePicture: accountData.profilePicture || accountData.profileData?.profilePicture || null
          });
          
          // Extract platform post URL
          if (platform.platformPostUrl) {
            platformPostUrls.push({
              platform: platform.platform || 'unknown',
              platformName: platformName,
              url: platform.platformPostUrl,
              postId: platform.platformPostId || null
            });
          }
        }
      }
    }
    
    // Format dates
    const formatDate = (date) => {
      if (!date) return null;
      try {
        const dateObj = date instanceof Date ? date : new Date(date);
        if (isNaN(dateObj.getTime())) return null;
        return dateObj.toISOString();
      } catch (error) {
        return null;
      }
    };
    
    return res.status(200).json({
      success: true,
      data: {
        post: post ? {
          post_id: post.post_id,
          post_name: post.post_name,
          post_type: post.post_type,
          description: post.description,
          status: post.status,
          scheduled_time: formatDate(post.scheduled_time),
          created_at: formatDate(post.created_at)
        } : null,
        latePost: {
          id: latePost.id,
          tenant_id: latePost.tenant_id,
          post_id: latePost.post_id,
          late_post_id: latePost.late_post_id,
          late_profile_id: latePost.late_profile_id,
          content: latePost.content,
          platforms: latePost.platforms,
          status: latePost.status,
          scheduled_for: formatDate(latePost.scheduled_for),
          published_at: formatDate(latePost.published_at),
          media_items: latePost.media_items,
          created_by: latePost.created_by,
          created_at: formatDate(latePost.created_at),
          updated_at: formatDate(latePost.updated_at)
        },
        // Account info and platform post URLs
        accountInfo: accountInfo.length > 0 ? accountInfo : null,
        platformPostUrls: platformPostUrls.length > 0 ? platformPostUrls : null
      }
    });
  } catch (error) {
    console.error('Error fetching post status:', error);
    return handleLateApiError(res, error);
  }
};

// Reschedule post
const rescheduleLatePost = async (req, res) => {
  try {
    const tenantId = req.tenant?.id || req.user?.tenant_id;
    const { postId } = req.params;
    const { scheduledFor } = req.body;

    if (!scheduledFor) {
      return res.status(400).json({
        success: false,
        message: 'scheduledFor is required'
      });
    }
    
    // Validate and format scheduledFor to ISO8601 format (required by Late API)
    let formattedScheduledFor;
    try {
      const scheduledDate = new Date(scheduledFor);
      if (isNaN(scheduledDate.getTime())) {
        return res.status(400).json({
          success: false,
          message: 'scheduledFor must be a valid date in ISO8601 format (e.g., 2023-11-01T10:00:00Z)'
        });
      }
      
      // Ensure it's in the future
      if (scheduledDate <= new Date()) {
        return res.status(400).json({
          success: false,
          message: 'scheduledFor must be a future date'
        });
      }
      
      // Format to ISO8601 with 'Z' suffix (UTC)
      formattedScheduledFor = scheduledDate.toISOString();
      console.log('[Reschedule Late Post] Formatted scheduledFor to ISO8601:', formattedScheduledFor);
    } catch (error) {
      return res.status(400).json({
        success: false,
        message: 'Invalid scheduledFor format. Must be ISO8601 (e.g., 2023-11-01T10:00:00Z)',
        error: error.message
      });
    }

    // Find post in our system
    let post = null;
    let latePost = null;

    if (postId && !isNaN(postId)) {
      // Try to find by our Post ID
      post = await Post.findOne({
        where: {
          post_id: parseInt(postId),
          tenant_id: tenantId
        }
      });

      if (post) {
        latePost = await LatePost.findOne({
          where: {
            post_id: post.post_id,
            tenant_id: tenantId
          }
        });
      } else {
        // Try to find by LatePost ID
        latePost = await LatePost.findOne({
          where: {
            id: parseInt(postId),
            tenant_id: tenantId
          },
          include: [{
            model: Post,
            as: 'post',
            required: false
          }]
        });
        if (latePost) {
          post = latePost.post;
        }
      }
    }

    if (!latePost) {
      return res.status(404).json({
        success: false,
        message: 'Post not found. The post may not have been scheduled via Late yet.'
      });
    }

    // Check if late_post_id is a PENDING ID - if so, try to get real ID from metadata
    let realLatePostId = latePost.late_post_id;
    if (realLatePostId && realLatePostId.startsWith('PENDING_')) {
      // Try to extract real ID from metadata
      if (latePost.metadata?.post?._id) {
        realLatePostId = latePost.metadata.post._id;
        console.log('[Reschedule Late Post] Using real Late API post ID from metadata:', realLatePostId, '(was:', latePost.late_post_id, ')');
      } else if (latePost.metadata?.data?.post?._id) {
        realLatePostId = latePost.metadata.data.post._id;
        console.log('[Reschedule Late Post] Using real Late API post ID from metadata.data:', realLatePostId, '(was:', latePost.late_post_id, ')');
      } else {
        // No real ID available - post may not have been successfully created in Late API
        return res.status(400).json({
          success: false,
          message: 'Cannot reschedule post. The post has not been successfully created in Late API yet. Please schedule it first.',
          details: {
            late_post_id: latePost.late_post_id,
            status: latePost.status
          }
        });
      }
    }

    // Get current status from latePost to determine if we need to schedule or just reschedule
    const currentStatus = latePost.status || 
                          latePost.metadata?.post?.status || 
                          latePost.metadata?.data?.post?.status || 
                          'scheduled';
    
    // Get the original post if not already loaded (needed for content and platforms)
    if (!post) {
      post = await Post.findOne({
        where: {
          post_id: latePost.post_id,
          tenant_id: tenantId
        },
        include: [{
          model: PostAttachment,
          as: 'attachments',
          required: false
        }]
      });
    }
    
    // Restrict (re)scheduling when post is in draft or review
    const effectiveStatus = post?.status || latePost.status;
    if (effectiveStatus === POST_STATUSES.DRAFT || effectiveStatus === POST_STATUSES.REVIEW) {
      return res.status(400).json({
        success: false,
        message: 'Post in draft or review status cannot be scheduled or rescheduled on Late. Please move it to an appropriate status first.'
      });
    }
    
    // According to Late API docs (https://docs.getlate.dev/core/posts):
    // - If post is in 'draft' status, we should use POST /posts (create) with isDraft: false
    // - If post is already 'scheduled', we use PUT /posts/{postId} (update)
    // - Late API requires ALL fields when updating to prevent status reset to draft:
    //   1. content (required)
    //   2. platforms (required - must not be empty)
    //   3. scheduledFor (required - use ISO8601 format ending with 'Z')
    //   4. status: 'scheduled' (explicitly set to prevent reset to draft)
    //   5. isDraft: false (explicitly set when converting from draft to scheduled)
    
    // Extract platforms - ensure they're in the correct format
    let platforms = latePost.platforms || post?.platforms || [];
    
    // Platforms should already be in Late API format (array of objects with platform and accountId)
    // But handle case where they might be strings or need conversion
    if (Array.isArray(platforms) && platforms.length > 0) {
      // Check if platforms are already in correct format (objects with platform/accountId)
      const firstPlatform = platforms[0];
      if (typeof firstPlatform === 'string') {
        // Convert string array to Late API format
        platforms = platforms.map(p => ({
          platform: p.toLowerCase(),
          accountId: null // Will need accountId from metadata or request
        }));
      } else if (firstPlatform && typeof firstPlatform === 'object' && !firstPlatform.platform) {
        // Might be in wrong format, try to extract
        platforms = platforms.map(p => {
          if (p.platform) return p;
          // Try to extract from nested structure
          return {
            platform: (p.name || p.type || '').toLowerCase(),
            accountId: p.accountId || p.id || null
          };
        }).filter(p => p && p.platform);
      }
      // If already in correct format (has platform property), use as is
    }
    
    // Validate platforms are not empty
    if (!platforms || platforms.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'Cannot reschedule post: platforms are required. The post must have at least one platform configured.',
        details: {
          late_post_id: latePost.late_post_id,
          post_id: latePost.post_id,
          available_platforms: latePost.platforms || post?.platforms || []
        }
      });
    }
    
    // Build reschedule payload according to Late API documentation
    // If post is in draft status, we need to use publishPost (POST) instead of reschedulePost (PUT)
    const isDraftPost = currentStatus === 'draft' || currentStatus === 'pending';
    
    if (isDraftPost) {
      // For draft posts, we need to create a new scheduled post (POST /posts)
      // This is essentially scheduling a draft post for the first time
      console.log('[Reschedule Late Post] Post is in draft/pending state. Creating new scheduled post via POST /posts');
      
      // Ensure we have the post loaded
      if (!post) {
        post = await Post.findOne({
          where: {
            post_id: latePost.post_id,
            tenant_id: tenantId
          },
          include: [{
            model: PostAttachment,
            as: 'attachments',
            required: false
          }]
        });
      }
      
      if (!post) {
        return res.status(404).json({
          success: false,
          message: 'Original post not found for scheduling.'
        });
      }
      
      // Re-fetch post details including attachments for the full payload (in case attachments weren't loaded)
      const fullPost = await Post.findOne({
        where: { post_id: post.post_id, tenant_id: tenantId },
        include: [{ model: PostAttachment, as: 'attachments', required: false }]
      });

      if (!fullPost) {
        return res.status(404).json({
          success: false,
          message: 'Original post details not found for scheduling.'
        });
      }

      // Extract media items from attachments
      const scheduleMediaItems = [];
      if (fullPost.attachments && Array.isArray(fullPost.attachments) && fullPost.attachments.length > 0) {
        scheduleMediaItems.push(...fullPost.attachments.map(attachment => {
          const fileType = attachment.file_type || '';
          let mediaType = 'image';
          if (fileType.includes('video')) mediaType = 'video';
          
          let url = attachment.file_url;
          if (url && !url.match(/^https?:\/\//)) {
            url = `https://${url}`;
          }
          
          return {
            type: mediaType,
            url: url
          };
        }));
      } else if (latePost.media_items && Array.isArray(latePost.media_items) && latePost.media_items.length > 0) {
        scheduleMediaItems.push(...latePost.media_items);
      }

      // Build full schedule payload for draft post
      const schedulePayload = {
        content: fullPost.description || latePost.content || '',
        platforms: platforms,
        scheduledFor: formattedScheduledFor,
        status: 'scheduled',
        isDraft: false, // Explicitly set to false when scheduling
        timezone: 'UTC',
        ...(scheduleMediaItems.length > 0 && { mediaItems: scheduleMediaItems })
      };
      
      console.log('[Reschedule Late Post] Scheduling draft post with payload:', JSON.stringify({
        ...schedulePayload,
        mediaItems: schedulePayload.mediaItems ? `${schedulePayload.mediaItems.length} items` : 'none',
        platforms: schedulePayload.platforms?.length || 0
      }, null, 2));
      
      // Use publishPost (POST) to schedule the draft post
      const newPayload = await publishPost(schedulePayload);
      
      // Update late_post_id if we got a new one
      let updatedLatePostId = realLatePostId;
      if (newPayload?._id || newPayload?.id || newPayload?.data?._id || newPayload?.data?.id) {
        const newLatePostId = newPayload._id || newPayload.id || newPayload.data?._id || newPayload.data?.id;
        if (newLatePostId && newLatePostId !== realLatePostId) {
          console.log('[Reschedule Late Post] Got new late_post_id from schedule:', newLatePostId);
          updatedLatePostId = newLatePostId;
        }
      }
      
      // Update in our database
      await latePost.update({
        late_post_id: updatedLatePostId,
        scheduled_for: new Date(formattedScheduledFor),
        status: 'scheduled',
        metadata: newPayload
      });

      // Update Post scheduled_time and status
      if (post) {
        await post.update({
          scheduled_time: new Date(formattedScheduledFor),
          status: 'scheduled'
        });
      }

      return res.status(200).json({
        success: true,
        message: 'Draft post scheduled successfully',
        data: {
          ...newPayload,
          post: post ? {
            post_id: post.post_id,
            scheduled_time: post.scheduled_time,
            status: post.status
          } : null,
          latePost: {
            id: latePost.id,
            late_post_id: updatedLatePostId,
            scheduled_for: latePost.scheduled_for,
            status: latePost.status
          }
        }
      });
    }
    
    // For already scheduled posts, use PUT /posts/{postId} to update
    // Build reschedule payload - use same field names as initial scheduling (scheduledFor, not schedule_time)
    const reschedulePayload = {
      content: post?.description || latePost.content || '',
      platforms: platforms,
      scheduledFor: formattedScheduledFor, // Use scheduledFor (camelCase) - same as initial scheduling
      status: 'scheduled', // Explicitly set to prevent reset to draft
      isDraft: false, // Explicitly set to false (per Late API docs)
      timezone: 'UTC' // Explicitly set timezone
    };
    
    // Add media items if available (some platforms require them)
    if (latePost.media_items && Array.isArray(latePost.media_items) && latePost.media_items.length > 0) {
      reschedulePayload.mediaItems = latePost.media_items;
    } else if (post?.attachments && Array.isArray(post.attachments) && post.attachments.length > 0) {
      // Extract media items from attachments
      const mediaItems = post.attachments.map(attachment => {
        const fileType = attachment.file_type || '';
        let mediaType = 'image';
        if (fileType.includes('video')) mediaType = 'video';
        if (fileType.includes('gif')) mediaType = 'image';
        
        return {
          type: mediaType,
          url: attachment.file_url
        };
      });
      if (mediaItems.length > 0) {
        reschedulePayload.mediaItems = mediaItems;
      }
    }
    
    console.log('[Reschedule Late Post] Reschedule payload (with all required fields):', JSON.stringify({
      ...reschedulePayload,
      mediaItems: reschedulePayload.mediaItems ? `${reschedulePayload.mediaItems.length} items` : 'none',
      platforms: reschedulePayload.platforms?.length || 0
    }, null, 2));
    
    const payload = await reschedulePost(realLatePostId, reschedulePayload);

    // Update in our database
    await latePost.update({
      scheduled_for: new Date(formattedScheduledFor),
      status: 'scheduled', // Ensure status is set to scheduled
      metadata: payload
    });

    // Update Post scheduled_time and status
    if (post) {
      await post.update({
        scheduled_time: new Date(formattedScheduledFor),
        status: 'scheduled' // Ensure post status is also updated to scheduled
      });
      console.log('[Reschedule Late Post] Updated Post scheduled_time and status to scheduled');
    }

    return res.status(200).json({
      success: true,
      message: 'Post rescheduled successfully',
      data: {
        ...payload,
        post: post ? {
          post_id: post.post_id,
          scheduled_time: post.scheduled_time
        } : null,
        latePost: {
          id: latePost.id,
          scheduled_for: latePost.scheduled_for
        }
      }
    });
  } catch (error) {
    console.error('Error rescheduling post:', error);
    return handleLateApiError(res, error);
  }
};

// Get all posts - first extract from local database, then check Late API for unpublished posts
const getLatePosts = async (req, res) => {
  try {
    const tenantId = req.tenant?.id || req.user?.tenant_id;
    if (!tenantId) {
      return res.status(400).json({
        success: false,
        message: 'Tenant ID is required'
      });
    }

    // STEP 1: First extract details from latePost table (local database)
    const where = {
      tenant_id: tenantId
    };

    // Optional filters for local database
    if (req.query.profileId) {
      where.late_profile_id = req.query.profileId;
    }
    if (req.query.status) {
      where.status = req.query.status;
    }
    if (req.query.postId) {
      where.post_id = req.query.postId;
    }

    console.log('[Get Late Posts] Step 1: Fetching posts from local database...');
    const localLatePosts = await LatePost.findAll({
      where,
      order: [['scheduled_for', 'DESC']],
      include: [
        {
          model: Post,
          as: 'post',
          required: false,
          attributes: ['post_id', 'post_name', 'post_type', 'description', 'status', 'scheduled_time', 'created_at']
        },
        {
          model: User,
          as: 'creator',
          attributes: ['id', 'name', 'email'],
          required: false
        }
      ]
    });

    console.log('[Get Late Posts] Found', localLatePosts.length, 'posts in local database');

    // STEP 2: Check which posts have status NOT published and published_at is null
    const postsToCheck = localLatePosts.filter(post => {
      const status = post.status || '';
      const publishedAt = post.published_at;
      return status !== 'published' && status !== 'failed' && !publishedAt;
    });

    console.log('[Get Late Posts] Step 2: Found', postsToCheck.length, 'posts to check with Late API (not published, no published_at)');

    // STEP 3: For those entries, get details from Late API provider
    if (postsToCheck.length > 0) {
      console.log('[Get Late Posts] Step 3: Fetching status from Late API for posts:', postsToCheck.map(p => p.late_post_id).join(', '));
      
      // Process posts in batches to avoid overwhelming the API
      for (const localPost of postsToCheck) {
        try {
          console.log('[Get Late Posts] ===== Processing post:', localPost.late_post_id, '=====');
          console.log('[Get Late Posts] Current status:', localPost.status, 'published_at:', localPost.published_at);
          
          let lateApiPostData = null;
          let status = localPost.status;
          let publishedAt = localPost.published_at;
          let shouldUpdate = false;
          
          // CRITICAL: First check existing metadata for published status
          if (localPost.metadata && localPost.metadata.post) {
            const metadataPost = localPost.metadata.post;
            const metadataStatus = metadataPost.status;
            // Extract publishedAt from platforms array
            const metadataPublishedAt = metadataPost.platforms?.[0]?.publishedAt 
              || metadataPost.publishedAt
              || metadataPost.updatedAt;
            
            console.log('[Get Late Posts] Checking metadata - post.status:', metadataStatus, 'platforms[0].publishedAt:', metadataPost.platforms?.[0]?.publishedAt);
            
            if (metadataStatus === 'published' || metadataStatus === 'failed') {
              console.log('[Get Late Posts] ✓✓✓ FOUND PUBLISHED STATUS IN METADATA! Status:', metadataStatus, 'PublishedAt:', metadataPublishedAt);
              status = metadataStatus;
              publishedAt = metadataPublishedAt;
              shouldUpdate = true;
              // Use existing metadata as the source
              lateApiPostData = localPost.metadata;
            } else {
              console.log('[Get Late Posts] Metadata status is:', metadataStatus, '- not published/failed');
            }
          } else {
            console.log('[Get Late Posts] No metadata.post found in localPost.metadata');
          }
          
          // Only call Late API if we didn't find published status in metadata
          if (!shouldUpdate && !lateApiPostData) {
            // Check if late_post_id is a PENDING ID - if so, try to get real ID from metadata
            let realPostId = localPost.late_post_id;
            if (realPostId.startsWith('PENDING_') && localPost.metadata?.post?._id) {
              realPostId = localPost.metadata.post._id;
              console.log('[Get Late Posts] Using real Late API post ID from metadata:', realPostId, '(was:', localPost.late_post_id, ')');
            }
            
            // Skip API call if still PENDING and no real ID found
            if (realPostId.startsWith('PENDING_')) {
              console.log('[Get Late Posts] ⚠️ Skipping API call - no real post ID available for:', realPostId);
              continue;
            }
            
            try {
              console.log('[Get Late Posts] Calling Late API with ID:', realPostId);
              lateApiPostData = await getPostStatus(realPostId);
              console.log('[Get Late Posts] ✓ Fetched status from Late API for post:', realPostId);
              
              // Extract status and published_at from Late API response
              const extractedStatus = lateApiPostData.status 
                || lateApiPostData.data?.status 
                || lateApiPostData.post?.status
                || lateApiPostData.data?.post?.status
                || lateApiPostData.metadata?.post?.status
                || status;
              
              const extractedPublishedAt = lateApiPostData.publishedAt 
                || lateApiPostData.published_at 
                || lateApiPostData.data?.publishedAt
                || lateApiPostData.post?.platforms?.[0]?.publishedAt
                || lateApiPostData.data?.post?.platforms?.[0]?.publishedAt
                || lateApiPostData.metadata?.post?.platforms?.[0]?.publishedAt
                || lateApiPostData.post?.publishedAt
                || lateApiPostData.data?.post?.publishedAt;
              
              console.log('[Get Late Posts] Extracted from API - status:', extractedStatus, 'publishedAt:', extractedPublishedAt);
              
              if (extractedStatus === 'published' || extractedStatus === 'failed') {
                status = extractedStatus;
                publishedAt = extractedPublishedAt;
                shouldUpdate = true;
                console.log('[Get Late Posts] ✓ Status changed to', status, '- will update');
              }
            } catch (apiError) {
              console.error('[Get Late Posts] ❌ Failed to fetch from Late API for post', realPostId, ':', apiError.message);
              // Continue to next post if API call fails
              continue;
            }
          }
          
          // Update database if post is published or failed
          if ((status === 'published' || status === 'failed') && shouldUpdate) {
            console.log('[Get Late Posts] ===== UPDATING DATABASE =====');
            console.log('[Get Late Posts] Status:', status, 'PublishedAt:', publishedAt);
            
            // Fetch account information for human-readable metadata
            const accountInfo = [];
            // Extract platforms from nested structure
            const platforms = lateApiPostData?.platforms 
              || lateApiPostData?.post?.platforms 
              || lateApiPostData?.data?.platforms
              || lateApiPostData?.data?.post?.platforms
              || lateApiPostData?.metadata?.post?.platforms
              || localPost.metadata?.post?.platforms
              || [];
            
            console.log('[Get Late Posts] Found', platforms.length, 'platforms');
            
            if (platforms && Array.isArray(platforms) && platforms.length > 0) {
              for (const platform of platforms) {
                // Handle both direct accountId and nested accountId object
                const accountId = typeof platform.accountId === 'object' 
                  ? (platform.accountId._id || platform.accountId.id || platform.accountId)
                  : platform.accountId;
                
                if (accountId) {
                  const account = await LateAccount.findOne({
                    where: {
                      late_account_id: accountId,
                      tenant_id: tenantId
                    },
                    attributes: ['id', 'late_account_id', 'platform', 'username', 'display_name', 'account_type', 'profile_picture']
                  });
                  
                  if (account) {
                    accountInfo.push({
                      accountId: account.late_account_id,
                      platform: account.platform,
                      username: account.username,
                      displayName: account.display_name,
                      accountType: account.account_type,
                      profilePicture: account.profile_picture,
                      platformName: account.platform.charAt(0).toUpperCase() + account.platform.slice(1)
                    });
                  } else {
                    // Account not found in DB, use data from Late API
                    const platformName = platform.platform || 'unknown';
                    const accountData = typeof platform.accountId === 'object' ? platform.accountId : {};
                    accountInfo.push({
                      accountId: accountId,
                      platform: platformName,
                      username: accountData.username || platform.username || 'N/A',
                      displayName: accountData.displayName || accountData.profileData?.displayName || platform.displayName || platform.name || 'N/A',
                      accountType: accountData.accountType || 'N/A',
                      profilePicture: accountData.profilePicture || accountData.profileData?.profilePicture || 'N/A',
                      platformName: platformName.charAt(0).toUpperCase() + platformName.slice(1)
                    });
                  }
                }
              }
            }
            
            // Format metadata with human-readable account information
            const formattedMetadata = {
              ...(lateApiPostData || localPost.metadata),
              accountInfo: accountInfo,
              accountInfoFormatted: accountInfo.map(acc => 
                `${acc.platformName} - ${acc.displayName || acc.username || acc.accountId}`
              ).join(', '),
              publishedPlatforms: accountInfo.map(acc => acc.platformName).join(', '),
              originalData: lateApiPostData || localPost.metadata
            };
            
            // Update LatePost table
            const updateData = {
              status: status,
              metadata: formattedMetadata
            };
            
            if (publishedAt) {
              updateData.published_at = new Date(publishedAt);
            }
            
            console.log('[Get Late Posts] Update data:', {
              status: updateData.status,
              published_at: updateData.published_at,
              has_metadata: !!updateData.metadata
            });
            
            try {
              await localPost.update(updateData);
              console.log('[Get Late Posts] ✓✓✓ SUCCESSFULLY UPDATED LatePost ID:', localPost.id);
              
              // Verify the update
              await localPost.reload();
              console.log('[Get Late Posts] Verified - New status:', localPost.status, 'New published_at:', localPost.published_at);
            } catch (updateError) {
              console.error('[Get Late Posts] ❌❌❌ UPDATE FAILED:', updateError.message);
              console.error('[Get Late Posts] Update error stack:', updateError.stack);
              throw updateError; // Re-throw to be caught by outer catch
            }
            
            // Reload to get updated data
            await localPost.reload({
              include: [{
                model: Post,
                as: 'post',
                required: false
              }]
            });

            // Update Post status if published
            if (status === 'published' && localPost.post_id) {
              const post = await Post.findOne({
                where: {
                  post_id: localPost.post_id,
                  tenant_id: tenantId
                }
              });
              if (post && post.status !== 'published') {
                await post.update({ status: 'published' });
                console.log('[Get Late Posts] ✓ Updated Post status to published for post_id:', post.post_id);
              }
            }
          } else {
            console.log('[Get Late Posts] No update needed - status:', status, 'shouldUpdate:', shouldUpdate);
          }
        } catch (error) {
          console.error('[Get Late Posts] ❌❌❌ ERROR processing post', localPost.late_post_id, ':', error.message);
          console.error('[Get Late Posts] Error stack:', error.stack);
          // Continue with other posts even if one fails
        }
      }
      
      console.log('[Get Late Posts] ✓ Completed checking posts with Late API');
    }

    // STEP 5: Reload all posts from database to get updated data
    console.log('[Get Late Posts] Step 5: Reloading all posts from database...');
    const updatedLatePosts = await LatePost.findAll({
      where,
      order: [['scheduled_for', 'DESC']],
      include: [
        {
          model: Post,
          as: 'post',
          required: false,
          attributes: ['post_id', 'post_name', 'post_type', 'description', 'status', 'scheduled_time', 'created_at', 'created_by', 'platforms']
        },
        {
          model: User,
          as: 'creator',
          attributes: ['id', 'name', 'email'],
          required: false
        }
      ]
    });

    // Format all date fields to UTC ISO strings with proper null handling
    // Also format metadata to include human-readable account information
    const formattedLatePosts = updatedLatePosts.map(latePost => {
      const formatted = latePost.toJSON ? latePost.toJSON() : { ...latePost };
      
      // Helper function to safely format dates
      const formatDate = (date) => {
        if (!date) return null;
        try {
          const dateObj = date instanceof Date ? date : new Date(date);
          if (isNaN(dateObj.getTime())) return null;
          return dateObj.toISOString();
        } catch (error) {
          console.warn('[Get Late Posts] Error formatting date:', date, error.message);
          return null;
        }
      };
      
      // Convert all date fields to UTC ISO strings
      formatted.scheduled_for = formatDate(formatted.scheduled_for);
      formatted.published_at = formatDate(formatted.published_at);
      formatted.created_at = formatDate(formatted.created_at);
      formatted.updated_at = formatDate(formatted.updated_at);
      
      // Format dates in nested post object and add more details
      if (formatted.post) {
        formatted.post.scheduled_time = formatDate(formatted.post?.scheduled_time);
        formatted.post.created_at = formatDate(formatted.post?.created_at);
        // Ensure all post fields are included
        formatted.post = {
          post_id: formatted.post.post_id,
          post_name: formatted.post.post_name,
          post_type: formatted.post.post_type,
          description: formatted.post.description,
          status: formatted.post.status,
          platforms: formatted.post.platforms || [],
          scheduled_time: formatted.post.scheduled_time,
          created_at: formatted.post.created_at,
          created_by: formatted.post.created_by
        };
      }
      
      // Format metadata to extract account info and platform post URLs
      if (formatted.metadata) {
        // Extract account info and post URLs from nested post structure
        const accountInfo = [];
        const platformPostUrls = [];
        
        // Extract from nested post structure
        if (formatted.metadata.post?.platforms && Array.isArray(formatted.metadata.post.platforms)) {
          for (const platform of formatted.metadata.post.platforms) {
            // Extract account information
            const accountId = typeof platform.accountId === 'object' 
              ? (platform.accountId._id || platform.accountId.id || platform.accountId)
              : platform.accountId;
            
            if (accountId) {
              const accountData = typeof platform.accountId === 'object' ? platform.accountId : {};
              const platformName = (platform.platform || 'Unknown').charAt(0).toUpperCase() + (platform.platform || 'unknown').slice(1);
              
              accountInfo.push({
                platform: platform.platform || 'unknown',
                platformName: platformName,
                accountId: accountId,
                username: accountData.username || platform.username || 'N/A',
                displayName: accountData.displayName || accountData.profileData?.displayName || platform.displayName || 'N/A',
                accountType: accountData.accountType || 'N/A',
                profilePicture: accountData.profilePicture || accountData.profileData?.profilePicture || null
              });
              
              // Extract platform post URL
              if (platform.platformPostUrl) {
                platformPostUrls.push({
                  platform: platform.platform || 'unknown',
                  platformName: platformName,
                  url: platform.platformPostUrl,
                  postId: platform.platformPostId || null
                });
              }
            }
          }
        }
        
        // If metadata already has formatted account info (from sync), use it
        if (formatted.metadata.accountInfo && formatted.metadata.accountInfo.length > 0) {
          // Use existing account info but ensure it's properly formatted
          accountInfo.length = 0; // Clear and use existing
          accountInfo.push(...formatted.metadata.accountInfo.map(acc => ({
            platform: acc.platform,
            platformName: acc.platformName || (acc.platform ? acc.platform.charAt(0).toUpperCase() + acc.platform.slice(1) : 'Unknown'),
            accountId: acc.accountId,
            username: acc.username,
            displayName: acc.displayName,
            accountType: acc.accountType,
            profilePicture: acc.profilePicture
          })));
        }
        
        // Store simplified metadata structure
        formatted.metadata = {
          accountInfo: accountInfo.length > 0 ? accountInfo : null,
          platformPostUrls: platformPostUrls.length > 0 ? platformPostUrls : null
        };
      }
      
      // Add account info and platform post URLs at the top level for easy access
      formatted.accountInfo = formatted.metadata?.accountInfo || null;
      formatted.platformPostUrls = formatted.metadata?.platformPostUrls || null;
      
      return formatted;
    });

    // Return formatted results with clear structure
    const responseData = {
      success: true,
      data: formattedLatePosts,
      count: formattedLatePosts.length
    };

    return res.status(200).json(responseData);
  } catch (error) {
    console.error('Error fetching posts:', error);
    return res.status(500).json({
      success: false,
      message: 'Internal server error',
      error: error.message
    });
  }
};

const getLateAnalytics = async (req, res) => {
  try {
    const tenantId = req.tenant?.id || req.user?.tenant_id;
    if (!tenantId) {
      return res.status(400).json({
        success: false,
        message: 'Tenant ID is required'
      });
    }

    // Get analytics from Late API
    const payload = await getAnalytics(req.query);

    // Determine analytics type
    let analyticsType = 'general';
    let lateProfileId = null;
    let lateAccountId = null;
    let latePostId = null;

    if (req.query.profileId) {
      analyticsType = 'profile';
      lateProfileId = req.query.profileId;
    } else if (req.query.accountId) {
      analyticsType = 'account';
      lateAccountId = req.query.accountId;
    } else if (req.query.postId) {
      analyticsType = 'post';
      latePostId = req.query.postId;
    }

    // Store analytics in our database
    try {
      await LateAnalytics.create({
        tenant_id: tenantId,
        late_profile_id: lateProfileId,
        late_account_id: lateAccountId,
        late_post_id: latePostId,
        analytics_type: analyticsType,
        metrics: payload.metrics || payload.data?.metrics || payload,
        period_start: req.query.startDate ? new Date(req.query.startDate) : null,
        period_end: req.query.endDate ? new Date(req.query.endDate) : null,
        metadata: payload
      });
    } catch (dbError) {
      // Log but don't fail the request if DB save fails
      console.error('Error saving analytics to database:', dbError);
    }

    return res.status(200).json({
      success: true,
      data: payload
    });
  } catch (error) {
    console.error('Error fetching analytics:', error);
    return handleLateApiError(res, error);
  }
};

// Get all profiles for the tenant
const getLateProfiles = async (req, res) => {
  try {
    const tenantId = req.tenant?.id || req.user?.tenant_id;
    if (!tenantId) {
      return res.status(400).json({
        success: false,
        message: 'Tenant ID is required'
      });
    }

    const profiles = await LateProfile.findAll({
      where: {
        tenant_id: tenantId,
        is_active: true
      },
      order: [['created_at', 'DESC']]
    });

    return res.status(200).json({
      success: true,
      data: profiles
    });
  } catch (error) {
    console.error('Error fetching profiles:', error);
    return res.status(500).json({
      success: false,
      message: 'Internal server error'
    });
  }
};

// Get a specific profile by ID
const getLateProfileById = async (req, res) => {
  try {
    const tenantId = req.tenant?.id || req.user?.tenant_id;
    const { id } = req.params;

    const profile = await LateProfile.findOne({
      where: {
        id,
        tenant_id: tenantId
      },
      include: [{
        model: LateAccount,
        as: 'accounts',
        where: { is_active: true },
        required: false
      }]
    });

    if (!profile) {
      return res.status(404).json({
        success: false,
        message: 'Profile not found'
      });
    }

    return res.status(200).json({
      success: true,
      data: profile
    });
  } catch (error) {
    console.error('Error fetching profile:', error);
    return res.status(500).json({
      success: false,
      message: 'Internal server error'
    });
  }
};

// Get all accounts for the tenant
const getLateAccounts = async (req, res) => {
  try {
    const tenantId = req.tenant?.id || req.user?.tenant_id;
    if (!tenantId) {
      return res.status(400).json({
        success: false,
        message: 'Tenant ID is required'
      });
    }

    const where = {
      tenant_id: tenantId
    };

    // Optional filters
    if (req.query.profileId) {
      where.late_profile_id = req.query.profileId;
    }
    if (req.query.platform) {
      where.platform = req.query.platform;
    }
    if (req.query.is_active !== undefined) {
      where.is_active = req.query.is_active === 'true';
    }

    const accounts = await LateAccount.findAll({
      where,
      order: [['connected_at', 'DESC']]
    });

    return res.status(200).json({
      success: true,
      data: accounts
    });
  } catch (error) {
    console.error('Error fetching accounts:', error);
    return res.status(500).json({
      success: false,
      message: 'Internal server error'
    });
  }
};

// Get a specific account by ID
const getLateAccountById = async (req, res) => {
  try {
    const tenantId = req.tenant?.id || req.user?.tenant_id;
    const { accountId } = req.params;

    const account = await LateAccount.findOne({
      where: {
        id: accountId,
        tenant_id: tenantId
      }
    });

    if (!account) {
      return res.status(404).json({
        success: false,
        message: 'Account not found'
      });
    }

    return res.status(200).json({
      success: true,
      data: account
    });
  } catch (error) {
    console.error('Error fetching account:', error);
    return res.status(500).json({
      success: false,
      message: 'Internal server error'
    });
  }
};

// Get all accounts for a specific profile
const getProfileAccounts = async (req, res) => {
  try {
    const tenantId = req.tenant?.id || req.user?.tenant_id;
    const { profileId } = req.params;

    // Verify profile belongs to tenant
    const profile = await LateProfile.findOne({
      where: {
        id: profileId,
        tenant_id: tenantId
      }
    });

    if (!profile) {
      return res.status(404).json({
        success: false,
        message: 'Profile not found'
      });
    }

    const accounts = await LateAccount.findAll({
      where: {
        tenant_id: tenantId,
        late_profile_id: profile.late_profile_id,
        is_active: true
      },
      order: [['connected_at', 'DESC']]
    });

    return res.status(200).json({
      success: true,
      data: accounts
    });
  } catch (error) {
    console.error('Error fetching profile accounts:', error);
    return res.status(500).json({
      success: false,
      message: 'Internal server error'
    });
  }
};

// Delete profile
const deleteLateProfile = async (req, res) => {
  try {
    const tenantId = req.tenant?.id || req.user?.tenant_id;
    const { id } = req.params;

    // Find profile in our database
    const profile = await LateProfile.findOne({
      where: {
        id,
        tenant_id: tenantId
      }
    });

    if (!profile) {
      return res.status(404).json({
        success: false,
        message: 'Profile not found'
      });
    }

    // Delete from Late API
    try {
      await deleteProfile(profile.late_profile_id);
    } catch (lateError) {
      // If Late API fails, still delete from our DB
      console.error('Error deleting from Late API:', lateError);
    }

    // Mark as inactive in our database (soft delete)
    await profile.update({ is_active: false });

    // Also mark related accounts as inactive
    await LateAccount.update(
      { is_active: false },
      {
        where: {
          tenant_id: tenantId,
          late_profile_id: profile.late_profile_id
        }
      }
    );

    return res.status(200).json({
      success: true,
      message: 'Profile deleted successfully'
    });
  } catch (error) {
    console.error('Error deleting profile:', error);
    return handleLateApiError(res, error);
  }
};

module.exports = {
  createLateProfile,
  getLateProfiles,
  getLateProfileById,
  deleteLateProfile,
  getProfileAccounts,
  initiateChannelConnectionHandler,
  handleChannelConnectionCallback,
  completeChannelConnectionHandler,
  connectBluesky,
  selectLinkedInOrg,
  getLateAccounts,
  getLateAccountById,
  updateAccountMetadata,
  disconnectAccountHandler,
  cloneChannelConnection,
  publishLatePost,
  getLatePosts,
  getLatePostStatus,
  rescheduleLatePost,
  getLateAnalytics
};


