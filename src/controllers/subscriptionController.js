const { Subscription, Plan, PlanUsage, PaymentTransaction } = require('../models');
const { getCurrentUTC } = require('../utils/dateUtils');
const { Op } = require('sequelize');
const paypalService = require('../utils/paypalService');
const cashfreeService = require('../utils/cashfreeService');
const razorpayService = require('../utils/razorpayService');
const { convertForProvider, getProviderCurrency } = require('../utils/currencyConverter');
const { getRedisClient } = require('../loaders/redis');

// Helper: invalidate subscription-related caches for a tenant
const invalidateSubscriptionCaches = async (tenantId) => {
  if (!tenantId) return;

  try {
    const redis = getRedisClient();
    const orgKey = `subscription:org:${tenantId}`;
    const tenantPlansKey = `subscription:plans:${tenantId}`;

    await redis.del(orgKey, tenantPlansKey);
  } catch (redisErr) {
    console.warn('[Subscription Cache] Failed to invalidate caches:', redisErr.message);
  }
};

/**
 * Helper: Check if user has ever purchased a paid plan
 * @param {number} tenantId - Tenant ID
 * @returns {Promise<boolean>} True if user has purchased a paid plan before
 */
const hasPurchasedPaidPlan = async (tenantId) => {
  const paidSubscriptions = await Subscription.findAll({
    where: {
      tenant_id: tenantId,
      plan_type: { [Op.ne]: 'Free' },
      price: { [Op.gt]: 0 },
      payment_gateway: { [Op.ne]: null }
    },
    limit: 1
  });
  return paidSubscriptions.length > 0;
};

/**
 * Helper: Check if a plan is paid (not free)
 * @param {Object} plan - Plan object
 * @returns {boolean} True if plan is paid
 */
const isPaidPlan = (plan) => {
  return plan.plan_type !== 'Free' && parseFloat(plan.price) > 0;
};

/**
 * Helper: Get the last upcoming subscription's end date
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

const createSubscription = async (req, res) => {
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

    // Determine if plan is Free or Paid
    const isFreePlan = plan.plan_type === 'Free' || parseFloat(plan.price) === 0;
    const planIsPaid = isPaidPlan(plan);

    // Check if user has ever purchased a paid plan (for trial eligibility)
    const hasPurchasedPaid = await hasPurchasedPaidPlan(effectiveTenantId);
    const shouldProvideTrial = !isFreePlan && planIsPaid && !hasPurchasedPaid && plan.trial_days > 0;
    const effectiveTrialDays = isFreePlan ? 0 : (shouldProvideTrial ? plan.trial_days : 0);

    // Check if tenant has an active subscription
    const activeSubscription = await Subscription.findOne({
      where: {
        tenant_id: effectiveTenantId,
        status: { [Op.in]: ['Active', 'Trial'] }
      }
    });

    // For Free plans: create subscription instantly
    if (isFreePlan) {
      // For free plans, deactivate existing subscriptions
      if (activeSubscription) {
        await activeSubscription.update({
          status: 'Cancelled',
          auto_renew: false
        });
        console.log(`Deactivated existing subscription ${activeSubscription.id} for tenant ${effectiveTenantId}`);
      }

      // Get tenant to use its creation date as start date
      const { Tenant } = require('../models');
      const tenant = await Tenant.findByPk(effectiveTenantId);
      
      // For free plans: use tenant creation date, no trial, no expiration
      const startDate = tenant?.created_at ? new Date(tenant.created_at) : getCurrentUTC();
      // Free plans don't have trials
      const trialEndDate = null;
      // Free plans don't expire - set end_date to null
      const endDate = null;
      const renewalDate = null;

      // Create subscription with snapshot of plan data
      const subscription = await Subscription.create({
        tenant_id: effectiveTenantId,
        plan_id,
        plan_name: plan.plan_name,
        plan_type: plan.plan_type,
        price: plan.price,
        currency: plan.currency || 'USD',
        billing_cycle: plan.billing_cycle,
        trial_days: effectiveTrialDays,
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
        status: 'Active',
        auto_renew: false,
        payment_gateway: null,
        transaction_id: null,
        trial_end_date: trialEndDate
      });

      // Usage is created during signup - do not create new usage record here
      // Usage is tenant-based, not subscription-based

      // Invalidate subscription caches so reads reflect the new free plan
      await invalidateSubscriptionCaches(effectiveTenantId);

      return res.status(201).json({ 
        success: true,
        message: activeSubscription 
          ? 'Previous subscription cancelled and free subscription created successfully'
          : 'Free subscription created successfully',
        subscription,
        previous_subscription: activeSubscription ? {
          id: activeSubscription.id,
          plan_name: activeSubscription.plan_name,
          status: 'Cancelled'
        } : null
      });
    }


    const hasActivePaidPlan = activeSubscription && isPaidPlan(activeSubscription);

    // **NEW FLOW: If trial eligible, create subscription directly (no payment)**
    if (shouldProvideTrial && !hasActivePaidPlan) {
      // Trial eligible user - create subscription directly without payment
      
      // Track cancelled free subscription for response
      let cancelledFreeSubscription = null;
      const activeFreeSubscription = await Subscription.findOne({
        where: {
          tenant_id: effectiveTenantId,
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
      }

      // Calculate dates for trial subscription (only trial_end_date, no trial_start_date)
      const trialEndDate = new Date(getCurrentUTC().getTime() + effectiveTrialDays * 24 * 60 * 60 * 1000);
      const startDate = trialEndDate;
      const endDate = plan.billing_cycle === 'Yearly'
        ? new Date(startDate.getTime() + 365 * 24 * 60 * 60 * 1000)
        : new Date(startDate.getTime() + 30 * 24 * 60 * 60 * 1000);
      const renewalDate = new Date(endDate);

      // Create trial subscription directly (no payment)
      const subscription = await Subscription.create({
        tenant_id: effectiveTenantId,
        plan_id,
        plan_name: plan.plan_name,
        plan_type: plan.plan_type,
        price: plan.price,
        currency: plan.currency || 'USD',
        billing_cycle: plan.billing_cycle,
        trial_days: effectiveTrialDays,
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
        renewal_date: null, // No automatic renewal - user must manually renew
        status: 'Trial',
        auto_renew: false, // No recurring payment flow implemented
        payment_gateway: null,
        transaction_id: null,
        authorization_id: null,
        payment_status: null,
        next_payment_action: null,
        payment_retry_count: 0,
        trial_end_date: trialEndDate,
        provider: 'manual'
      });

      // Usage is created during signup - do not create new usage record here
      // Usage is tenant-based, not subscription-based

      // Invalidate subscription caches so reads reflect the new trial plan
      await invalidateSubscriptionCaches(effectiveTenantId);

      return res.status(201).json({
        success: true,
        message: cancelledFreeSubscription
          ? 'Free plan cancelled. Trial subscription activated successfully. No payment required.'
          : 'Trial subscription activated successfully. No payment required.',
        subscription,
        has_trial: true,
        trial_days: effectiveTrialDays,
        trial_end_date: trialEndDate,
        payment_required: false,
        cancelled_free_plan: cancelledFreeSubscription,
        note: 'Trial subscription activated. Payment will be required after trial ends.'
      });
    }

    // **NOT trial eligible - create payment order**
    if (!planIsPaid) {
      return res.status(400).json({ 
        message: 'Invalid request',
        error: 'This endpoint is for paid plans only. Free plans are created automatically.'
      });
    }

    // Validate provider for paid plans
    const paymentProvider = provider ? provider.toLowerCase() : 'paypal';
    
    if (!['paypal', 'cashfree', 'razorpay'].includes(paymentProvider)) {
      return res.status(400).json({ message: 'Invalid provider. Must be "paypal", "cashfree", or "razorpay"' });
    }

    // Create payment order for non-trial users (immediate payment required)
    if (paymentProvider === 'paypal') {
      try {
        // Convert price to provider currency (PayPal uses USD)
        const priceConversion = await convertForProvider(plan.price, 'paypal', plan.currency || 'USD');
        
        // Use FRONTEND_URL for payment return URLs (frontend routes)
        const frontendUrl = process.env.FRONTEND_URL || process.env.APP_URL || 'http://localhost:8080';
        const returnUrl = `${frontendUrl}/payment/success?tenant_id=${effectiveTenantId}&plan_id=${plan_id}`;
        const cancelUrl = `${frontendUrl}/payment/cancel?tenant_id=${effectiveTenantId}&plan_id=${plan_id}`;
        
        const description = `Subscription: ${plan.plan_name} (${plan.billing_cycle})`;
        const orderResult = await paypalService.createOrder(
          priceConversion.amount,
          priceConversion.currency,
          description,
          returnUrl,
          cancelUrl,
          'CAPTURE' // Always immediate capture for non-trial users
        );

        if (orderResult.success) {
          // Store payment order response in database for tracking
          await PaymentTransaction.create({
            tenant_id: effectiveTenantId,
            subscription_id: null, // Will be set after payment capture
            provider: 'paypal',
            transaction_type: 'order_created',
            order_id: orderResult.order_id,
            payment_id: null,
            amount: priceConversion.amount,
            currency: priceConversion.currency,
            status: orderResult.status || 'CREATED',
            payment_response: orderResult,
            error_response: null,
            metadata: {
              plan_id: plan.id,
              plan_name: plan.plan_name,
              billing_cycle: plan.billing_cycle,
              will_be_upcoming: hasActivePaidPlan,
              original_amount: priceConversion.originalAmount,
              original_currency: priceConversion.originalCurrency,
              exchange_rate: priceConversion.exchangeRate,
              converted: priceConversion.converted
            }
          });

          return res.status(200).json({
            success: true,
            provider: 'paypal',
            message: hasActivePaidPlan 
              ? 'PayPal order created. This will be added as an upcoming plan.'
              : 'PayPal order created successfully. Complete payment to activate your subscription.',
            order_id: orderResult.order_id,
            plan_id: plan.id,
            plan_name: plan.plan_name,
            amount: priceConversion.amount,
            currency: priceConversion.currency,
            original_amount: priceConversion.originalAmount,
            original_currency: priceConversion.originalCurrency,
            exchange_rate: priceConversion.exchangeRate,
            approval_url: orderResult.links?.find(link => link.rel === 'approve')?.href,
            will_be_upcoming: hasActivePaidPlan,
            payment_mode: 'Immediate',
            payment_required: true
          });
        }

        throw new Error('Failed to create PayPal order');
      } catch (paypalError) {
        console.error('PayPal order creation error:', paypalError);
        
        // Store error response in database for tracking
        const priceConversion = await convertForProvider(plan.price, 'paypal', plan.currency || 'USD');
        await PaymentTransaction.create({
          tenant_id: effectiveTenantId,
          subscription_id: null,
          provider: 'paypal',
          transaction_type: 'payment_failed',
          order_id: null,
          payment_id: null,
          amount: priceConversion.amount,
          currency: priceConversion.currency,
          status: 'FAILED',
          payment_response: null,
          error_response: {
            message: paypalError.message,
            stack: paypalError.stack,
            error: paypalError
          },
          metadata: {
            plan_id: plan.id,
            plan_name: plan.plan_name,
            billing_cycle: plan.billing_cycle
          }
        });
        
        return res.status(500).json({ 
          message: 'Failed to create PayPal order',
          error: paypalError.message 
        });
      }
    }

    if (paymentProvider === 'cashfree') {
      try {
        // Convert price to provider currency (Cashfree uses INR)
        const priceConversion = await convertForProvider(plan.price, 'cashfree', plan.currency || 'USD');
        
        const { Tenant } = require('../models');
        const tenant = await Tenant.findByPk(effectiveTenantId);
        
        const customerDetails = {
          tenant_id: effectiveTenantId,
          customer_email: tenant?.email || req.body.customer_email || `tenant_${effectiveTenantId}@example.com`,
          customer_phone: tenant?.phone || req.body.customer_phone || '9999999999'
        };

        const description = `Subscription: ${plan.plan_name} (${plan.billing_cycle})`;
        
        // Create Cashfree order with immediate capture
        const orderResult = await cashfreeService.createOrder(
          priceConversion.amount,
          priceConversion.currency,
          description,
          customerDetails,
          false // Always immediate capture for non-trial users
        );

        if (orderResult.success) {
          // Store payment order response in database for tracking
          await PaymentTransaction.create({
            tenant_id: effectiveTenantId,
            subscription_id: null, // Will be set after payment capture
            provider: 'cashfree',
            transaction_type: 'order_created',
            order_id: orderResult.order_id,
            payment_id: null,
            amount: priceConversion.amount,
            currency: priceConversion.currency,
            status: orderResult.order_status || 'ACTIVE',
            payment_response: orderResult,
            error_response: null,
            metadata: {
              plan_id: plan.id,
              plan_name: plan.plan_name,
              billing_cycle: plan.billing_cycle,
              payment_session_id: orderResult.payment_session_id,
              will_be_upcoming: hasActivePaidPlan,
              original_amount: priceConversion.originalAmount,
              original_currency: priceConversion.originalCurrency,
              exchange_rate: priceConversion.exchangeRate,
              converted: priceConversion.converted
            }
          });

          return res.status(200).json({
            success: true,
            provider: 'cashfree',
            message: hasActivePaidPlan 
              ? 'Cashfree order created. This will be added as an upcoming plan.'
              : 'Cashfree order created successfully. Complete payment to activate your subscription.',
            order_id: orderResult.order_id,
            payment_session_id: orderResult.payment_session_id,
            plan_id: plan.id,
            plan_name: plan.plan_name,
            amount: priceConversion.amount,
            currency: priceConversion.currency,
            original_amount: priceConversion.originalAmount,
            original_currency: priceConversion.originalCurrency,
            exchange_rate: priceConversion.exchangeRate,
            payment_link: orderResult.payment_link,
            will_be_upcoming: hasActivePaidPlan,
            payment_mode: 'Immediate',
            payment_required: true,
            allowed_payment_methods: orderResult.allowed_payment_methods
          });
        }

        throw new Error('Failed to create Cashfree order');
      } catch (cashfreeError) {
        console.error('Cashfree order creation error:', cashfreeError);
        
        // Store error response in database for tracking
        const priceConversion = await convertForProvider(plan.price, 'cashfree', plan.currency || 'USD');
        await PaymentTransaction.create({
          tenant_id: effectiveTenantId,
          subscription_id: null,
          provider: 'cashfree',
          transaction_type: 'payment_failed',
          order_id: null,
          payment_id: null,
          amount: priceConversion.amount,
          currency: priceConversion.currency,
          status: 'FAILED',
          payment_response: null,
          error_response: {
            message: cashfreeError.message,
            stack: cashfreeError.stack,
            error: cashfreeError
          },
          metadata: {
            plan_id: plan.id,
            plan_name: plan.plan_name,
            billing_cycle: plan.billing_cycle
          }
        });
        
        return res.status(500).json({ 
          message: 'Failed to create Cashfree order',
          error: cashfreeError.message 
        });
      }
    }

    if (paymentProvider === 'razorpay') {
      try {
        // Convert price to provider currency (Razorpay uses INR)
        const priceConversion = await convertForProvider(plan.price, 'razorpay', plan.currency || 'USD');
        
        const { Tenant } = require('../models');
        const tenant = await Tenant.findByPk(effectiveTenantId);
        
        const customerDetails = {
          tenant_id: effectiveTenantId,
          customer_email: tenant?.email || req.body.customer_email || `tenant_${effectiveTenantId}@example.com`,
          customer_phone: tenant?.phone || req.body.customer_phone || '9999999999'
        };

        const description = `Subscription: ${plan.plan_name} (${plan.billing_cycle})`;
        
        // Create Razorpay order with immediate capture
        const orderResult = await razorpayService.createOrder(
          priceConversion.amount,
          priceConversion.currency,
          description,
          customerDetails,
          false // Always immediate capture for non-trial users
        );

        if (orderResult.success) {
          // Store payment order response in database for tracking
          await PaymentTransaction.create({
            tenant_id: effectiveTenantId,
            subscription_id: null, // Will be set after payment capture
            provider: 'razorpay',
            transaction_type: 'order_created',
            order_id: orderResult.order_id,
            payment_id: null,
            amount: priceConversion.amount,
            currency: priceConversion.currency,
            status: orderResult.status || 'created',
            payment_response: orderResult,
            error_response: null,
            metadata: {
              plan_id: plan.id,
              plan_name: plan.plan_name,
              billing_cycle: plan.billing_cycle,
              will_be_upcoming: hasActivePaidPlan,
              original_amount: priceConversion.originalAmount,
              original_currency: priceConversion.originalCurrency,
              exchange_rate: priceConversion.exchangeRate,
              converted: priceConversion.converted
            }
          });

          return res.status(200).json({
            success: true,
            provider: 'razorpay',
            message: hasActivePaidPlan 
              ? 'Razorpay order created. This will be added as an upcoming plan.'
              : 'Razorpay order created successfully. Complete payment to activate your subscription.',
            order_id: orderResult.order_id,
            razorpay_key: process.env.RAZORPAY_KEY_ID,
            plan_id: plan.id,
            plan_name: plan.plan_name,
            amount: priceConversion.amount,
            currency: priceConversion.currency,
            original_amount: priceConversion.originalAmount,
            original_currency: priceConversion.originalCurrency,
            exchange_rate: priceConversion.exchangeRate,
            will_be_upcoming: hasActivePaidPlan,
            payment_mode: 'Immediate',
            payment_required: true
          });
        }

        throw new Error('Failed to create Razorpay order');
      } catch (razorpayError) {
        console.error('Razorpay order creation error:', razorpayError);
        
        // Store error response in database for tracking
        const priceConversion = await convertForProvider(plan.price, 'razorpay', plan.currency || 'USD');
        await PaymentTransaction.create({
          tenant_id: effectiveTenantId,
          subscription_id: null,
          provider: 'razorpay',
          transaction_type: 'payment_failed',
          order_id: null,
          payment_id: null,
          amount: priceConversion.amount,
          currency: priceConversion.currency,
          status: 'FAILED',
          payment_response: null,
          error_response: {
            message: razorpayError.message,
            stack: razorpayError.stack,
            error: razorpayError
          },
          metadata: {
            plan_id: plan.id,
            plan_name: plan.plan_name,
            billing_cycle: plan.billing_cycle
          }
        });
        
        return res.status(500).json({ 
          message: 'Failed to create Razorpay order',
          error: razorpayError.message 
        });
      }
    }
  } catch (error) {
    console.error('Create subscription error:', error);
    res.status(500).json({ message: 'Internal server error', error: error.message });
  }
};

/**
 * Capture payment and activate subscription
 * Verifies payment status and creates subscription if payment is completed
 * Note: This endpoint is only for non-trial users who need to pay immediately
 */
const capturePayment = async (req, res) => {
  try {
    const { order_id, tenant_id, provider } = req.body;
    const effectiveTenantId = tenant_id || req.tenant_id;

    if (!order_id) {
      return res.status(400).json({ message: 'Order ID is required' });
    }

    if (!effectiveTenantId) {
      return res.status(400).json({ message: 'Tenant ID is required' });
    }

    const paymentProvider = provider ? provider.toLowerCase() : 'paypal';
    
    if (!['paypal', 'cashfree', 'razorpay'].includes(paymentProvider)) {
      return res.status(400).json({ message: 'Invalid provider. Must be "paypal", "cashfree", or "razorpay"' });
    }

    // Get plan_id
    const { plan_id } = req.body;

    if (!plan_id) {
      return res.status(400).json({ message: 'Plan ID is required to create subscription' });
    }

    // Get the plan
    const plan = await Plan.findByPk(plan_id);

    if (!plan) {
      return res.status(404).json({ message: 'Plan not found' });
    }

    let paymentResult;

    // Verify payment and get payment result (immediate payment only)
    if (paymentProvider === 'paypal') {
      try {
        paymentResult = await paypalService.captureOrder(order_id);
      } catch (paypalError) {
        console.error('PayPal capture error:', paypalError);
        return res.status(500).json({ 
          message: 'Failed to capture PayPal payment',
          error: paypalError.message 
        });
      }

      if (!paymentResult.success) {
        return res.status(400).json({ 
          message: 'Payment capture failed',
          error: paymentResult.error || 'Payment was not completed',
          details: paymentResult.message
        });
      }

      const orderStatus = paymentResult.status?.toUpperCase();
      if (orderStatus !== 'COMPLETED' && paymentResult.capture_status?.toUpperCase() !== 'COMPLETED') {
        return res.status(400).json({ 
          message: 'Payment not completed',
          error: `Order status: ${orderStatus || paymentResult.capture_status}`,
          details: 'Payment was not successfully completed'
        });
      }
    }

    if (paymentProvider === 'cashfree') {
      try {
        const paymentDetails = await cashfreeService.getPaymentDetails(order_id);
        
        if (paymentDetails.payment_status === 'SUCCESS') {
          paymentResult = {
            success: true,
            status: 'COMPLETED',
            order_id: order_id,
            transaction_id: paymentDetails.cf_payment_id,
            amount: paymentDetails.payment_amount,
            currency: paymentDetails.payment_currency,
            capture_status: 'COMPLETED'
          };
        } else {
          return res.status(400).json({ 
            message: 'Payment failed',
            error: 'Payment was not completed',
            details: `Payment status: ${paymentDetails.payment_status}`
          });
        }
      } catch (cashfreeError) {
        console.error('Cashfree payment verification error:', cashfreeError);
        return res.status(500).json({ 
          message: 'Failed to verify Cashfree payment',
          error: cashfreeError.message 
        });
      }
    }

    if (paymentProvider === 'razorpay') {
      const { razorpay_payment_id } = req.body;
      
      if (!razorpay_payment_id) {
        return res.status(400).json({ 
          message: 'Razorpay payment ID is required',
          error: 'Please provide razorpay_payment_id from Razorpay checkout response'
        });
      }

      try {
        const paymentDetails = await razorpayService.getPaymentDetails(razorpay_payment_id);
        
        if (paymentDetails.status === 'captured') {
          paymentResult = {
            success: true,
            status: 'COMPLETED',
            order_id: order_id,
            transaction_id: paymentDetails.payment_id,
            amount: paymentDetails.amount_display,
            currency: paymentDetails.currency,
            capture_status: 'COMPLETED'
          };
        } else if (paymentDetails.status === 'authorized') {
          // Capture authorized payment
          const captureResult = await razorpayService.capturePayment(
            paymentDetails.payment_id,
            plan.price
          );
          
          if (captureResult.success) {
            paymentResult = {
              success: true,
              status: 'COMPLETED',
              order_id: order_id,
              transaction_id: captureResult.payment_id,
              amount: captureResult.amount_display,
              currency: captureResult.currency,
              capture_status: 'COMPLETED'
            };
          } else {
            return res.status(400).json({ 
              message: 'Payment capture failed',
              error: captureResult.message || 'Failed to capture payment'
            });
          }
        } else {
          return res.status(400).json({ 
            message: 'Payment failed',
            error: 'Payment was not completed',
            details: `Payment status: ${paymentDetails.status}`
          });
        }
      } catch (razorpayError) {
        console.error('Razorpay payment verification error:', razorpayError);
        return res.status(500).json({ 
          message: 'Failed to verify Razorpay payment',
          error: razorpayError.message 
        });
      }
    }

    // Check if user has active trial subscription (must be cancelled if purchasing paid plan)
    const activeTrialSubscription = await Subscription.findOne({
      where: {
        tenant_id: effectiveTenantId,
        status: 'Trial',
        plan_type: { [Op.ne]: 'Free' },
        price: { [Op.gt]: 0 }
      }
    });

    // If user has active trial, cancel it immediately when purchasing paid subscription
    let cancelledTrialSubscription = null;
    if (activeTrialSubscription) {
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
      console.log(`Cancelled active trial subscription ${activeTrialSubscription.id} for tenant ${effectiveTenantId} as user purchased paid plan`);
    }

    // Check if user has active paid subscription (non-trial)
    const activePaidSubscription = await Subscription.findOne({
      where: {
        tenant_id: effectiveTenantId,
        status: 'Active',
        plan_type: { [Op.ne]: 'Free' },
        price: { [Op.gt]: 0 }
      }
    });

    // If user has active paid plan, create upcoming subscription
    // Otherwise, create active subscription
    const willBeUpcoming = activePaidSubscription !== null;

    // Track cancelled free subscription for response
    let cancelledFreeSubscription = null;

    // If creating an active subscription (not upcoming), cancel any existing free plan
    if (!willBeUpcoming) {
      const activeFreeSubscription = await Subscription.findOne({
        where: {
          tenant_id: effectiveTenantId,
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
        console.log(`Cancelled free subscription ${activeFreeSubscription.id} for tenant ${effectiveTenantId} as user purchased paid plan`);
      }
    }

    let startDate, endDate, renewalDate, trialEndDate, subscriptionStatus;

    if (willBeUpcoming) {
      // Get the end date of current active subscription or last upcoming subscription
      const lastUpcomingEndDate = await getLastUpcomingEndDate(effectiveTenantId);
      const referenceEndDate = lastUpcomingEndDate || activePaidSubscription.end_date;
      
      // Start date = end date of current/last upcoming plan
      startDate = new Date(referenceEndDate);
      
      // Calculate end date based on billing cycle
      endDate = plan.billing_cycle === 'Yearly'
        ? new Date(startDate.getTime() + 365 * 24 * 60 * 60 * 1000)
        : new Date(startDate.getTime() + 30 * 24 * 60 * 60 * 1000);
      
      renewalDate = null; // No automatic renewal - user must manually renew
      trialEndDate = null; // No trial for upcoming plans
      subscriptionStatus = 'Upcoming';
    } else {
      // Create active subscription (no trial for paid users)
      // When user purchases during an active trial, subscription starts immediately
      // This gives them immediate access to paid features since they've paid
      startDate = getCurrentUTC();
      trialEndDate = null; // No trial for non-trial-eligible users
      
      endDate = plan.billing_cycle === 'Yearly'
        ? new Date(startDate.getTime() + 365 * 24 * 60 * 60 * 1000)
        : new Date(startDate.getTime() + 30 * 24 * 60 * 60 * 1000);
      
      renewalDate = null; // No automatic renewal - user must manually renew
      subscriptionStatus = 'Active'; // Always Active for paid subscriptions
    }

    // Create subscription with snapshot of plan data
    const subscription = await Subscription.create({
      tenant_id: effectiveTenantId,
      plan_id,
      plan_name: plan.plan_name,
      plan_type: plan.plan_type,
      price: plan.price,
      currency: plan.currency || 'USD', // Store plan's original currency (USD)
      billing_cycle: plan.billing_cycle,
      trial_days: 0, // No trial for paid subscriptions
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
      renewal_date: renewalDate, // null - no automatic renewal
      status: subscriptionStatus,
      auto_renew: false, // No recurring payment flow implemented
      payment_gateway: paymentProvider === 'paypal' ? 'PayPal' : null,
      transaction_id: paymentResult.transaction_id || paymentResult.order_id,
      authorization_id: null,
      payment_status: 'Captured',
      next_payment_action: null,
      payment_retry_count: 0,
      trial_end_date: null,
      provider: paymentProvider
    });

    // Store payment capture response in database for tracking
    // Also update the order_created transaction with subscription_id
    const paymentTransaction = await PaymentTransaction.create({
      tenant_id: effectiveTenantId,
      subscription_id: subscription.id,
      provider: paymentProvider,
      transaction_type: 'payment_captured',
      order_id: paymentResult.order_id || order_id,
      payment_id: paymentResult.transaction_id,
      amount: parseFloat(paymentResult.amount) || parseFloat(plan.price),
      currency: paymentResult.currency || getProviderCurrency(paymentProvider), // Use provider's currency
      status: paymentResult.status || paymentResult.capture_status || 'COMPLETED',
      payment_response: paymentResult,
      error_response: null,
      metadata: {
        plan_id: plan.id,
        plan_name: plan.plan_name,
        billing_cycle: plan.billing_cycle,
        will_be_upcoming: willBeUpcoming,
        payer_email: paymentProvider === 'paypal' ? paymentResult.payer_email : undefined,
        payer_name: paymentProvider === 'paypal' ? paymentResult.payer_name : undefined,
        original_amount: parseFloat(plan.price), // Plan's original amount in USD
        original_currency: plan.currency || 'USD', // Plan's original currency
        provider_currency: paymentResult.currency || getProviderCurrency(paymentProvider) // Currency used for payment
      }
    });

    // Update the order_created transaction with subscription_id
    await PaymentTransaction.update(
      { subscription_id: subscription.id },
      {
        where: {
          tenant_id: effectiveTenantId,
          order_id: order_id,
          transaction_type: 'order_created',
          provider: paymentProvider
        }
      }
    );

    // Usage is created during signup - do not create new usage record here
    // Usage is tenant-based, not subscription-based

    // Invalidate cached subscription/plan views for this org so next read reflects the new subscription state
    await invalidateSubscriptionCaches(effectiveTenantId);

    return res.status(201).json({
      success: true,
      provider: paymentProvider,
      message: willBeUpcoming
        ? 'Payment captured and subscription added as upcoming plan successfully'
        : (cancelledTrialSubscription
          ? 'Trial cancelled and paid subscription activated successfully'
          : cancelledFreeSubscription
          ? 'Free plan cancelled and paid subscription activated successfully'
          : 'Payment captured and subscription activated successfully'),
      subscription,
      is_upcoming: willBeUpcoming,
      has_trial: false,
      payment_mode: 'Immediate',
      cancelled_trial: cancelledTrialSubscription,
      cancelled_free_plan: cancelledFreeSubscription,
      payment_details: {
        order_id: paymentResult.order_id || order_id,
        transaction_id: paymentResult.transaction_id,
        amount: paymentResult.amount,
        currency: paymentResult.currency,
        payer_email: paymentProvider === 'paypal' ? paymentResult.payer_email : undefined,
        payer_name: paymentProvider === 'paypal' ? paymentResult.payer_name : undefined,
        status: 'Captured'
      }
    });
  } catch (error) {
    console.error('Capture payment error:', error);
    res.status(500).json({ message: 'Internal server error', error: error.message });
  }
};

/**
 * Subscribe organization to a plan
 * Copies all plan fields into subscription as a snapshot
 * @deprecated Use createSubscription instead for new integrations
 */
const subscribeToPlan = async (req, res) => {
  try {
    const { plan_id, tenant_id, payment_gateway, transaction_id } = req.body;

    // Get the plan
    const plan = await Plan.findByPk(plan_id);

    if (!plan) {
      return res.status(404).json({ message: 'Plan not found' });
    }

    if (!plan.is_active) {
      return res.status(400).json({ message: 'Plan is not active' });
    }

    // Check if tenant already has an active subscription
    const existingSubscription = await Subscription.findOne({
      where: {
        tenant_id,
        status: { [Op.in]: ['Active', 'Trial', 'Upcoming'] }
      }
    });

    if (existingSubscription) {
      return res.status(400).json({ 
        message: 'Tenant already has an active subscription',
        subscription: existingSubscription 
      });
    }

    // Calculate dates
    const startDate = getCurrentUTC();
    const trialEndDate = plan.trial_days > 0 
      ? new Date(startDate.getTime() + plan.trial_days * 24 * 60 * 60 * 1000)
      : null;
    
    const endDate = plan.billing_cycle === 'Yearly'
      ? new Date(startDate.getTime() + 365 * 24 * 60 * 60 * 1000)
      : new Date(startDate.getTime() + 30 * 24 * 60 * 60 * 1000);
    
    const renewalDate = null; // No automatic renewal - user must manually renew

    // Create subscription with snapshot of plan data
    const subscription = await Subscription.create({
      tenant_id,
      plan_id,
      // Snapshot of plan data
      plan_name: plan.plan_name,
      plan_type: plan.plan_type,
      price: plan.price,
      currency: plan.currency || 'USD',
      billing_cycle: plan.billing_cycle,
      trial_days: plan.trial_days,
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
      // Subscription specific fields
      start_date: startDate,
      end_date: endDate,
      renewal_date: renewalDate, // null - no automatic renewal
      status: plan.trial_days > 0 ? 'Trial' : 'Active',
      auto_renew: false, // No recurring payment flow implemented
      payment_gateway: payment_gateway || null,
      transaction_id: transaction_id || null,
      trial_end_date: trialEndDate
    });

    // Usage is created during signup - do not create new usage record here
    // Usage is tenant-based, not subscription-based

    // Invalidate cached subscription/plan views for this org so next read reflects the new subscription
    await invalidateSubscriptionCaches(tenant_id);

    res.status(201).json({
      message: 'Subscription created successfully',
      subscription
    });
  } catch (error) {
    console.error('Subscribe error:', error);
    res.status(500).json({ message: 'Internal server error', error: error.message });
  }
};

/**
 * Get active subscription for an organization
 */
const getSubscriptionByOrgId = async (req, res) => {
  try {
    const { orgId } = req.params;

    const cacheKey = `subscription:org:${orgId}`;
    const cacheTTL = 300; // seconds

    // Attempt to read from cache first
    try {
      const redis = getRedisClient();
      const cached = await redis.get(cacheKey);
      if (cached) {
        const parsed = JSON.parse(cached);
        return res.status(200).json(parsed);
      }
    } catch (redisErr) {
      console.warn('[Subscription Cache] Redis get failed, using DB:', redisErr.message);
    }

    const subscription = await Subscription.findOne({
      where: {
        tenant_id: orgId,
        status: { [Op.in]: ['Active', 'Trial', 'Upcoming'] }
      },
      include: [
        { model: Plan }
      ],
      logging: false
    });

    // Get usage separately (usage is tenant-based, not subscription-based)
    let usage = null;
    if (subscription) {
      usage = await PlanUsage.findOne({
        where: { tenant_id: orgId },
        order: [['reset_date', 'DESC']],
        limit: 1,
        logging: false
      });
    }

    if (!subscription) {
      // Negative cache to avoid repeated DB hits for missing subscription
      try {
        const redis = getRedisClient();
        await redis.setEx(cacheKey, 60, JSON.stringify({ subscription: null, usage: null }));
      } catch (redisErr) {
        console.warn('[Subscription Cache] Redis set (negative) failed:', redisErr.message);
      }
      return res.status(404).json({ message: 'Active subscription not found' });
    }

    const responsePayload = {
      subscription,
      usage: usage || null
    };

    // Populate cache (best effort)
    try {
      const redis = getRedisClient();
      await redis.setEx(cacheKey, cacheTTL, JSON.stringify(responsePayload));
    } catch (redisErr) {
      console.warn('[Subscription Cache] Redis set failed:', redisErr.message);
    }

    res.status(200).json(responsePayload);
  } catch (error) {
    console.error('Get subscription error:', error);
    res.status(500).json({ message: 'Internal server error' });
  }
};

/**
 * Renew or upgrade subscription
 */
const renewSubscription = async (req, res) => {
  try {
    const { id } = req.params;
    const { plan_id, payment_gateway, transaction_id } = req.body;

    const currentSubscription = await Subscription.findByPk(id);

    if (!currentSubscription) {
      return res.status(404).json({ message: 'Subscription not found' });
    }

    // If upgrading to a new plan, get the new plan
    let newPlan = null;
    if (plan_id && plan_id !== currentSubscription.plan_id) {
      newPlan = await Plan.findByPk(plan_id);
      if (!newPlan || !newPlan.is_active) {
        return res.status(400).json({ message: 'New plan not found or inactive' });
      }
    }

    // Calculate new dates
    const startDate = getCurrentUTC();
    const endDate = newPlan?.billing_cycle === 'Yearly' || currentSubscription.billing_cycle === 'Yearly'
      ? new Date(startDate.getTime() + 365 * 24 * 60 * 60 * 1000)
      : new Date(startDate.getTime() + 30 * 24 * 60 * 60 * 1000);
    
    const renewalDate = null; // No automatic renewal - user must manually renew

    // Update subscription
    const updateData = {
      start_date: startDate,
      end_date: endDate,
      renewal_date: renewalDate, // null - no automatic renewal
      status: 'Active',
      auto_renew: false, // No recurring payment flow implemented
      payment_gateway: payment_gateway || currentSubscription.payment_gateway,
      transaction_id: transaction_id || currentSubscription.transaction_id
    };

    // If upgrading, copy new plan data
    if (newPlan) {
      updateData.plan_id = newPlan.id;
      updateData.plan_name = newPlan.plan_name;
      updateData.plan_type = newPlan.plan_type;
      updateData.price = newPlan.price;
      updateData.currency = newPlan.currency || 'USD';
      updateData.billing_cycle = newPlan.billing_cycle;
      updateData.trial_days = newPlan.trial_days;
      updateData.max_social_accounts = newPlan.max_social_accounts;
      updateData.max_posts_per_month = newPlan.max_posts_per_month;
    updateData.no_of_tenant = newPlan.no_of_tenant;
      updateData.supported_channels = newPlan.supported_channels;
      updateData.storage_limit_mb = newPlan.storage_limit_mb;
      updateData.enable_ai_features = newPlan.enable_ai_features;
      updateData.enable_approval_workflow = newPlan.enable_approval_workflow;
      updateData.enable_advanced_analytics = newPlan.enable_advanced_analytics;
      updateData.enable_inbox = newPlan.enable_inbox;
      updateData.enable_review_management = newPlan.enable_review_management;
      updateData.custom_domain_support = newPlan.custom_domain_support;
    }

    await currentSubscription.update(updateData);

    // Usage is tenant-based, not subscription-based
    // Do not reset or create new usage records when renewing subscriptions
    // Usage persists across subscription changes

    // Invalidate cached subscription/plan views for this org so next read reflects the renewed/updated subscription
    await invalidateSubscriptionCaches(currentSubscription.tenant_id);

    res.status(200).json({
      message: 'Subscription renewed successfully',
      subscription: currentSubscription
    });
  } catch (error) {
    console.error('Renew subscription error:', error);
    res.status(500).json({ message: 'Internal server error', error: error.message });
  }
};

/**
 * Get active and upcoming plans for a tenant
 */
const getActiveAndUpcomingPlans = async (req, res) => {
  try {
    const { tenant_id } = req.params;
    const effectiveTenantId = tenant_id || req.tenant_id;

    if (!effectiveTenantId) {
      return res.status(400).json({ message: 'Tenant ID is required' });
    }

    const cacheKey = `subscription:plans:${effectiveTenantId}`;
    const cacheTTL = 300; // seconds

    // Try to serve from cache first
    try {
      const redis = getRedisClient();
      const cached = await redis.get(cacheKey);
      if (cached) {
        const parsed = JSON.parse(cached);
        return res.status(200).json(parsed);
      }
    } catch (redisErr) {
      console.warn('[Subscription Plans Cache] Redis get failed, using DB:', redisErr.message);
    }

    // Get active subscription (Active or Trial status)
    const activeSubscription = await Subscription.findOne({
      where: {
        tenant_id: effectiveTenantId,
        status: { [Op.in]: ['Active', 'Trial'] }
      },
      order: [['created_at', 'DESC']]
    });

    // Get usage separately (usage is tenant-based, not subscription-based)
    let usage = null;
    if (activeSubscription) {
      usage = await PlanUsage.findOne({
        where: { tenant_id: effectiveTenantId },
        order: [['reset_date', 'DESC']],
        limit: 1
      });
    }

    // Get all upcoming subscriptions
    const upcomingSubscriptions = await Subscription.findAll({
      where: {
        tenant_id: effectiveTenantId,
        status: 'Upcoming'
      },
      order: [['start_date', 'ASC']] // Order by start date ascending
    });

    const responsePayload = {
      success: true,
      data: {
        active_plan: activeSubscription || null,
        usage: usage || null,
        upcoming_plans: upcomingSubscriptions || [],
        has_active_plan: !!activeSubscription,
        upcoming_count: upcomingSubscriptions.length
      }
    };

    // Populate cache (best effort)
    try {
      const redis = getRedisClient();
      await redis.setEx(cacheKey, cacheTTL, JSON.stringify(responsePayload));
    } catch (redisErr) {
      console.warn('[Subscription Plans Cache] Redis set failed:', redisErr.message);
    }

    res.status(200).json(responsePayload);
  } catch (error) {
    console.error('Get active and upcoming plans error:', error);
    res.status(500).json({ message: 'Internal server error', error: error.message });
  }
};

/**
 * Get subscription history for an organization
 */
const getSubscriptionHistory = async (req, res) => {
  try {
    const { orgId } = req.params;

    const subscriptions = await Subscription.findAll({
      where: {
        tenant_id: orgId
      },
      include: [
        { model: Plan }
      ],
      order: [['created_at', 'DESC']]
    });

    res.status(200).json({ subscriptions });
  } catch (error) {
    console.error('Get subscription history error:', error);
    res.status(500).json({ message: 'Internal server error' });
  }
};

/**
 * Force activate an upcoming plan
 * Activates a plan from the upcoming plans list immediately
 */
const forceActivatePlan = async (req, res) => {
  try {
    const { subscription_id, tenant_id } = req.body;
    const effectiveTenantId = tenant_id || req.tenant_id;

    if (!subscription_id) {
      return res.status(400).json({ message: 'Subscription ID is required' });
    }

    if (!effectiveTenantId) {
      return res.status(400).json({ message: 'Tenant ID is required' });
    }

    // Get the upcoming subscription
    const upcomingSubscription = await Subscription.findOne({
      where: {
        id: subscription_id,
        tenant_id: effectiveTenantId,
        status: 'Upcoming'
      }
    });

    if (!upcomingSubscription) {
      return res.status(404).json({ 
        message: 'Upcoming subscription not found or already activated' 
      });
    }

    // Get current active subscription
    const activeSubscription = await Subscription.findOne({
      where: {
        tenant_id: effectiveTenantId,
        status: { [Op.in]: ['Active', 'Trial'] }
      }
    });

    const activationDate = getCurrentUTC();
    
    // Calculate new dates based on activation date
    const newStartDate = activationDate;
    const newEndDate = upcomingSubscription.billing_cycle === 'Yearly'
      ? new Date(activationDate.getTime() + 365 * 24 * 60 * 60 * 1000)
      : new Date(activationDate.getTime() + 30 * 24 * 60 * 60 * 1000);
    const newRenewalDate = null; // No automatic renewal - user must manually renew

    // Cancel current active subscription if exists
    if (activeSubscription) {
      await activeSubscription.update({
        status: 'Cancelled',
        auto_renew: false
      });
      console.log(`Cancelled active subscription ${activeSubscription.id} for tenant ${effectiveTenantId}`);
    }

    // Activate the upcoming subscription
    await upcomingSubscription.update({
      status: 'Active',
      start_date: newStartDate,
      end_date: newEndDate,
      renewal_date: newRenewalDate, // null - no automatic renewal
      auto_renew: false, // No recurring payment flow implemented
      remark: `Force activated on ${activationDate.toISOString()}. Original start date was ${upcomingSubscription.start_date ? new Date(upcomingSubscription.start_date).toISOString() : 'N/A'}.`
    });

    // Get all remaining upcoming subscriptions for this tenant
    const remainingUpcoming = await Subscription.findAll({
      where: {
        tenant_id: effectiveTenantId,
        status: 'Upcoming',
        id: { [Op.ne]: subscription_id }
      },
      order: [['start_date', 'ASC']]
    });

    // Adjust dates for remaining upcoming subscriptions
    let referenceEndDate = newEndDate;
    for (const upcoming of remainingUpcoming) {
      const newStart = new Date(referenceEndDate);
      const newEnd = upcoming.billing_cycle === 'Yearly'
        ? new Date(newStart.getTime() + 365 * 24 * 60 * 60 * 1000)
        : new Date(newStart.getTime() + 30 * 24 * 60 * 60 * 1000);
      
      await upcoming.update({
        start_date: newStart,
        end_date: newEnd,
        renewal_date: null // No automatic renewal - user must manually renew
      });
      
      referenceEndDate = newEnd;
      console.log(`Adjusted upcoming subscription ${upcoming.id} dates`);
    }

    // Usage is created during signup - do not create new usage record here
    // Usage is tenant-based, not subscription-based

    // Reload subscription to get updated remark
    await upcomingSubscription.reload();

    // Invalidate cached subscription/plan views for this org so next read reflects the activated plan
    await invalidateSubscriptionCaches(effectiveTenantId);

    return res.status(200).json({
      success: true,
      message: 'Plan force activated successfully',
      subscription: upcomingSubscription,
      remark: upcomingSubscription.remark,
      previous_subscription: activeSubscription ? {
        id: activeSubscription.id,
        plan_name: activeSubscription.plan_name,
        status: 'Cancelled'
      } : null,
      adjusted_upcoming_count: remainingUpcoming.length
    });
  } catch (error) {
    console.error('Force activate plan error:', error);
    res.status(500).json({ message: 'Internal server error', error: error.message });
  }
};

/**
 * Cancel subscription
 */
const cancelSubscription = async (req, res) => {
  try {
    const { id } = req.params;

    const subscription = await Subscription.findByPk(id);

    if (!subscription) {
      return res.status(404).json({ message: 'Subscription not found' });
    }

    await subscription.update({
      status: 'Cancelled',
      auto_renew: false
    });

    // Invalidate cached subscription/plan views for this org so next read reflects cancellation
    await invalidateSubscriptionCaches(subscription.tenant_id);

    res.status(200).json({ message: 'Subscription cancelled successfully' });
  } catch (error) {
    console.error('Cancel subscription error:', error);
    res.status(500).json({ message: 'Internal server error' });
  }
};

module.exports = {
  createSubscription,
  capturePayment,
  forceActivatePlan,
  subscribeToPlan,
  getSubscriptionByOrgId,
  getActiveAndUpcomingPlans,
  renewSubscription,
  getSubscriptionHistory,
  cancelSubscription
};

