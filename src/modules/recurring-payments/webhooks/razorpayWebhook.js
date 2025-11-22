const RecurringPaymentTransaction = require('../models/RecurringPaymentTransaction');
const { Subscription } = require('../../../models');
const { activateSubscriptionAfterPayment } = require('../utils/subscriptionActivation');
const razorpayRecurringService = require('../services/razorpayRecurringService');

/**
 * Handle Razorpay webhook events
 */
const handleRazorpayWebhook = async (req, res) => {
  try {
    const webhookData = req.body;
    const signature = req.headers['x-razorpay-signature'];
    const body = JSON.stringify(webhookData);

    // Verify webhook signature
    const isValid = razorpayRecurringService.verifyWebhookSignature(signature, body);
    if (!isValid) {
      return res.status(401).json({ message: 'Invalid webhook signature' });
    }

    const eventType = webhookData.event;
    const payload = webhookData.payload || {};

    console.log(`Razorpay webhook received: ${eventType}`);

    // Handle different event types
    switch (eventType) {
      case 'subscription.activated':
      case 'subscription.created':
        await handleSubscriptionCreated(payload.subscription?.entity || payload.subscription);
        break;

      case 'payment.captured':
      case 'subscription.charged':
        await handlePaymentSuccess(payload.payment?.entity || payload.payment, payload.subscription?.entity || payload.subscription);
        break;

      case 'payment.failed':
      case 'subscription.charge_failed':
        await handlePaymentFailed(payload.payment?.entity || payload.payment, payload.subscription?.entity || payload.subscription);
        break;

      case 'subscription.cancelled':
      case 'subscription.expired':
        await handleSubscriptionCancelled(payload.subscription?.entity || payload.subscription);
        break;

      default:
        console.log(`Unhandled Razorpay webhook event: ${eventType}`);
    }

    return res.status(200).json({ received: true });
  } catch (error) {
    console.error('Razorpay webhook error:', error);
    return res.status(500).json({ message: 'Webhook processing failed', error: error.message });
  }
};

/**
 * Handle subscription created/activated
 */
async function handleSubscriptionCreated(subscriptionData) {
  const subscriptionId = subscriptionData.id;
  const status = subscriptionData.status;

  const transaction = await RecurringPaymentTransaction.findOne({
    where: {
      gateway_subscription_id: subscriptionId,
      provider: 'razorpay'
    }
  });

  if (transaction) {
    await transaction.update({
      status: status,
      payment_response: subscriptionData
    });
  }
}

/**
 * Handle successful payment
 */
async function handlePaymentSuccess(paymentData, subscriptionData) {
  const subscriptionId = subscriptionData?.id || paymentData?.subscription_id;
  const paymentId = paymentData.id;
  const orderId = paymentData.order_id;
  const amount = parseFloat(paymentData.amount || 0) / 100; // Razorpay amounts are in paise
  const currency = paymentData.currency || 'INR';

  const transaction = await RecurringPaymentTransaction.findOne({
    where: {
      gateway_subscription_id: subscriptionId,
      provider: 'razorpay'
    },
    order: [['created_at', 'DESC']]
  });

  if (!transaction) {
    console.error(`Razorpay payment success: No transaction found for subscription ${subscriptionId}`);
    return;
  }

  const existingSubscription = await Subscription.findOne({
    where: {
      gateway_subscription_id: subscriptionId,
      tenant_id: transaction.tenant_id
    }
  });

  const isFirstPayment = !existingSubscription;

  await RecurringPaymentTransaction.create({
    tenant_id: transaction.tenant_id,
    subscription_id: existingSubscription?.id || null,
    provider: 'razorpay',
    transaction_type: 'payment_success',
    gateway_subscription_id: subscriptionId,
    gateway_payment_id: paymentId,
    gateway_order_id: orderId,
    amount: amount,
    currency: currency,
    status: 'captured',
    billing_cycle: transaction.billing_cycle,
    next_billing_date: subscriptionData?.current_end ? new Date(subscriptionData.current_end * 1000) : null,
    payment_response: { payment: paymentData, subscription: subscriptionData },
    error_response: null,
    metadata: {
      ...transaction.metadata,
      cycle_number: existingSubscription ? (existingSubscription.metadata?.cycle_number || 0) + 1 : 1
    }
  });

  if (isFirstPayment) {
    const activationResult = await activateSubscriptionAfterPayment({
      tenantId: transaction.tenant_id,
      planId: transaction.metadata.plan_id,
      paymentResult: {
        transaction_id: paymentId,
        payment_id: paymentId,
        order_id: orderId,
        amount: amount,
        currency: currency
      },
      provider: 'razorpay',
      gatewaySubscriptionId: subscriptionId,
      isFirstPayment: true
    });

    if (activationResult.subscription) {
      await RecurringPaymentTransaction.update(
        { subscription_id: activationResult.subscription.id },
        { where: { gateway_subscription_id: subscriptionId, transaction_type: 'payment_success' } }
      );
    }
  } else {
    const extendResult = await activateSubscriptionAfterPayment({
      tenantId: transaction.tenant_id,
      planId: transaction.metadata.plan_id,
      paymentResult: {
        transaction_id: paymentId,
        payment_id: paymentId,
        order_id: orderId,
        amount: amount,
        currency: currency
      },
      provider: 'razorpay',
      gatewaySubscriptionId: subscriptionId,
      isFirstPayment: false
    });

    if (extendResult.subscription) {
      await RecurringPaymentTransaction.update(
        { subscription_id: extendResult.subscription.id },
        { 
          where: { 
            gateway_subscription_id: subscriptionId, 
            transaction_type: 'payment_success',
            gateway_payment_id: paymentId
          } 
        }
      );
    }
  }
}

/**
 * Handle failed payment
 */
async function handlePaymentFailed(paymentData, subscriptionData) {
  const subscriptionId = subscriptionData?.id || paymentData?.subscription_id;
  const paymentId = paymentData.id;

  const transaction = await RecurringPaymentTransaction.findOne({
    where: {
      gateway_subscription_id: subscriptionId,
      provider: 'razorpay'
    },
    order: [['created_at', 'DESC']]
  });

  if (transaction) {
    await RecurringPaymentTransaction.create({
      tenant_id: transaction.tenant_id,
      subscription_id: null,
      provider: 'razorpay',
      transaction_type: 'payment_failed',
      gateway_subscription_id: subscriptionId,
      gateway_payment_id: paymentId,
      gateway_order_id: paymentData.order_id || null,
      amount: parseFloat(paymentData.amount || 0) / 100,
      currency: paymentData.currency || 'INR',
      status: 'failed',
      billing_cycle: transaction.billing_cycle,
      next_billing_date: null,
      payment_response: null,
      error_response: { payment: paymentData, subscription: subscriptionData },
      metadata: transaction.metadata
    });
  }
}

/**
 * Handle subscription cancelled
 */
async function handleSubscriptionCancelled(subscriptionData) {
  const subscriptionId = subscriptionData.id;

  const transaction = await RecurringPaymentTransaction.findOne({
    where: {
      gateway_subscription_id: subscriptionId,
      provider: 'razorpay'
    },
    order: [['created_at', 'DESC']]
  });

  if (transaction) {
    await RecurringPaymentTransaction.create({
      tenant_id: transaction.tenant_id,
      subscription_id: null,
      provider: 'razorpay',
      transaction_type: 'subscription_cancelled',
      gateway_subscription_id: subscriptionId,
      gateway_payment_id: null,
      gateway_order_id: null,
      amount: null,
      currency: null,
      status: 'cancelled',
      billing_cycle: transaction.billing_cycle,
      next_billing_date: null,
      payment_response: subscriptionData,
      error_response: null,
      metadata: transaction.metadata
    });

    const subscription = await Subscription.findOne({
      where: {
        gateway_subscription_id: subscriptionId,
        tenant_id: transaction.tenant_id
      }
    });

    if (subscription) {
      await subscription.update({
        status: 'Cancelled',
        auto_renew: false
      });
    }
  }
}

module.exports = {
  handleRazorpayWebhook
};

