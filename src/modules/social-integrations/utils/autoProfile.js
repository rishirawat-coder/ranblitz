const { LateProfile } = require('../../../models');
const { createProfile } = require('../services/lateApiService');

// Resolve Late profile ID from varied payload structures
function resolveLateProfileId(payload) {
  const candidates = [
    payload,
    payload?.profile,
    payload?.data,
    payload?.data?.profile,
    payload?.data?.data,
    payload?.data?.data?.profile
  ];

  for (const c of candidates) {
    if (!c) continue;
    if (c._id) return c._id;
    if (c.id) return c.id;
    if (c.profileId) return c.profileId;
  }
  return null;
}

/**
 * Ensure there is at least one Late profile for the given tenant.
 * - Idempotent: returns existing profile if present
 * - Non-blocking: logs errors without throwing, returns null on failure
 * @param {number} tenantId
 * @param {{ name?: string, timezone?: string }} options
 * @returns {Promise<LateProfile|null>}
 */
async function ensureTenantLateProfile(tenantId, options = {}) {
  try {
    if (!tenantId) {
      console.warn('[LateProfile] Tenant ID missing; skipping auto-create');
      return null;
    }

    // Return first active profile if one exists
    const existing = await LateProfile.findOne({
      where: { tenant_id: tenantId, is_active: true },
      order: [['created_at', 'ASC']]
    });
    if (existing) {
      return existing;
    }

    const profileName = options.name || 'Primary Profile';
    const timezone = options.timezone || process.env.DEFAULT_TIMEZONE || 'UTC';

    // Create profile in Late API
    const payload = await createProfile({ name: profileName, timezone });
    const lateProfileId = resolveLateProfileId(payload);

    if (!lateProfileId) {
      console.warn('[LateProfile] Late API response missing profile ID; not storing locally');
      return null;
    }

    // Persist locally
    const [profile] = await LateProfile.findOrCreate({
      where: {
        late_profile_id: lateProfileId,
        tenant_id: tenantId
      },
      defaults: {
        tenant_id: tenantId,
        late_profile_id: lateProfileId,
        name: profileName,
        timezone,
        metadata: payload,
        is_active: true
      }
    });

    return profile;
  } catch (error) {
    console.error('[LateProfile] Error ensuring tenant profile:', error);
    return null;
  }
}

module.exports = {
  ensureTenantLateProfile
};