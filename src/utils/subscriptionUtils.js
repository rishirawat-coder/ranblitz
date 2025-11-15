const { Subscription, Plan, PlanUsage, Tenant } = require('../models');
const { getCurrentUTC } = require('./dateUtils');
const { Op } = require('sequelize');

/**
 * Assign default free plan to a tenant
 * Creates subscription and plan usage records
 * @param {number} tenantId - Tenant ID
 * @returns {Promise<Object>} Created subscription object
 */
const assignDefaultFreePlan = async (tenantId) => {
  try {
    // Check if tenant already has a subscription
    const existingSubscription = await Subscription.findOne({
      where: {
        tenant_id: tenantId,
        status: { [Op.in]: ['Active', 'Trial', 'Upcoming'] }
      }
    });

    if (existingSubscription) {
      console.log(`Tenant ${tenantId} already has an active subscription. Skipping default plan assignment.`);
      return existingSubscription;
    }

    // Find the default free plan
    const freePlan = await Plan.findOne({
      where: {
        plan_type: 'Free',
        is_active: true
      },
      order: [['created_at', 'ASC']] // Get the first free plan if multiple exist
    });

    if (!freePlan) {
      console.warn(`No active free plan found. Tenant ${tenantId} will not have a subscription.`);
      return null;
    }

    // Get tenant to use its creation date as start date
    const tenant = await Tenant.findByPk(tenantId);
    if (!tenant) {
      console.warn(`Tenant ${tenantId} not found. Using current date as start date.`);
    }

    // For free plans: use tenant creation date, no trial, no expiration
    const startDate = tenant?.created_at ? new Date(tenant.created_at) : getCurrentUTC();
    // Free plans don't expire - set end_date to null
    const endDate = null;
    const renewalDate = null;
    // Free plans don't have trials
    const trialEndDate = null;
    const trialDays = 0; // Free plans always have 0 trial days

    // Create subscription with snapshot of plan data
    const subscription = await Subscription.create({
      tenant_id: tenantId,
      plan_id: freePlan.id,
      plan_name: freePlan.plan_name,
      plan_type: freePlan.plan_type,
      price: freePlan.price,
      currency: freePlan.currency || 'USD',
      billing_cycle: freePlan.billing_cycle,
      trial_days: trialDays, // Always 0 for free plans
      max_social_accounts: freePlan.max_social_accounts,
      max_posts_per_month: freePlan.max_posts_per_month,
      no_of_tenant: freePlan.no_of_tenant,
      supported_channels: freePlan.supported_channels,
      storage_limit_mb: freePlan.storage_limit_mb,
      enable_ai_features: freePlan.enable_ai_features,
      enable_approval_workflow: freePlan.enable_approval_workflow,
      enable_advanced_analytics: freePlan.enable_advanced_analytics,
      enable_inbox: freePlan.enable_inbox,
      enable_review_management: freePlan.enable_review_management,
      custom_domain_support: freePlan.custom_domain_support,
      start_date: startDate,
      end_date: endDate, // null - free plans don't expire
      renewal_date: renewalDate, // null - free plans don't expire
      status: 'Active', // Free plans are always Active (no trial)
      auto_renew: false, // Free plans don't auto-renew
      payment_gateway: null,
      transaction_id: null,
      trial_end_date: trialEndDate, // null - free plans don't have trials
      provider: 'manual'
    });

    // Create initial usage record - usage is tenant-based, created during signup
    await PlanUsage.create({
      tenant_id: tenantId,
      posts_used: '',
      social_accounts_used: 0,
      storage_used_mb: 0,
      no_of_tenant: 0,
      reset_date: startDate
    });

    console.log(`Default free plan assigned to tenant ${tenantId}. Subscription ID: ${subscription.id}`);
    return subscription;
  } catch (error) {
    console.error(`Error assigning default free plan to tenant ${tenantId}:`, error);
    // Don't throw error - allow registration to continue even if subscription creation fails
    // This prevents registration from failing if there's a subscription issue
    return null;
  }
};

module.exports = {
  assignDefaultFreePlan
};

