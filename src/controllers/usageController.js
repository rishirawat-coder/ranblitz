const { PlanUsage, Subscription } = require('../models');
const { getCurrentUTC } = require('../utils/dateUtils');
const { Op } = require('sequelize');

/**
 * Get current usage for a tenant
 */
const getUsage = async (req, res) => {
  try {
    const { tenantId } = req.params;
    const tenantIdInt = parseInt(tenantId, 10);

    // Verify tenant access (tenantScopeMiddleware ensures user can only access their tenant)
    if (req.user.tenant_id !== tenantIdInt) {
      return res.status(403).json({ message: 'Access denied to this tenant' });
    }

    // Get subscription for the tenant
    const subscription = await Subscription.findOne({
      where: { tenant_id: tenantIdInt },
      order: [['created_at', 'DESC']]
    });

    if (!subscription) {
      return res.status(404).json({ message: 'Subscription not found for this tenant' });
    }

    // Get latest usage record - usage is tenant-based
    const usage = await PlanUsage.findOne({
      where: { tenant_id: tenantIdInt },
      order: [['reset_date', 'DESC']]
    });

    if (!usage) {
      return res.status(404).json({ message: 'Usage record not found' });
    }

    // Return usage with limits from subscription
    res.status(200).json({
      usage: {
        posts_used: usage.posts_used,
        social_accounts_used: usage.social_accounts_used,
        storage_used_mb: usage.storage_used_mb,
        no_of_tenant: usage.no_of_tenant,
        reset_date: usage.reset_date
      },
      limits: {
        max_posts_per_month: subscription.max_posts_per_month,
        max_social_accounts: subscription.max_social_accounts,
        storage_limit_mb: subscription.storage_limit_mb,
        no_of_tenant: subscription.no_of_tenant
      },
      remaining: {
        posts_remaining: subscription.max_posts_per_month === 'unlimited' 
          ? null 
          : Math.max(0, parseInt(subscription.max_posts_per_month, 10) - parseInt(usage.posts_used || '0', 10)),
        social_accounts_remaining: Math.max(0, subscription.max_social_accounts - usage.social_accounts_used),
        storage_remaining_mb: Math.max(0, subscription.storage_limit_mb - usage.storage_used_mb),
        tenants_remaining: subscription.no_of_tenant != null
          ? Math.max(0, subscription.no_of_tenant - usage.no_of_tenant)
          : null
      }
    });
  } catch (error) {
    console.error('Get usage error:', error);
    res.status(500).json({ message: 'Internal server error' });
  }
};

/**
 * Update usage after post or upload
 */
const updateUsage = async (req, res) => {
  try {
    const { tenantId } = req.params;
    const tenantIdInt = parseInt(tenantId, 10);
    const { 
      posts_used, 
      social_accounts_used, 
      storage_used_mb,
      no_of_tenant 
    } = req.body;

    // Verify tenant access
    if (req.user.tenant_id !== tenantIdInt) {
      return res.status(403).json({ message: 'Access denied to this tenant' });
    }

    // Get subscription for the tenant
    const subscription = await Subscription.findOne({
      where: { tenant_id: tenantIdInt },
      order: [['created_at', 'DESC']]
    });

    if (!subscription) {
      return res.status(404).json({ message: 'Subscription not found for this tenant' });
    }

    // Check if we need to reset usage (new billing cycle) - usage is tenant-based
    const currentUsage = await PlanUsage.findOne({
      where: { tenant_id: tenantIdInt },
      order: [['reset_date', 'DESC']]
    });

    const now = getCurrentUTC();
    let usage = currentUsage;

    // Check if we need to reset (monthly or yearly based on billing cycle)
    const resetNeeded = !currentUsage || shouldResetUsage(
      currentUsage.reset_date,
      subscription.billing_cycle,
      subscription.start_date
    );

    if (resetNeeded) {
      // Create new usage record for new billing cycle - usage is tenant-based
      usage = await PlanUsage.create({
        tenant_id: tenantIdInt,
        posts_used: '',
        social_accounts_used: currentUsage?.social_accounts_used || 0,
        storage_used_mb: currentUsage?.storage_used_mb || 0,
        no_of_tenant: currentUsage?.no_of_tenant || 0,
        reset_date: now
      });
    }

    // Update usage
    const updateData = {};
    if (posts_used !== undefined) updateData.posts_used = posts_used;
    if (social_accounts_used !== undefined) updateData.social_accounts_used = social_accounts_used;
    if (storage_used_mb !== undefined) updateData.storage_used_mb = storage_used_mb;
    if (no_of_tenant !== undefined) updateData.no_of_tenant = no_of_tenant;

    await usage.update(updateData);

    res.status(200).json({ 
      message: 'Usage updated successfully',
      usage 
    });
  } catch (error) {
    console.error('Update usage error:', error);
    res.status(500).json({ message: 'Internal server error', error: error.message });
  }
};

/**
 * Increment usage (for posts, team members, etc.)
 */
const incrementUsage = async (req, res) => {
  try {
    const { tenantId } = req.params;
    const tenantIdInt = parseInt(tenantId, 10);
    const { 
      posts_increment = 0,
      social_accounts_increment = 0,
      storage_mb_increment = 0,
      no_of_tenant_increment = 0
    } = req.body;

    // Verify tenant access
    if (req.user.tenant_id !== tenantIdInt) {
      return res.status(403).json({ message: 'Access denied to this tenant' });
    }

    // Get subscription for the tenant
    const subscription = await Subscription.findOne({
      where: { tenant_id: tenantIdInt },
      order: [['created_at', 'DESC']]
    });

    if (!subscription) {
      return res.status(404).json({ message: 'Subscription not found for this tenant' });
    }

    // Get or create usage record - usage is tenant-based
    let usage = await PlanUsage.findOne({
      where: { tenant_id: tenantIdInt },
      order: [['reset_date', 'DESC']]
    });

    const now = getCurrentUTC();

    // Check if we need to reset
    const resetNeeded = !usage || shouldResetUsage(
      usage.reset_date,
      subscription.billing_cycle,
      subscription.start_date
    );

    if (resetNeeded) {
      usage = await PlanUsage.create({
        tenant_id: tenantIdInt,
        posts_used: '',
        social_accounts_used: usage?.social_accounts_used || 0,
        storage_used_mb: usage?.storage_used_mb || 0,
        no_of_tenant: usage?.no_of_tenant || 0,
        reset_date: now
      });
    }

    // Increment values
    const currentPostsUsed = parseInt(usage.posts_used || '0', 10);
    const newPostsUsed = currentPostsUsed + posts_increment;
    const newSocialAccountsUsed = usage.social_accounts_used + social_accounts_increment;
    const newStorageUsed = usage.storage_used_mb + storage_mb_increment;
    const newTenantCount = usage.no_of_tenant + no_of_tenant_increment;

    // Check limits
    if (subscription.max_posts_per_month !== 'unlimited') {
      const limit = parseInt(subscription.max_posts_per_month, 10);
      if (!isNaN(limit) && newPostsUsed > limit) {
        return res.status(400).json({ 
          message: 'Post limit exceeded',
          limit: subscription.max_posts_per_month,
          current: currentPostsUsed,
          requested: posts_increment
        });
      }
    }

    if (newSocialAccountsUsed > subscription.max_social_accounts) {
      return res.status(400).json({ 
        message: 'Social account limit exceeded',
        limit: subscription.max_social_accounts,
        current: usage.social_accounts_used,
        requested: social_accounts_increment
      });
    }

    if (newStorageUsed > subscription.storage_limit_mb) {
      return res.status(400).json({ 
        message: 'Storage limit exceeded',
        limit: subscription.storage_limit_mb,
        current: usage.storage_used_mb,
        requested: storage_mb_increment
      });
    }

    if (
      subscription.no_of_tenant != null &&
      newTenantCount > subscription.no_of_tenant
    ) {
      return res.status(400).json({ 
        message: 'Tenant limit exceeded',
        limit: subscription.no_of_tenant,
        current: usage.no_of_tenant,
        requested: no_of_tenant_increment
      });
    }

    // Update usage
    await usage.update({
      posts_used: String(newPostsUsed),
      social_accounts_used: newSocialAccountsUsed,
      storage_used_mb: newStorageUsed,
      no_of_tenant: newTenantCount
    });

    res.status(200).json({ 
      message: 'Usage incremented successfully',
      usage 
    });
  } catch (error) {
    console.error('Increment usage error:', error);
    res.status(500).json({ message: 'Internal server error', error: error.message });
  }
};

/**
 * Helper function to check if usage should be reset
 */
function shouldResetUsage(resetDate, billingCycle, startDate) {
  if (!resetDate) return true;

  const now = getCurrentUTC();
  const resetTime = new Date(resetDate);

  if (billingCycle === 'Monthly') {
    // Reset monthly: check if we're in a new month
    return now.getMonth() !== resetTime.getMonth() || 
           now.getFullYear() !== resetTime.getFullYear();
  } else if (billingCycle === 'Yearly') {
    // Reset yearly: check if we're in a new year
    return now.getFullYear() !== resetTime.getFullYear();
  }

  return false;
}

module.exports = {
  getUsage,
  updateUsage,
  incrementUsage
};


