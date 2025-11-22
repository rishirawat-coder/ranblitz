const { Plan, Tenant } = require('../../../models');
const RecurringPaymentTransaction = require('../models/RecurringPaymentTransaction');
const paypalRecurringService = require('../services/paypalRecurringService');
const cashfreeRecurringService = require('../services/cashfreeRecurringService');
const razorpayRecurringService = require('../services/razorpayRecurringService');
const { convertForProvider } = require('../../../utils/currencyConverter');

/**
 * Create a recurring subscription
 */
const createRecurringSubscription = async (req, res) => {
  try {
    const { plan_id, tenant_id, provider } = req.body;
    const effectiveTenantId = tenant_id || req.tenant_id;

    if (!effectiveTenantId) {
      return res.status(400).json({ message: 'Tenant ID is required' });
    }

    // Get the plan
    const plan = await Plan.findByPk(plan_id);
    if (!plan) {
      return res.status(404).json({ message: 'Plan not found' });
    }
    if (!plan.is_active) {
      return res.status(400).json({ message: 'Plan is not active' });
    }

    // Validate provider
    const paymentProvider = provider ? provider.toLowerCase() : 'paypal';
    if (!['paypal', 'cashfree', 'razorpay'].includes(paymentProvider)) {
      return res.status(400).json({ message: 'Invalid provider. Must be "paypal", "cashfree", or "razorpay"' });
    }

    // Get tenant details
    const tenant = await Tenant.findByPk(effectiveTenantId);
    if (!tenant) {
      return res.status(404).json({ message: 'Tenant not found' });
    }

    // Convert price to provider currency
    const priceConversion = await convertForProvider(plan.price, paymentProvider, plan.currency || 'USD');

    const appUrl = process.env.APP_URL || 'http://localhost:3000';
    const returnUrl = `${appUrl}/recurring-payment/success?tenant_id=${effectiveTenantId}&plan_id=${plan_id}&provider=${paymentProvider}`;
    const cancelUrl = `${appUrl}/recurring-payment/cancel?tenant_id=${effectiveTenantId}&plan_id=${plan_id}&provider=${paymentProvider}`;

    const customerDetails = {
      tenant_id: effectiveTenantId,
      email: tenant.email || req.body.customer_email || `tenant_${effectiveTenantId}@example.com`,
      phone: tenant.phone || req.body.customer_phone || '9999999999',
      name: tenant.name || 'Customer'
    };

    let subscriptionResult;

    // Create subscription at payment gateway
    if (paymentProvider === 'paypal') {
      subscriptionResult = await paypalRecurringService.createSubscription({
        amount: priceConversion.amount,
        currency: priceConversion.currency,
        billingCycle: plan.billing_cycle,
        planName: plan.plan_name,
        returnUrl,
        cancelUrl,
        customerDetails
      });
    } else if (paymentProvider === 'cashfree') {
      subscriptionResult = await cashfreeRecurringService.createSubscription({
        amount: priceConversion.amount,
        currency: priceConversion.currency,
        billingCycle: plan.billing_cycle,
        planName: plan.plan_name,
        returnUrl: returnUrl,
        customerDetails
      });
    } else if (paymentProvider === 'razorpay') {
      subscriptionResult = await razorpayRecurringService.createSubscription({
        amount: priceConversion.amount,
        currency: priceConversion.currency,
        billingCycle: plan.billing_cycle,
        planName: plan.plan_name,
        customerDetails
      });
    }

    if (!subscriptionResult.success) {
      return res.status(500).json({ 
        message: 'Failed to create recurring subscription',
        error: subscriptionResult.error 
      });
    }

    // Store subscription creation in database
    await RecurringPaymentTransaction.create({
      tenant_id: effectiveTenantId,
      subscription_id: null, // Will be set after first payment
      provider: paymentProvider,
      transaction_type: 'subscription_created',
      gateway_subscription_id: subscriptionResult.subscription_id,
      gateway_payment_id: null,
      gateway_order_id: null,
      amount: priceConversion.amount,
      currency: priceConversion.currency,
      status: subscriptionResult.status || 'CREATED',
      billing_cycle: plan.billing_cycle,
      next_billing_date: null, // Will be set after first payment
      payment_response: subscriptionResult,
      error_response: null,
      metadata: {
        plan_id: plan.id,
        plan_name: plan.plan_name,
        billing_cycle: plan.billing_cycle,
        original_amount: priceConversion.originalAmount,
        original_currency: priceConversion.originalCurrency,
        exchange_rate: priceConversion.exchangeRate,
        converted: priceConversion.converted
      }
    });

    // For Cashfree, we might need to fetch subscription details to get the auth_link
    let approvalUrl = subscriptionResult.approval_url || 
                     subscriptionResult.auth_link || 
                     subscriptionResult.authorization_url ||
                     subscriptionResult.payment_link || 
                     subscriptionResult.short_url;
    
    // For Cashfree subscriptions, if no approval URL, try to get it from subscription details
    if (!approvalUrl && paymentProvider === 'cashfree' && subscriptionResult.subscription_id) {
      try {
        console.log('Fetching Cashfree subscription details for approval URL...');
        const cashfreeRecurringService = require('../services/cashfreeRecurringService');
        const returnUrl = `${process.env.APP_URL || 'http://localhost:3000'}/recurring-payment/success?subscription_id=${subscriptionResult.subscription_id}&provider=cashfree`;
        const approvalData = await cashfreeRecurringService.getSubscriptionApprovalUrl(
          subscriptionResult.subscription_id,
          returnUrl
        );
        approvalUrl = approvalData.approval_url;
        console.log('Found approval URL from subscription details:', approvalUrl);
      } catch (err) {
        console.error('Error fetching Cashfree subscription approval URL:', err);
        // Fallback: try getting subscription details directly
        try {
          const cashfreeRecurringService = require('../services/cashfreeRecurringService');
          const subscriptionDetails = await cashfreeRecurringService.getSubscriptionDetails(subscriptionResult.subscription_id);
          approvalUrl = subscriptionDetails.approval_url ||
                       subscriptionDetails.subscription?.auth_link || 
                       subscriptionDetails.subscription?.authLink || 
                       subscriptionDetails.subscription?.authorization_url ||
                       subscriptionDetails.subscription?.authorizationUrl ||
                       subscriptionDetails.subscription?.payment_link ||
                       subscriptionDetails.subscription?.paymentLink;
        } catch (fallbackErr) {
          console.error('Error in fallback subscription details fetch:', fallbackErr);
        }
      }
    }
    
    if (!approvalUrl && paymentProvider === 'cashfree') {
      console.warn('No approval URL found for Cashfree subscription:', subscriptionResult.subscription_id);
      console.warn('Subscription result:', JSON.stringify(subscriptionResult, null, 2));
      console.warn('Note: Cashfree subscriptions may require using subscription_session_id with their SDK or a different approval method');
    }

    return res.status(200).json({
      success: true,
      provider: paymentProvider,
      message: 'Recurring subscription created successfully. Complete payment approval to activate.',
      subscription_id: subscriptionResult.subscription_id,
      subscription_session_id: subscriptionResult.subscription_session_id, // Cashfree subscription session ID for SDK
      plan_id: plan.id,
      plan_name: plan.plan_name,
      amount: priceConversion.amount,
      currency: priceConversion.currency,
      original_amount: priceConversion.originalAmount,
      original_currency: priceConversion.originalCurrency,
      approval_url: approvalUrl,
      payment_mode: 'Recurring'
    });
  } catch (error) {
    console.error('Create recurring subscription error:', error);
    // Ensure CORS headers are set
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    
    res.status(500).json({ 
      message: error.message || 'Internal server error',
      error: error.message,
      stack: process.env.NODE_ENV === 'development' ? error.stack : undefined
    });
  }
};

/**
 * Get recurring subscription details
 */
const getRecurringSubscription = async (req, res) => {
  try {
    const { subscriptionId, provider } = req.params;
    const effectiveTenantId = req.tenant_id;

    if (!subscriptionId || !provider) {
      return res.status(400).json({ message: 'Subscription ID and provider are required' });
    }

    let subscriptionDetails;

    if (provider === 'paypal') {
      subscriptionDetails = await paypalRecurringService.getSubscriptionDetails(subscriptionId);
    } else if (provider === 'cashfree') {
      subscriptionDetails = await cashfreeRecurringService.getSubscriptionDetails(subscriptionId);
    } else if (provider === 'razorpay') {
      subscriptionDetails = await razorpayRecurringService.getSubscriptionDetails(subscriptionId);
    } else {
      return res.status(400).json({ message: 'Invalid provider' });
    }

    if (!subscriptionDetails.success) {
      return res.status(404).json({ message: 'Subscription not found' });
    }

    return res.status(200).json({
      success: true,
      subscription: subscriptionDetails.subscription
    });
  } catch (error) {
    console.error('Get recurring subscription error:', error);
    res.status(500).json({ 
      message: 'Internal server error', 
      error: error.message 
    });
  }
};

/**
 * Cancel recurring subscription
 */
const cancelRecurringSubscription = async (req, res) => {
  try {
    const { subscriptionId, provider } = req.params;
    const effectiveTenantId = req.tenant_id;

    if (!subscriptionId || !provider) {
      return res.status(400).json({ message: 'Subscription ID and provider are required' });
    }

    // Verify subscription belongs to tenant
    const transaction = await RecurringPaymentTransaction.findOne({
      where: {
        gateway_subscription_id: subscriptionId,
        tenant_id: effectiveTenantId,
        provider: provider
      }
    });

    if (!transaction) {
      return res.status(404).json({ message: 'Subscription not found or does not belong to tenant' });
    }

    let cancelResult;

    if (provider === 'paypal') {
      cancelResult = await paypalRecurringService.cancelSubscription(subscriptionId);
    } else if (provider === 'cashfree') {
      cancelResult = await cashfreeRecurringService.cancelSubscription(subscriptionId);
    } else if (provider === 'razorpay') {
      cancelResult = await razorpayRecurringService.cancelSubscription(subscriptionId);
    } else {
      return res.status(400).json({ message: 'Invalid provider' });
    }

    // Update subscription status in database
    const { Subscription } = require('../../../models');
    const subscription = await Subscription.findOne({
      where: {
        gateway_subscription_id: subscriptionId,
        tenant_id: effectiveTenantId
      }
    });

    if (subscription) {
      await subscription.update({
        status: 'Cancelled',
        auto_renew: false
      });
    }

    // Record cancellation
    await RecurringPaymentTransaction.create({
      tenant_id: effectiveTenantId,
      subscription_id: subscription?.id || null,
      provider: provider,
      transaction_type: 'subscription_cancelled',
      gateway_subscription_id: subscriptionId,
      gateway_payment_id: null,
      gateway_order_id: null,
      amount: null,
      currency: null,
      status: 'CANCELLED',
      billing_cycle: null,
      next_billing_date: null,
      payment_response: cancelResult,
      error_response: null,
      metadata: {}
    });

    return res.status(200).json({
      success: true,
      message: 'Recurring subscription cancelled successfully'
    });
  } catch (error) {
    console.error('Cancel recurring subscription error:', error);
    res.status(500).json({ 
      message: 'Internal server error', 
      error: error.message 
    });
  }
};

/**
 * Get recurring payment history
 */
const getRecurringPaymentHistory = async (req, res) => {
  try {
    const effectiveTenantId = req.tenant_id;
    const { provider, limit = 50, offset = 0 } = req.query;

    const where = {
      tenant_id: effectiveTenantId
    };

    if (provider) {
      where.provider = provider;
    }

    const transactions = await RecurringPaymentTransaction.findAndCountAll({
      where,
      limit: parseInt(limit),
      offset: parseInt(offset),
      order: [['created_at', 'DESC']]
    });

    return res.status(200).json({
      success: true,
      transactions: transactions.rows,
      total: transactions.count,
      limit: parseInt(limit),
      offset: parseInt(offset)
    });
  } catch (error) {
    console.error('Get recurring payment history error:', error);
    res.status(500).json({ 
      message: 'Internal server error', 
      error: error.message 
    });
  }
};

module.exports = {
  createRecurringSubscription,
  getRecurringSubscription,
  cancelRecurringSubscription,
  getRecurringPaymentHistory
};

