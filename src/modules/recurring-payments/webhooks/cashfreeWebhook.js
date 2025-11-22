const RecurringPaymentTransaction = require('../models/RecurringPaymentTransaction');
const { Subscription } = require('../../../models');
const { activateSubscriptionAfterPayment } = require('../utils/subscriptionActivation');
const cashfreeRecurringService = require('../services/cashfreeRecurringService');

/**
 * Handle Cashfree webhook events
 */
const handleCashfreeWebhook = async (req, res) => {
  try {
    const webhookData = req.body;
    const headers = req.headers;

    // Verify webhook signature
    const isValid = await cashfreeRecurringService.verifyWebhookSignature(headers, webhookData);
    if (!isValid) {
      return res.status(401).json({ message: 'Invalid webhook signature' });
    }

    const eventType = webhookData.type || webhookData.event;
    const data = webhookData.data || webhookData;

    console.log(`Cashfree webhook received: ${eventType}`);

    // Handle different event types
    switch (eventType) {
      case 'SUBSCRIPTION_ACTIVATED':
      case 'SUBSCRIPTION_CREATED':
        await handleSubscriptionCreated(data);
        break;

      case 'PAYMENT_SUCCESS':
      case 'PAYMENT_USER_CONFIRMED':
        await handlePaymentSuccess(data);
        break;

      case 'PAYMENT_FAILED':
      case 'PAYMENT_DECLINED':
        await handlePaymentFailed(data);
        break;

      case 'SUBSCRIPTION_CANCELLED':
      case 'SUBSCRIPTION_EXPIRED':
        await handleSubscriptionCancelled(data);
        break;

      default:
        console.log(`Unhandled Cashfree webhook event: ${eventType}`);
    }

    return res.status(200).json({ received: true });
  } catch (error) {
    console.error('Cashfree webhook error:', error);
    return res.status(500).json({ message: 'Webhook processing failed', error: error.message });
  }
};

/**
 * Handle subscription created/activated
 */
async function handleSubscriptionCreated(data) {
  const subscriptionId = data.subscription_id || data.subscriptionId;
  const status = data.status || 'ACTIVE';

  const transaction = await RecurringPaymentTransaction.findOne({
    where: {
      gateway_subscription_id: subscriptionId,
      provider: 'cashfree'
    }
  });

  if (transaction) {
    await transaction.update({
      status: status,
      payment_response: data
    });
  }
}

/**
 * Handle successful payment
 */
async function handlePaymentSuccess(data) {
  const subscriptionId = data.subscription_id || data.subscriptionId;
  const paymentId = data.payment_id || data.paymentId || data.cf_payment_id;
  const orderId = data.order_id || data.orderId;
  const amount = parseFloat(data.payment_amount || data.amount || 0);
  const currency = data.payment_currency || data.currency || 'INR';

  const transaction = await RecurringPaymentTransaction.findOne({
    where: {
      gateway_subscription_id: subscriptionId,
      provider: 'cashfree'
    },
    order: [['created_at', 'DESC']]
  });

  if (!transaction) {
    console.error(`Cashfree payment success: No transaction found for subscription ${subscriptionId}`);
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
    provider: 'cashfree',
    transaction_type: 'payment_success',
    gateway_subscription_id: subscriptionId,
    gateway_payment_id: paymentId,
    gateway_order_id: orderId,
    amount: amount,
    currency: currency,
    status: 'SUCCESS',
    billing_cycle: transaction.billing_cycle,
    next_billing_date: data.next_billing_date ? new Date(data.next_billing_date) : null,
    payment_response: data,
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
      provider: 'cashfree',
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
      provider: 'cashfree',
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
async function handlePaymentFailed(data) {
  const subscriptionId = data.subscription_id || data.subscriptionId;
  const paymentId = data.payment_id || data.paymentId;

  const transaction = await RecurringPaymentTransaction.findOne({
    where: {
      gateway_subscription_id: subscriptionId,
      provider: 'cashfree'
    },
    order: [['created_at', 'DESC']]
  });

  if (transaction) {
    await RecurringPaymentTransaction.create({
      tenant_id: transaction.tenant_id,
      subscription_id: null,
      provider: 'cashfree',
      transaction_type: 'payment_failed',
      gateway_subscription_id: subscriptionId,
      gateway_payment_id: paymentId,
      gateway_order_id: data.order_id || null,
      amount: parseFloat(data.payment_amount || data.amount || 0),
      currency: data.payment_currency || data.currency || 'INR',
      status: 'FAILED',
      billing_cycle: transaction.billing_cycle,
      next_billing_date: null,
      payment_response: null,
      error_response: data,
      metadata: transaction.metadata
    });
  }
}

/**
 * Handle subscription cancelled
 */
async function handleSubscriptionCancelled(data) {
  const subscriptionId = data.subscription_id || data.subscriptionId;

  const transaction = await RecurringPaymentTransaction.findOne({
    where: {
      gateway_subscription_id: subscriptionId,
      provider: 'cashfree'
    },
    order: [['created_at', 'DESC']]
  });

  if (transaction) {
    await RecurringPaymentTransaction.create({
      tenant_id: transaction.tenant_id,
      subscription_id: null,
      provider: 'cashfree',
      transaction_type: 'subscription_cancelled',
      gateway_subscription_id: subscriptionId,
      gateway_payment_id: null,
      gateway_order_id: null,
      amount: null,
      currency: null,
      status: 'CANCELLED',
      billing_cycle: transaction.billing_cycle,
      next_billing_date: null,
      payment_response: data,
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
  handleCashfreeWebhook
};

