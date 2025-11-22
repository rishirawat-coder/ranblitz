const { Subscription, Plan } = require('../../../models');
const { getCurrentUTC } = require('../../../utils/dateUtils');
const { Op } = require('sequelize');

/**
 * Get the last upcoming subscription's end date
 * @param {number} tenantId - Tenant ID
 * @returns {Promise<Date|null>} End date of last upcoming subscription or null
 */
const getLastUpcomingEndDate = async (tenantId) => {
  const lastUpcoming = await Subscription.findOne({
    where: {
      tenant_id: tenantId,
      status: 'Upcoming'
    },
    order: [['end_date', 'DESC']]
  });
  return lastUpcoming ? lastUpcoming.end_date : null;
};

/**
 * Activate subscription after successful recurring payment
 * This reuses the same logic as one-time payments
 * @param {Object} params - Activation parameters
 * @param {number} params.tenantId - Tenant ID
 * @param {number} params.planId - Plan ID
 * @param {Object} params.paymentResult - Payment result from gateway
 * @param {string} params.provider - Payment provider
 * @param {string} params.gatewaySubscriptionId - Gateway subscription ID
 * @param {boolean} params.isFirstPayment - Whether this is the first payment in the subscription
 * @returns {Promise<Object>} Created/updated subscription and related info
 */
const activateSubscriptionAfterPayment = async ({
  tenantId,
  planId,
  paymentResult,
  provider,
  gatewaySubscriptionId,
  isFirstPayment = false
}) => {
  // Get the plan
  const plan = await Plan.findByPk(planId);
  if (!plan) {
    throw new Error('Plan not found');
  }
  if (!plan.is_active) {
    throw new Error('Plan is not active');
  }

  // Check if user has active trial subscription (must be cancelled if purchasing paid plan)
  const activeTrialSubscription = await Subscription.findOne({
    where: {
      tenant_id: tenantId,
      status: 'Trial',
      plan_type: { [Op.ne]: 'Free' },
      price: { [Op.gt]: 0 }
    }
  });

  // If user has active trial, cancel it immediately when purchasing paid subscription
  let cancelledTrialSubscription = null;
  if (activeTrialSubscription && isFirstPayment) {
    cancelledTrialSubscription = {
      id: activeTrialSubscription.id,
      plan_name: activeTrialSubscription.plan_name,
      plan_type: activeTrialSubscription.plan_type,
      status: 'Cancelled',
      trial_end_date: activeTrialSubscription.trial_end_date
    };
    
    await activeTrialSubscription.update({
      status: 'Cancelled',
      auto_renew: false
    });
    console.log(`Cancelled active trial subscription ${activeTrialSubscription.id} for tenant ${tenantId} as user purchased paid plan`);
  }

  // Check if user has active paid subscription (non-trial)
  const activePaidSubscription = await Subscription.findOne({
    where: {
      tenant_id: tenantId,
      status: 'Active',
      plan_type: { [Op.ne]: 'Free' },
      price: { [Op.gt]: 0 },
      is_recurring: false // Only check non-recurring subscriptions
    }
  });

  // For recurring payments:
  // - First payment: Check if there's an active paid subscription to determine if upcoming
  // - Subsequent payments: Extend the existing recurring subscription
  let existingRecurringSubscription = null;
  if (!isFirstPayment) {
    existingRecurringSubscription = await Subscription.findOne({
      where: {
        tenant_id: tenantId,
        gateway_subscription_id: gatewaySubscriptionId,
        is_recurring: true
      }
    });
  }

  // If this is a renewal payment, extend the existing subscription
  if (existingRecurringSubscription) {
    const currentEndDate = new Date(existingRecurringSubscription.end_date);
    const newEndDate = plan.billing_cycle === 'Yearly'
      ? new Date(currentEndDate.getTime() + 365 * 24 * 60 * 60 * 1000)
      : new Date(currentEndDate.getTime() + 30 * 24 * 60 * 60 * 1000);

    await existingRecurringSubscription.update({
      end_date: newEndDate,
      renewal_date: newEndDate,
      status: 'Active',
      payment_status: 'Captured',
      transaction_id: paymentResult.transaction_id || paymentResult.payment_id || paymentResult.order_id
    });

    return {
      subscription: existingRecurringSubscription,
      isNew: false,
      isUpcoming: false,
      cancelledTrialSubscription: null,
      cancelledFreeSubscription: null
    };
  }

  // First payment: determine if upcoming or active
  const willBeUpcoming = activePaidSubscription !== null && isFirstPayment;

  // Track cancelled free subscription for response
  let cancelledFreeSubscription = null;

  // If creating an active subscription (not upcoming), cancel any existing free plan
  if (!willBeUpcoming && isFirstPayment) {
    const activeFreeSubscription = await Subscription.findOne({
      where: {
        tenant_id: tenantId,
        status: { [Op.in]: ['Active', 'Trial'] },
        [Op.or]: [
          { plan_type: 'Free' },
          { price: 0 }
        ]
      }
    });

    if (activeFreeSubscription) {
      cancelledFreeSubscription = {
        id: activeFreeSubscription.id,
        plan_name: activeFreeSubscription.plan_name,
        plan_type: activeFreeSubscription.plan_type
      };
      
      await activeFreeSubscription.update({
        status: 'Cancelled',
        auto_renew: false
      });
      console.log(`Cancelled free subscription ${activeFreeSubscription.id} for tenant ${tenantId} as user purchased paid plan`);
    }
  }

  let startDate, endDate, renewalDate, trialEndDate, subscriptionStatus;

  if (willBeUpcoming) {
    // Get the end date of current active subscription or last upcoming subscription
    const lastUpcomingEndDate = await getLastUpcomingEndDate(tenantId);
    const referenceEndDate = lastUpcomingEndDate || activePaidSubscription.end_date;
    
    // Start date = end date of current/last upcoming plan
    startDate = new Date(referenceEndDate);
    
    // Calculate end date based on billing cycle
    endDate = plan.billing_cycle === 'Yearly'
      ? new Date(startDate.getTime() + 365 * 24 * 60 * 60 * 1000)
      : new Date(startDate.getTime() + 30 * 24 * 60 * 60 * 1000);
    
    renewalDate = null; // Recurring subscriptions handle renewal automatically
    trialEndDate = null; // No trial for upcoming plans
    subscriptionStatus = 'Upcoming';
  } else {
    // Create active subscription
    startDate = getCurrentUTC();
    trialEndDate = null; // No trial for recurring subscriptions
    
    endDate = plan.billing_cycle === 'Yearly'
      ? new Date(startDate.getTime() + 365 * 24 * 60 * 60 * 1000)
      : new Date(startDate.getTime() + 30 * 24 * 60 * 60 * 1000);
    
    renewalDate = endDate; // For recurring, renewal date is the next billing date
    subscriptionStatus = 'Active';
  }

  // Create subscription with snapshot of plan data
  const subscription = await Subscription.create({
    tenant_id: tenantId,
    plan_id: planId,
    plan_name: plan.plan_name,
    plan_type: plan.plan_type,
    price: plan.price,
    currency: plan.currency || 'USD',
    billing_cycle: plan.billing_cycle,
    trial_days: 0, // No trial for recurring subscriptions
    max_social_accounts: plan.max_social_accounts,
    max_posts_per_month: plan.max_posts_per_month,
    no_of_tenant: plan.no_of_tenant,
    supported_channels: plan.supported_channels,
    storage_limit_mb: plan.storage_limit_mb,
    enable_ai_features: plan.enable_ai_features,
    enable_approval_workflow: plan.enable_approval_workflow,
    enable_advanced_analytics: plan.enable_advanced_analytics,
    enable_inbox: plan.enable_inbox,
    enable_review_management: plan.enable_review_management,
    custom_domain_support: plan.custom_domain_support,
    start_date: startDate,
    end_date: endDate,
    renewal_date: renewalDate,
    status: subscriptionStatus,
    auto_renew: true, // Recurring subscriptions auto-renew
    payment_gateway: provider === 'paypal' ? 'PayPal' : (provider === 'cashfree' ? 'Cashfree' : 'Razorpay'),
    transaction_id: paymentResult.transaction_id || paymentResult.payment_id || paymentResult.order_id,
    authorization_id: null,
    payment_status: 'Captured',
    next_payment_action: null,
    payment_retry_count: 0,
    trial_end_date: null,
    provider: provider,
    is_recurring: true,
    recurring_provider: provider,
    gateway_subscription_id: gatewaySubscriptionId
  });

  return {
    subscription,
    isNew: true,
    isUpcoming: willBeUpcoming,
    cancelledTrialSubscription,
    cancelledFreeSubscription
  };
};

module.exports = {
  activateSubscriptionAfterPayment,
  getLastUpcomingEndDate
};

