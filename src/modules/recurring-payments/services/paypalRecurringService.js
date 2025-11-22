const paypal = require('@paypal/checkout-server-sdk');
const axios = require('axios');

/**
 * Setup PayPal SDK environment
 */
function environment() {
  const clientId = process.env.PAYPAL_CLIENT_ID;
  const clientSecret = process.env.PAYPAL_CLIENT_SECRET;
  const mode = process.env.PAYPAL_MODE || 'sandbox';

  if (!clientId || !clientSecret) {
    throw new Error('PayPal credentials not configured. Please set PAYPAL_CLIENT_ID and PAYPAL_CLIENT_SECRET');
  }

  return mode === 'live'
    ? new paypal.core.LiveEnvironment(clientId, clientSecret)
    : new paypal.core.SandboxEnvironment(clientId, clientSecret);
}

/**
 * Get PayPal client
 */
function client() {
  return new paypal.core.PayPalHttpClient(environment());
}

/**
 * Get PayPal access token for REST API calls
 */
async function getAccessToken() {
  const clientId = process.env.PAYPAL_CLIENT_ID;
  const clientSecret = process.env.PAYPAL_CLIENT_SECRET;
  const mode = process.env.PAYPAL_MODE || 'sandbox';
  const baseUrl = mode === 'live' 
    ? 'https://api-m.paypal.com' 
    : 'https://api-m.sandbox.paypal.com';

  const credentials = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');
  
  const response = await axios.post(
    `${baseUrl}/v1/oauth2/token`,
    'grant_type=client_credentials',
    {
      headers: {
        'Authorization': `Basic ${credentials}`,
        'Content-Type': 'application/x-www-form-urlencoded'
      }
    }
  );

  return response.data.access_token;
}

/**
 * Create a PayPal recurring subscription
 * @param {Object} params - Subscription parameters
 * @param {number} params.amount - Subscription amount
 * @param {string} params.currency - Currency code (e.g., 'USD')
 * @param {string} params.billingCycle - Billing cycle ('Monthly' or 'Yearly')
 * @param {string} params.planName - Plan name
 * @param {string} params.returnUrl - Return URL after approval
 * @param {string} params.cancelUrl - Cancel URL
 * @param {Object} params.customerDetails - Customer details
 * @returns {Promise<Object>} Subscription creation result
 */
async function createSubscription({
  amount,
  currency,
  billingCycle,
  planName,
  returnUrl,
  cancelUrl,
  customerDetails
}) {
  try {
    const accessToken = await getAccessToken();
    const mode = process.env.PAYPAL_MODE || 'sandbox';
    const baseUrl = mode === 'live' 
      ? 'https://api-m.paypal.com' 
      : 'https://api-m.sandbox.paypal.com';

    // Step 1: Create Product first (required by PayPal)
    const productData = {
      name: planName || 'Subscription Plan',
      description: `${planName} - ${billingCycle} recurring subscription`,
      type: 'SERVICE',
      category: 'SOFTWARE'
    };

    // Only include image_url if it's a valid non-empty URL
    const imageUrl = process.env.APP_LOGO_URL;
    if (imageUrl && imageUrl.trim() !== '' && imageUrl.startsWith('http')) {
      productData.image_url = imageUrl;
    }

    // Only include home_url if it's a valid HTTPS URL (PayPal doesn't accept HTTP)
    const appUrl = process.env.APP_URL;
    if (appUrl && appUrl.startsWith('https://')) {
      productData.home_url = appUrl;
    } else if (!appUrl || appUrl.startsWith('http://')) {
      // Use a default HTTPS URL if APP_URL is HTTP or not set
      productData.home_url = 'https://ranblitz.com';
    }

    const productResponse = await axios.post(
      `${baseUrl}/v1/catalogs/products`,
      productData,
      {
        headers: {
          'Authorization': `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
          'Prefer': 'return=representation'
        }
      }
    );

    const productId = productResponse.data.id;

    // Step 2: Create Plan using the Product ID
    const frequency = billingCycle === 'Yearly' ? 1 : 1;
    const intervalUnit = billingCycle === 'Yearly' ? 'YEAR' : 'MONTH';
    const totalCycles = null; // Infinite subscription

    const planData = {
      product_id: productId,
      name: planName || 'Subscription Plan',
      description: `${planName} - ${billingCycle} subscription`,
      status: 'ACTIVE',
      billing_cycles: [{
        frequency: {
          interval_unit: intervalUnit,
          interval_count: frequency
        },
        tenure_type: 'REGULAR',
        sequence: 1,
        total_cycles: totalCycles,
        pricing_scheme: {
          fixed_price: {
            value: amount.toFixed(2),
            currency_code: currency
          }
        }
      }],
      payment_preferences: {
        auto_bill_outstanding: true,
        setup_fee: {
          value: '0',
          currency_code: currency
        },
        setup_fee_failure_action: 'CONTINUE',
        payment_failure_threshold: 3
      }
    };

    // Create plan
    const planResponse = await axios.post(
      `${baseUrl}/v1/billing/plans`,
      planData,
      {
        headers: {
          'Authorization': `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
          'Prefer': 'return=representation'
        }
      }
    );

    const planId = planResponse.data.id;

    // Create subscription
    const subscriptionData = {
      plan_id: planId,
      start_time: new Date(Date.now() + 60000).toISOString(), // Start 1 minute from now
      subscriber: {
        name: {
          given_name: customerDetails.name?.split(' ')[0] || 'Customer',
          surname: customerDetails.name?.split(' ').slice(1).join(' ') || 'User'
        },
        email_address: customerDetails.email
      },
      application_context: {
        brand_name: process.env.APP_NAME || 'Ranblitz',
        locale: 'en-US',
        shipping_preference: 'NO_SHIPPING',
        user_action: 'SUBSCRIBE_NOW',
        payment_method: {
          payer_selected: 'PAYPAL',
          payee_preferred: 'IMMEDIATE_PAYMENT_REQUIRED'
        },
        return_url: returnUrl,
        cancel_url: cancelUrl
      }
    };

    const subscriptionResponse = await axios.post(
      `${baseUrl}/v1/billing/subscriptions`,
      subscriptionData,
      {
        headers: {
          'Authorization': `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
          'Prefer': 'return=representation'
        }
      }
    );

    const subscription = subscriptionResponse.data;

    return {
      success: true,
      subscription_id: subscription.id,
      plan_id: planId,
      status: subscription.status,
      links: subscription.links,
      approval_url: subscription.links?.find(link => link.rel === 'approve')?.href
    };
  } catch (error) {
    console.error('PayPal create subscription error:', error.response?.data || error.message);
    throw error;
  }
}

/**
 * Get subscription details
 * @param {string} subscriptionId - PayPal subscription ID
 * @returns {Promise<Object>} Subscription details
 */
async function getSubscriptionDetails(subscriptionId) {
  try {
    const accessToken = await getAccessToken();
    const mode = process.env.PAYPAL_MODE || 'sandbox';
    const baseUrl = mode === 'live' 
      ? 'https://api-m.paypal.com' 
      : 'https://api-m.sandbox.paypal.com';

    const response = await axios.get(
      `${baseUrl}/v1/billing/subscriptions/${subscriptionId}`,
      {
        headers: {
          'Authorization': `Bearer ${accessToken}`,
          'Content-Type': 'application/json'
        }
      }
    );

    return {
      success: true,
      subscription: response.data
    };
  } catch (error) {
    console.error('PayPal get subscription error:', error.response?.data || error.message);
    throw error;
  }
}

/**
 * Cancel a subscription
 * @param {string} subscriptionId - PayPal subscription ID
 * @param {string} reason - Cancellation reason
 * @returns {Promise<Object>} Cancellation result
 */
async function cancelSubscription(subscriptionId, reason = 'User requested cancellation') {
  try {
    const accessToken = await getAccessToken();
    const mode = process.env.PAYPAL_MODE || 'sandbox';
    const baseUrl = mode === 'live' 
      ? 'https://api-m.paypal.com' 
      : 'https://api-m.sandbox.paypal.com';

    await axios.post(
      `${baseUrl}/v1/billing/subscriptions/${subscriptionId}/cancel`,
      {
        reason: reason
      },
      {
        headers: {
          'Authorization': `Bearer ${accessToken}`,
          'Content-Type': 'application/json'
        }
      }
    );

    return {
      success: true,
      message: 'Subscription cancelled successfully'
    };
  } catch (error) {
    console.error('PayPal cancel subscription error:', error.response?.data || error.message);
    throw error;
  }
}

/**
 * Verify webhook signature
 * @param {Object} headers - Request headers
 * @param {Object} body - Request body
 * @returns {Promise<boolean>} Whether signature is valid
 */
async function verifyWebhookSignature(headers, body) {
  // PayPal webhook verification implementation
  // This is a simplified version - implement full verification in production
  try {
    const accessToken = await getAccessToken();
    const mode = process.env.PAYPAL_MODE || 'sandbox';
    const baseUrl = mode === 'live' 
      ? 'https://api-m.paypal.com' 
      : 'https://api-m.sandbox.paypal.com';

    const webhookId = process.env.PAYPAL_WEBHOOK_ID;
    if (!webhookId) {
      console.warn('PAYPAL_WEBHOOK_ID not set, skipping webhook verification');
      return true; // In development, allow without verification
    }

    // Verify webhook signature with PayPal
    const verifyResponse = await axios.post(
      `${baseUrl}/v1/notifications/verify-webhook-signature`,
      {
        auth_algo: headers['paypal-auth-algo'],
        cert_url: headers['paypal-cert-url'],
        transmission_id: headers['paypal-transmission-id'],
        transmission_sig: headers['paypal-transmission-sig'],
        transmission_time: headers['paypal-transmission-time'],
        webhook_id: webhookId,
        webhook_event: body
      },
      {
        headers: {
          'Authorization': `Bearer ${accessToken}`,
          'Content-Type': 'application/json'
        }
      }
    );

    return verifyResponse.data.verification_status === 'SUCCESS';
  } catch (error) {
    console.error('PayPal webhook verification error:', error);
    return false;
  }
}

module.exports = {
  createSubscription,
  getSubscriptionDetails,
  cancelSubscription,
  verifyWebhookSignature
};

