const { Subscription, PlanUsage, Tenant, User } = require('../models');
const { Op } = require('sequelize');
const { getCurrentUTC } = require('../utils/dateUtils');
const { DEFAULT_ROLES } = require('../constants/roles');

/**
 * Middleware to check subscription limits before allowing an operation
 * @param {string} limitType - Type of limit to check ('tenant_creation', 'posts', 'social_accounts', 'storage', 'user_invitation')
 * @returns {Function} Express middleware function
 */
const checkSubscriptionLimit = (limitType) => {
  return async (req, res, next) => {
    try {
      const tenantId = req.tenant_id || req.user?.tenant_id;

      if (!tenantId) {
        return res.status(400).json({
          success: false,
          message: 'Tenant ID is required'
        });
      }

      // Get tenant to check if it's a sub-tenant
      const tenant = await Tenant.findByPk(tenantId);
      
      if (!tenant) {
        return res.status(404).json({
          success: false,
          message: 'Tenant not found'
        });
      }

      // If tenant is a sub-tenant, use parent tenant's subscription for limits
      // But each tenant (parent or sub-tenant) has its own usage record
      const effectiveTenantId = tenant.parent_tenant_id || tenantId;

      // Get active subscription from effective tenant (parent if sub-tenant)
      const subscription = await Subscription.findOne({
        where: {
          tenant_id: effectiveTenantId,
          status: { [Op.in]: ['Active', 'Trial'] }
        }
      });

      if (!subscription) {
        return res.status(403).json({
          success: false,
          message: 'No active subscription found. Please subscribe to a plan.'
        });
      }

      // Get current usage from the current tenant (each tenant has its own usage record)
      let usage = await PlanUsage.findOne({
        where: { tenant_id: tenantId },
        order: [['reset_date', 'DESC']]
      });

      const now = getCurrentUTC();

      // If usage doesn't exist, create it
      if (!usage) {
        usage = await PlanUsage.create({
          tenant_id: tenantId,
          posts_used: '',
          social_accounts_used: 0,
          storage_used_mb: 0,
          no_of_tenant: 0,
          reset_date: now
        });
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
            social_accounts_used: usage.social_accounts_used || 0,
            storage_used_mb: usage.storage_used_mb || 0,
            no_of_tenant: usage.no_of_tenant || 0,
            reset_date: now
          });
        }
      }

      // Check specific limit based on limitType
      switch (limitType) {
        case 'tenant_creation': {
          // Only parent tenants (tenants without a parent_tenant_id) can create sub-tenants
          if (tenant.parent_tenant_id !== null) {
            return res.status(403).json({
              success: false,
              message: 'Only parent tenants (tenants without a parent) can create sub-tenants'
            });
          }

          if (subscription.no_of_tenant == null) {
            // No limit set, allow creation
            break;
          }

          // For tenant creation, check parent tenant's usage (if sub-tenant, use parent's usage)
          let parentUsage = await PlanUsage.findOne({
            where: { tenant_id: effectiveTenantId },
            order: [['reset_date', 'DESC']]
          });

          // If parent usage doesn't exist, create it
          if (!parentUsage) {
            parentUsage = await PlanUsage.create({
              tenant_id: effectiveTenantId,
              posts_used: '',
              social_accounts_used: 0,
              storage_used_mb: 0,
              no_of_tenant: 0,
              reset_date: now
            });
          } else {
            // Check if we need to reset usage for parent tenant
            const resetNeeded = shouldResetUsage(
              parentUsage.reset_date,
              subscription.billing_cycle,
              subscription.start_date
            );

            if (resetNeeded) {
              parentUsage = await PlanUsage.create({
                tenant_id: effectiveTenantId,
                posts_used: '',
                social_accounts_used: parentUsage.social_accounts_used || 0,
                storage_used_mb: parentUsage.storage_used_mb || 0,
                no_of_tenant: 0, // Reset tenant count for new billing cycle
                reset_date: now
              });
            }
          }

          // Check if limit is exceeded
          // We check if (used + 1) > limit to account for the tenant we're about to create
          // If limit is 5 and used is 5, then (5 + 1) > 5 is true, so we block
          // If limit is 5 and used is 4, then (4 + 1) > 5 is false, so we allow
          const wouldExceedLimit = (parentUsage.no_of_tenant + 1) > subscription.no_of_tenant;
          
          if (wouldExceedLimit) {
            return res.status(403).json({
              success: false,
              message: 'Tenant creation limit exceeded for this billing cycle',
              limit: subscription.no_of_tenant,
              used: parentUsage.no_of_tenant,
              remaining: Math.max(0, subscription.no_of_tenant - parentUsage.no_of_tenant)
            });
          }
          break;
        }
        case 'posts': {
          // Handle "unlimited" case
          if (subscription.max_posts_per_month !== 'unlimited') {
            const limit = parseInt(subscription.max_posts_per_month, 10);
            const postsUsed = parseInt(usage.posts_used || '0', 10);
            if (!isNaN(limit) && !isNaN(postsUsed) && postsUsed >= limit) {
              return res.status(403).json({
                success: false,
                message: 'Post limit exceeded for this billing cycle',
                limit: subscription.max_posts_per_month,
                used: postsUsed,
                remaining: 0
              });
            }
          }
          break;
        }
        case 'social_accounts': {
          if (usage.social_accounts_used >= subscription.max_social_accounts) {
            return res.status(403).json({
              success: false,
              message: 'Social account limit exceeded',
              limit: subscription.max_social_accounts,
              used: usage.social_accounts_used,
              remaining: 0
            });
          }
          break;
        }
        case 'storage': {
          if (usage.storage_used_mb >= subscription.storage_limit_mb) {
            return res.status(403).json({
              success: false,
              message: 'Storage limit exceeded',
              limit: subscription.storage_limit_mb,
              used: usage.storage_used_mb,
              remaining: 0
            });
          }
          break;
        }
        case 'user_invitation': {
          // Only admins and managers can invite members

          // Check if subscription has no_of_tenant limit > 0
          // This limit represents the maximum number of users/members allowed in the tenant
          if (subscription.no_of_tenant == null || subscription.no_of_tenant <= 0) {
            return res.status(403).json({
              success: false,
              message: 'User invitations are not available. Your subscription plan does not include member invitations (no_of_tenant limit must be greater than 0).',
              limit: subscription.no_of_tenant,
              used: 0
            });
          }

          // Count actual users in the tenant (not sub-tenants)
          const currentUserCount = await User.count({
            where: {
              tenant_id: tenantId,
              is_active: true
            }
          });
          
          // Check if adding one more user would exceed the limit
          // The limit includes the current user, so we check if (current + 1) > limit
          if ((currentUserCount + 1) > subscription.no_of_tenant) {
            return res.status(403).json({
              success: false,
              message: 'User invitation limit exceeded. You have reached the maximum number of members allowed for your subscription plan.',
              limit: subscription.no_of_tenant,
              used: currentUserCount,
              remaining: Math.max(0, subscription.no_of_tenant - currentUserCount)
            });
          }

          break;
        }
        default:
          return res.status(400).json({
            success: false,
            message: `Invalid limit type: ${limitType}`
          });
      }

      // Attach subscription and usage to request for use in controller
      req.subscription = subscription;
      req.usage = usage;

      next();
    } catch (error) {
      console.error('Check subscription limit error:', error);
      res.status(500).json({
        success: false,
        message: 'Internal server error'
      });
    }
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
    // Reset if it's been more than a month since reset_date
    const monthsDiff = (now.getFullYear() - reset.getFullYear()) * 12 + 
                       (now.getMonth() - reset.getMonth());
    return monthsDiff >= 1;
  } else if (billingCycle === 'Yearly') {
    // Reset if it's been more than a year since reset_date
    const yearsDiff = now.getFullYear() - reset.getFullYear();
    return yearsDiff >= 1;
  }

  return false;
}

module.exports = {
  checkSubscriptionLimit
};

