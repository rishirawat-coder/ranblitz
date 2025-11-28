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
const { LateProfile, LateAccount, LatePost, LateAnalytics, User, Post } = require('../../../models');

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

    // Find the post in our system
    const post = await Post.findOne({
      where: {
        post_id: postId,
        tenant_id: tenantId
      }
    });

    if (!post) {
      return res.status(404).json({
        success: false,
        message: 'Post not found. Please create the post first using /posts endpoint.'
      });
    }

    // Prepare Late API payload from our Post model
    const latePayload = {
      content: post.description || '',
      platforms: post.platforms.map(platform => {
        // Find Late account for this platform
        // Platform format: { platform: 'instagram', accountId: '...' }
        return typeof platform === 'string' 
          ? { platform, accountId: req.body.accountIds?.[platform] || null }
          : platform;
      }),
      scheduledFor: post.scheduled_time ? post.scheduled_time.toISOString() : req.body.scheduledFor,
      mediaItems: req.body.mediaItems || []
    };

    // Schedule post in Late API
    const payload = await publishPost(latePayload);
    
    // Extract Late post ID from response
    const latePostId = payload._id || payload.id || payload.postId || payload.data?._id || payload.data?.id;
    
    if (!latePostId) {
      console.warn('Late API response missing post ID:', payload);
      return res.status(201).json({
        success: true,
        message: 'Post scheduled successfully (not stored locally)',
        data: payload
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

    // Store Late post reference in our database
    const [latePost, created] = await LatePost.findOrCreate({
      where: {
        post_id: post.post_id,
        tenant_id: tenantId
      },
      defaults: {
        tenant_id: tenantId,
        post_id: post.post_id,
        late_post_id: latePostId,
        late_profile_id: lateProfileId || null,
        content: post.description || '',
        platforms: latePayload.platforms,
        scheduled_for: latePayload.scheduledFor ? new Date(latePayload.scheduledFor) : null,
        status: 'scheduled',
        media_items: latePayload.mediaItems || null,
        metadata: payload,
        created_by: userId || post.created_by
      }
    });

    if (!created) {
      // Update existing Late post reference
      await latePost.update({
        late_post_id: latePostId,
        late_profile_id: lateProfileId || latePost.late_profile_id,
        content: post.description || latePost.content,
        platforms: latePayload.platforms,
        scheduled_for: latePayload.scheduledFor ? new Date(latePayload.scheduledFor) : latePost.scheduled_for,
        media_items: latePayload.mediaItems || latePost.media_items,
        metadata: payload
      });
    }

    // Update Post status to scheduled if it was draft
    if (post.status === 'draft') {
      await post.update({ status: 'scheduled' });
    }

    return res.status(201).json({
      success: true,
      message: 'Post scheduled successfully via Late',
      data: {
        ...payload,
        postId: post.post_id,
        localLatePostId: latePost.id,
        latePostId: latePost.late_post_id
      }
    });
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

    // Get status from Late API
    const payload = await getPostStatus(latePost.late_post_id);

    // Update local Late post
    const status = payload.status || payload.data?.status || latePost.status;
    const publishedAt = payload.publishedAt || payload.data?.publishedAt || payload.published_at;
    
    await latePost.update({
      status: status,
      published_at: publishedAt ? new Date(publishedAt) : latePost.published_at,
      metadata: payload
    });

    // Update Post status if published
    if (post && status === 'published' && post.status !== 'published') {
      await post.update({ status: 'published' });
    }

    return res.status(200).json({
      success: true,
      data: {
        ...payload,
        post: post ? {
          post_id: post.post_id,
          post_name: post.post_name,
          status: post.status,
          scheduled_time: post.scheduled_time
        } : null,
        latePost: {
          id: latePost.id,
          late_post_id: latePost.late_post_id,
          status: latePost.status,
          scheduled_for: latePost.scheduled_for,
          published_at: latePost.published_at
        }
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

    // Reschedule in Late API
    const payload = await reschedulePost(latePost.late_post_id, {
      scheduledFor: scheduledFor
    });

    // Update in our database
    await latePost.update({
      scheduled_for: new Date(scheduledFor),
      metadata: payload
    });

    // Update Post scheduled_time
    if (post) {
      await post.update({
        scheduled_time: new Date(scheduledFor)
      });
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

// Get all posts
const getLatePosts = async (req, res) => {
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
    if (req.query.status) {
      where.status = req.query.status;
    }
    if (req.query.postId) {
      where.post_id = req.query.postId;
    }

    const latePosts = await LatePost.findAll({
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

    return res.status(200).json({
      success: true,
      data: latePosts
    });
  } catch (error) {
    console.error('Error fetching posts:', error);
    return res.status(500).json({
      success: false,
      message: 'Internal server error'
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


