const RecurringPaymentTransaction = require('../models/RecurringPaymentTransaction');
const { Subscription } = require('../../../models');
const { activateSubscriptionAfterPayment } = require('../utils/subscriptionActivation');
const paypalRecurringService = require('../services/paypalRecurringService');

/**
 * Handle PayPal webhook events
 */
const handlePayPalWebhook = async (req, res) => {
  try {
    const webhookEvent = req.body;
    const headers = req.headers;

    console.log('PayPal webhook received---------------------------------------------:', webhookEvent);
    // Verify webhook signature
    const isValid = await paypalRecurringService.verifyWebhookSignature(headers, webhookEvent);
    if (!isValid) {
      return res.status(401).json({ message: 'Invalid webhook signature' });
    }

    const eventType = webhookEvent.event_type;
    const resource = webhookEvent.resource;

    console.log(`PayPal webhook received: ${eventType}`);

    // Handle different event types
    switch (eventType) {
      case 'BILLING.SUBSCRIPTION.ACTIVATED':
      case 'BILLING.SUBSCRIPTION.CREATED':
        await handleSubscriptionCreated(resource);
        break;

      case 'PAYMENT.SALE.COMPLETED':
        await handlePaymentSuccess(resource);
        break;

      case 'PAYMENT.SALE.DENIED':
      case 'PAYMENT.SALE.REFUNDED':
        await handlePaymentFailed(resource);
        break;

      case 'BILLING.SUBSCRIPTION.CANCELLED':
      case 'BILLING.SUBSCRIPTION.EXPIRED':
        await handleSubscriptionCancelled(resource);
        break;

      default:
        console.log(`Unhandled PayPal webhook event: ${eventType}`);
    }

    return res.status(200).json({ received: true });
  } catch (error) {
    console.error('PayPal webhook error:', error);
    return res.status(500).json({ message: 'Webhook processing failed', error: error.message });
  }
};

/**
 * Handle subscription created/activated
 */
async function handleSubscriptionCreated(resource) {
  const subscriptionId = resource.id;
  const status = resource.status;

  // Find existing transaction
  const transaction = await RecurringPaymentTransaction.findOne({
    where: {
      gateway_subscription_id: subscriptionId,
      provider: 'paypal'
    }
  });

  if (transaction) {
    await transaction.update({
      status: status,
      payment_response: resource
    });
  }
}

/**
 * Handle successful payment
 */
async function handlePaymentSuccess(resource) {
  const subscriptionId = resource.billing_agreement_id || resource.subscription_id;
  const paymentId = resource.id;
  const amount = parseFloat(resource.amount?.total || resource.amount?.value || 0);
  const currency = resource.amount?.currency || resource.amount?.currency_code || 'USD';

  // Find subscription transaction
  const transaction = await RecurringPaymentTransaction.findOne({
    where: {
      gateway_subscription_id: subscriptionId,
      provider: 'paypal'
    },
    order: [['created_at', 'DESC']]
  });

  if (!transaction) {
    console.error(`PayPal payment success: No transaction found for subscription ${subscriptionId}`);
    return;
  }

  // Check if this is the first payment
  const existingSubscription = await Subscription.findOne({
    where: {
      gateway_subscription_id: subscriptionId,
      tenant_id: transaction.tenant_id
    }
  });

  const isFirstPayment = !existingSubscription;

  // Record payment transaction
  await RecurringPaymentTransaction.create({
    tenant_id: transaction.tenant_id,
    subscription_id: existingSubscription?.id || null,
    provider: 'paypal',
    transaction_type: 'payment_success',
    gateway_subscription_id: subscriptionId,
    gateway_payment_id: paymentId,
    gateway_order_id: resource.parent_payment || null,
    amount: amount,
    currency: currency,
    status: 'COMPLETED',
    billing_cycle: transaction.billing_cycle,
    next_billing_date: resource.next_billing_date ? new Date(resource.next_billing_date) : null,
    payment_response: resource,
    error_response: null,
    metadata: {
      ...transaction.metadata,
      cycle_number: existingSubscription ? (existingSubscription.metadata?.cycle_number || 0) + 1 : 1
    }
  });

  // Activate subscription using existing logic
  if (isFirstPayment) {
    const activationResult = await activateSubscriptionAfterPayment({
      tenantId: transaction.tenant_id,
      planId: transaction.metadata.plan_id,
      paymentResult: {
        transaction_id: paymentId,
        payment_id: paymentId,
        order_id: resource.parent_payment,
        amount: amount,
        currency: currency
      },
      provider: 'paypal',
      gatewaySubscriptionId: subscriptionId,
      isFirstPayment: true
    });

    // Update transaction with subscription ID
    if (activationResult.subscription) {
      await RecurringPaymentTransaction.update(
        { subscription_id: activationResult.subscription.id },
        { where: { gateway_subscription_id: subscriptionId, transaction_type: 'payment_success' } }
      );
    }
  } else {
    // Extend existing subscription
    const extendResult = await activateSubscriptionAfterPayment({
      tenantId: transaction.tenant_id,
      planId: transaction.metadata.plan_id,
      paymentResult: {
        transaction_id: paymentId,
        payment_id: paymentId,
        order_id: resource.parent_payment,
        amount: amount,
        currency: currency
      },
      provider: 'paypal',
      gatewaySubscriptionId: subscriptionId,
      isFirstPayment: false
    });

    // Update transaction with subscription ID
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
async function handlePaymentFailed(resource) {
  const subscriptionId = resource.billing_agreement_id || resource.subscription_id;
  const paymentId = resource.id;

  const transaction = await RecurringPaymentTransaction.findOne({
    where: {
      gateway_subscription_id: subscriptionId,
      provider: 'paypal'
    },
    order: [['created_at', 'DESC']]
  });

  if (transaction) {
    await RecurringPaymentTransaction.create({
      tenant_id: transaction.tenant_id,
      subscription_id: null,
      provider: 'paypal',
      transaction_type: 'payment_failed',
      gateway_subscription_id: subscriptionId,
      gateway_payment_id: paymentId,
      gateway_order_id: null,
      amount: parseFloat(resource.amount?.total || resource.amount?.value || 0),
      currency: resource.amount?.currency || resource.amount?.currency_code || 'USD',
      status: 'FAILED',
      billing_cycle: transaction.billing_cycle,
      next_billing_date: null,
      payment_response: null,
      error_response: resource,
      metadata: transaction.metadata
    });
  }
}

/**
 * Handle subscription cancelled
 */
async function handleSubscriptionCancelled(resource) {
  const subscriptionId = resource.id;

  const transaction = await RecurringPaymentTransaction.findOne({
    where: {
      gateway_subscription_id: subscriptionId,
      provider: 'paypal'
    },
    order: [['created_at', 'DESC']]
  });

  if (transaction) {
    await RecurringPaymentTransaction.create({
      tenant_id: transaction.tenant_id,
      subscription_id: null,
      provider: 'paypal',
      transaction_type: 'subscription_cancelled',
      gateway_subscription_id: subscriptionId,
      gateway_payment_id: null,
      gateway_order_id: null,
      amount: null,
      currency: null,
      status: 'CANCELLED',
      billing_cycle: transaction.billing_cycle,
      next_billing_date: null,
      payment_response: resource,
      error_response: null,
      metadata: transaction.metadata
    });

    // Update subscription status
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
  handlePayPalWebhook
};

