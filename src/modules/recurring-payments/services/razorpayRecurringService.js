const axios = require('axios');

const getBaseUrl = () => {
  return 'https://api.razorpay.com/v1';
};

const getAuthHeaders = () => {
  const keyId = process.env.RAZORPAY_KEY_ID;
  const keySecret = process.env.RAZORPAY_KEY_SECRET;

  if (!keyId || !keySecret) {
    throw new Error('Razorpay credentials not configured. Please set RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET');
  }

  const credentials = Buffer.from(`${keyId}:${keySecret}`).toString('base64');

  return {
    'Authorization': `Basic ${credentials}`,
    'Content-Type': 'application/json'
  };
};

/**
 * Create a Razorpay recurring subscription
 * @param {Object} params - Subscription parameters
 * @param {number} params.amount - Subscription amount
 * @param {string} params.currency - Currency code (e.g., 'INR')
 * @param {string} params.billingCycle - Billing cycle ('Monthly' or 'Yearly')
 * @param {string} params.planName - Plan name
 * @param {Object} params.customerDetails - Customer details
 * @returns {Promise<Object>} Subscription creation result
 */
async function createSubscription({
  amount,
  currency,
  billingCycle,
  planName,
  customerDetails
}) {
  try {
    const baseUrl = getBaseUrl();
    const headers = getAuthHeaders();

    // Razorpay amounts are in paise (smallest currency unit)
    const amountInPaise = Math.round(parseFloat(amount) * 100);

    // Determine subscription interval
    const interval = billingCycle === 'Yearly' ? 12 : 1; // months

    // Create plan
    const planData = {
      period: 'monthly',
      interval: interval,
      item: {
        name: planName || `Subscription Plan - ${billingCycle}`,
        amount: amountInPaise,
        currency: currency || 'INR',
        description: `${planName} - ${billingCycle} recurring subscription`
      },
      notes: {
        plan_name: planName,
        billing_cycle: billingCycle,
        tenant_id: customerDetails.tenant_id.toString()
      }
    };

    const planResponse = await axios.post(
      `${baseUrl}/plans`,
      planData,
      { headers }
    );

    const planId = planResponse.data.id;

    // Create customer if not exists
    let customerId = customerDetails.razorpay_customer_id;
    if (!customerId) {
      const customerData = {
        name: customerDetails.name || 'Customer',
        email: customerDetails.email,
        contact: customerDetails.phone || '9999999999',
        notes: {
          tenant_id: customerDetails.tenant_id.toString()
        }
      };

      const customerResponse = await axios.post(
        `${baseUrl}/customers`,
        customerData,
        { headers }
      );

      customerId = customerResponse.data.id;
    }

    // Create subscription
    const subscriptionData = {
      plan_id: planId,
      customer_notify: 1,
      total_count: null, // Infinite subscription
      start_at: Math.floor(Date.now() / 1000) + 60, // Start 1 minute from now
      notes: {
        plan_name: planName,
        billing_cycle: billingCycle,
        tenant_id: customerDetails.tenant_id.toString()
      }
    };

    const subscriptionResponse = await axios.post(
      `${baseUrl}/subscriptions`,
      subscriptionData,
      { headers }
    );

    const subscription = subscriptionResponse.data;

    return {
      success: true,
      subscription_id: subscription.id,
      plan_id: planId,
      customer_id: customerId,
      status: subscription.status,
      short_url: subscription.short_url,
      razorpay_customer_id: customerId
    };
  } catch (error) {
    console.error('Razorpay create subscription error:', error.response?.data || error.message);
    throw error;
  }
}

/**
 * Get subscription details
 * @param {string} subscriptionId - Razorpay subscription ID
 * @returns {Promise<Object>} Subscription details
 */
async function getSubscriptionDetails(subscriptionId) {
  try {
    const baseUrl = getBaseUrl();
    const headers = getAuthHeaders();

    const response = await axios.get(
      `${baseUrl}/subscriptions/${subscriptionId}`,
      { headers }
    );

    return {
      success: true,
      subscription: response.data
    };
  } catch (error) {
    console.error('Razorpay get subscription error:', error.response?.data || error.message);
    throw error;
  }
}

/**
 * Cancel a subscription
 * @param {string} subscriptionId - Razorpay subscription ID
 * @returns {Promise<Object>} Cancellation result
 */
async function cancelSubscription(subscriptionId) {
  try {
    const baseUrl = getBaseUrl();
    const headers = getAuthHeaders();

    const response = await axios.post(
      `${baseUrl}/subscriptions/${subscriptionId}/cancel`,
      {},
      { headers }
    );

    return {
      success: true,
      subscription: response.data,
      message: 'Subscription cancelled successfully'
    };
  } catch (error) {
    console.error('Razorpay cancel subscription error:', error.response?.data || error.message);
    throw error;
  }
}

/**
 * Verify webhook signature
 * @param {string} signature - Webhook signature from header
 * @param {string} body - Request body as string
 * @returns {boolean} Whether signature is valid
 */
function verifyWebhookSignature(signature, body) {
  const crypto = require('crypto');
  const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET;

  if (!webhookSecret) {
    console.warn('RAZORPAY_WEBHOOK_SECRET not set, skipping webhook verification');
    return true; // In development, allow without verification
  }

  const expectedSignature = crypto
    .createHmac('sha256', webhookSecret)
    .update(body)
    .digest('hex');

  return crypto.timingSafeEqual(
    Buffer.from(signature),
    Buffer.from(expectedSignature)
  );
}

module.exports = {
  createSubscription,
  getSubscriptionDetails,
  cancelSubscription,
  verifyWebhookSignature
};

