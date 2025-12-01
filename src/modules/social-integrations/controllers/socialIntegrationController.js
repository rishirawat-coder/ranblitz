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
const { LateProfile, LateAccount, LatePost, LateAnalytics, User, Post, PostAttachment } = require('../../../models');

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

    // Determine scheduledFor - prioritize request body, then post.scheduled_time
    let scheduledFor = null;
    if (req.body.scheduledFor) {
      scheduledFor = new Date(req.body.scheduledFor).toISOString();
    } else if (post.scheduled_time) {
      scheduledFor = post.scheduled_time.toISOString();
    }

    // Build payload, only including fields that have values
    const latePayload = {
      content: post.description || '',
      platforms: platforms
    };

    // Only add scheduledFor if it's provided
    if (scheduledFor) {
      latePayload.scheduledFor = scheduledFor;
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
      
      // Generate a temporary ID for database storage
      latePostId = 'PENDING_' + Date.now() + '_' + post.post_id;
      console.log('[Late API Request] Using temporary late_post_id for database:', latePostId);
      
      // Create a minimal payload for database storage
      payload = {
        _id: latePostId,
        status: 'pending',
        error: lateApiError.message,
        scheduled: false
      };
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
        scheduledFor: scheduledFor,
        platforms_count: platforms.length
      });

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
        status: lateApiSuccess ? 'scheduled' : 'pending', // Set status based on Late API success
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
        // Update existing record with all scheduled details
        console.log('[Late Post Save] Found existing record (ID: ' + latePost.id + '), updating with scheduled details...');
        await latePost.update({
          late_post_id: latePostId,
          late_profile_id: lateProfileId,
          content: post.description || latePost.content,
          platforms: latePayload.platforms || latePost.platforms || [],
          scheduled_for: scheduledFor ? new Date(scheduledFor) : latePost.scheduled_for,
          status: 'scheduled', // Always set status to scheduled when updating
          media_items: mediaItems.length > 0 ? mediaItems : latePost.media_items,
          metadata: payload || latePost.metadata || {}
        });
        created = false;
        console.log('[Late Post Save] ✓ Updated existing LatePost record with scheduled details');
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
            // Update with all scheduled details including status
            await latePost.update({
              ...latePostData,
              status: 'scheduled' // Ensure status is set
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

      // Update Post status to scheduled if it was draft
      if (post.status === 'draft') {
        await post.update({ status: 'scheduled' });
        console.log('[Late Post Save] Updated Post status to scheduled');
      }

      console.log('[Late Post Save] ===== Database save completed successfully =====');
      
      // Determine response message based on Late API success
      const responseMessage = lateApiSuccess 
        ? 'Post scheduled successfully via Late and saved to database'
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
          status: 'scheduled',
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

// Get all posts - fetches from Late API and syncs with local database
const getLatePosts = async (req, res) => {
  try {
    const tenantId = req.tenant?.id || req.user?.tenant_id;
    if (!tenantId) {
      return res.status(400).json({
        success: false,
        message: 'Tenant ID is required'
      });
    }

    // Build query parameters for Late API
    const lateApiQuery = {};
    
    // Map query parameters to Late API format
    if (req.query.page) lateApiQuery.page = req.query.page;
    if (req.query.limit) lateApiQuery.limit = Math.min(parseInt(req.query.limit) || 10, 100); // Max 100
    if (req.query.status) lateApiQuery.status = req.query.status;
    if (req.query.platform) lateApiQuery.platform = req.query.platform;
    if (req.query.profileId) lateApiQuery.profileId = req.query.profileId;
    if (req.query.createdBy) lateApiQuery.createdBy = req.query.createdBy;
    if (req.query.dateFrom) lateApiQuery.dateFrom = req.query.dateFrom;
    if (req.query.dateTo) lateApiQuery.dateTo = req.query.dateTo;
    if (req.query.includeHidden !== undefined) lateApiQuery.includeHidden = req.query.includeHidden === 'true';

    console.log('[Get Late Posts] Fetching from Late API with query:', lateApiQuery);

    // Fetch posts from Late API
    let lateApiPosts = [];
    let lateApiResponse = null;
    try {
      lateApiResponse = await getPosts(lateApiQuery);
      console.log('[Get Late Posts] ✓ Fetched posts from Late API');
      
      // Extract posts array from response (handle different response structures)
      lateApiPosts = lateApiResponse.posts || lateApiResponse.data?.posts || lateApiResponse.data || 
                     (Array.isArray(lateApiResponse) ? lateApiResponse : []);
      
      console.log('[Get Late Posts] Found', lateApiPosts.length, 'posts from Late API');
    } catch (lateApiError) {
      console.error('[Get Late Posts] Failed to fetch from Late API:', lateApiError.message);
      // Continue with local database query if Late API fails
    }

    // Also query local database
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

    // Sync Late API posts with local database
    if (lateApiPosts.length > 0) {
      console.log('[Get Late Posts] Syncing', lateApiPosts.length, 'posts from Late API with local database...');
      
      for (const lateApiPost of lateApiPosts) {
        const latePostId = lateApiPost._id || lateApiPost.id;
        if (!latePostId) continue;

        try {
          // Find local record by late_post_id
          const localPost = await LatePost.findOne({
            where: {
              late_post_id: latePostId,
              tenant_id: tenantId
            }
          });

          if (localPost) {
            // Update local record with latest status from Late API
            const status = lateApiPost.status || localPost.status;
            const publishedAt = lateApiPost.publishedAt || lateApiPost.published_at;
            
            await localPost.update({
              status: status,
              published_at: publishedAt ? new Date(publishedAt) : localPost.published_at,
              metadata: lateApiPost // Store full Late API response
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
              }
            }
          }
        } catch (syncError) {
          console.error('[Get Late Posts] Error syncing post', latePostId, ':', syncError.message);
        }
      }
      console.log('[Get Late Posts] ✓ Sync completed');
    }

    // Return combined results - prioritize Late API data if available, otherwise use local
    const responseData = {
      success: true,
      data: localLatePosts,
      pagination: lateApiResponse?.pagination || null,
      meta: lateApiResponse?.meta || null
    };

    // If we got data from Late API, include it in response
    if (lateApiResponse) {
      responseData.lateApiData = {
        posts: lateApiPosts,
        total: lateApiResponse.total || lateApiPosts.length,
        page: lateApiResponse.page || lateApiQuery.page || 1,
        limit: lateApiResponse.limit || lateApiQuery.limit || 10
      };
    }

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


