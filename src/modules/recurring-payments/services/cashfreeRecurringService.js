const axios = require('axios');

const getBaseUrl = () => {
  const mode = process.env.CASHFREE_MODE || 'sandbox';
  return mode === 'live' 
    ? 'https://api.cashfree.com/pg' 
    : 'https://sandbox.cashfree.com/pg';
};

const getHeaders = () => {
  const clientId = process.env.CASHFREE_CLIENT_ID;
  const clientSecret = process.env.CASHFREE_CLIENT_SECRET;

  if (!clientId || !clientSecret) {
    throw new Error('Cashfree credentials not configured. Please set CASHFREE_CLIENT_ID and CASHFREE_CLIENT_SECRET');
  }

  return {
    'x-client-id': clientId,
    'x-client-secret': clientSecret,
    'x-api-version': '2022-09-01', // Official API version for subscriptions
    'Content-Type': 'application/json'
  };
};

/**
 * Create a Cashfree recurring subscription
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
  returnUrl,
  customerDetails
}) {
  try {
    // Validate amount
    if (!amount || isNaN(parseFloat(amount))) {
      throw new Error('Amount is required and must be a valid number');
    }

    const baseUrl = getBaseUrl();
    const headers = getHeaders();

    // Determine subscription period based on billing cycle
    // Cashfree uses period_unit: DAY, WEEK, MONTH, YEAR
    let periodUnit = 'MONTH';
    let period = 1;
    
    if (billingCycle === 'Yearly') {
      periodUnit = 'MONTH';
      period = 12;
    } else if (billingCycle === 'Monthly') {
      periodUnit = 'MONTH';
      period = 1;
    } else if (billingCycle === 'Weekly') {
      periodUnit = 'WEEK';
      period = 1;
    } else if (billingCycle === 'Daily') {
      periodUnit = 'DAY';
      period = 1;
    }

    // Ensure amount is a valid number
    const subscriptionAmount = parseFloat(amount);
    if (isNaN(subscriptionAmount) || subscriptionAmount <= 0) {
      throw new Error('Amount must be a valid positive number');
    }

    // Generate unique subscription ID
    const subscriptionId = `sub_${Date.now()}_${customerDetails.tenant_id}`;

    // First, create a plan (Cashfree requires plan_id in plan_details)
    const planId = `plan_${Date.now()}_${customerDetails.tenant_id}`;
    const planData = {
      plan_id: planId,
      plan_name: planName || `Subscription Plan - ${billingCycle}`,
      plan_type: 'PERIODIC',
      plan_currency: currency || 'INR',
      plan_recurring_amount: subscriptionAmount,
      plan_max_amount: subscriptionAmount,
      plan_max_cycles: 0, // 0 means infinite
      plan_intervals: period,
      plan_interval_type: periodUnit
    };

    let planResponse;
    try {
      planResponse = await axios.post(
        `${baseUrl}/plans`,
        planData,
        { headers }
      );
      console.log('Cashfree plan created:', JSON.stringify(planResponse.data, null, 2));
    } catch (planError) {
      console.error('Cashfree plan creation error:', planError.response?.data || planError.message);
      console.error('Plan request payload:', JSON.stringify(planData, null, 2));
      const errorMessage = planError.response?.data?.message || 
                           planError.response?.data?.error || 
                           planError.message;
      throw new Error(`Failed to create Cashfree plan: ${errorMessage}`);
    }

    const returnedPlanId = planResponse.data?.plan_id || planResponse.data?.planId || planId;

    // Create subscription with plan_details
    const subscriptionData = {
      subscription_id: subscriptionId,
      subscription_type: 'PERIODIC',
      plan_details: {
        plan_id: returnedPlanId
      },
      customer_details: {
        customer_id: customerDetails.customer_id || `tenant_${customerDetails.tenant_id}`,
        customer_email: customerDetails.email,
        customer_phone: customerDetails.phone || '9999999999'
      },
      return_url: returnUrl || process.env.CASHFREE_RETURN_URL || `${process.env.APP_URL}/recurring-payment/success?subscription_id=${subscriptionId}&provider=cashfree`
    };

    let subscriptionResponse;
    try {
      subscriptionResponse = await axios.post(
        `${baseUrl}/subscriptions`,
        subscriptionData,
        { headers }
      );
    } catch (subscriptionError) {
      console.error('Cashfree subscription creation error:', subscriptionError.response?.data || subscriptionError.message);
      console.error('Subscription request payload sent:', JSON.stringify(subscriptionData, null, 2));
      const errorMessage = subscriptionError.response?.data?.message || 
                           subscriptionError.response?.data?.error || 
                           subscriptionError.message;
      throw new Error(`Failed to create Cashfree subscription: ${errorMessage}`);
    }

    const subscription = subscriptionResponse.data;

    // Log the full response to see what fields are available
    console.log('Cashfree subscription response:', JSON.stringify(subscription, null, 2));

    // Cashfree returns subscription_session_id
    const subscriptionSessionId = subscription.subscription_session_id || subscription.subscriptionSessionId;
    
    // Check if Cashfree provides any direct URL in response (preferred method)
    let approvalUrl = subscription.auth_link || 
                     subscription.authLink || 
                     subscription.authorization_url || 
                     subscription.authorizationUrl || 
                     subscription.payment_link || 
                     subscription.paymentLink || 
                     subscription.short_url ||
                     subscription.url;

    // If no direct URL provided, construct one from subscription_session_id
    // Note: This URL format may need to be accessed via POST or with specific headers
    if (!approvalUrl && subscriptionSessionId) {
      const mode = process.env.CASHFREE_MODE || 'sandbox';
      const approvalBaseUrl = mode === 'live' 
        ? 'https://www.cashfree.com/pg/subscription' 
        : 'https://sandbox.cashfree.com/pg/subscription';
      approvalUrl = `${approvalBaseUrl}/${subscriptionSessionId}`;
    }

    return {
      success: true,
      subscription_id: subscription.subscription_id || subscription.subscriptionId || subscriptionId,
      subscription_session_id: subscriptionSessionId,
      status: subscription.status,
      // For Cashfree subscriptions, approval must be done via SDK, not direct URL
      // Frontend should use: Cashfree SDK with subscriptionSessionId
      auth_link: approvalUrl,
      payment_link: subscription.payment_link || subscription.paymentLink,
      approval_url: approvalUrl,
      // Important: Use subscription_session_id with Cashfree SDK for approval
      requires_sdk: true,
      sdk_instructions: 'Use Cashfree JavaScript SDK with subscriptionSessionId for payment approval'
    };
  } catch (error) {
    console.error('Cashfree create subscription error:', error.response?.data || error.message);
    throw error;
  }
}

/**
 * Get subscription details
 * @param {string} subscriptionId - Cashfree subscription ID
 * @returns {Promise<Object>} Subscription details
 */
async function getSubscriptionDetails(subscriptionId) {
  try {
    const baseUrl = getBaseUrl();
    const headers = getHeaders();

    const response = await axios.get(
      `${baseUrl}/subscriptions/${subscriptionId}`,
      { headers }
    );

    // Log the full response to see what fields are available
    console.log('Cashfree get subscription response:', JSON.stringify(response.data, null, 2));

    const subscription = response.data;
    
    // Extract approval URL or payment link from subscription details
    const approvalUrl = subscription.auth_link || 
                       subscription.authLink || 
                       subscription.authorization_url || 
                       subscription.authorizationUrl || 
                       subscription.payment_link || 
                       subscription.paymentLink || 
                       subscription.short_url ||
                       subscription.url;

    return {
      success: true,
      subscription: subscription,
      approval_url: approvalUrl,
      subscription_session_id: subscription.subscription_session_id || subscription.subscriptionSessionId
    };
  } catch (error) {
    console.error('Cashfree get subscription error:', error.response?.data || error.message);
    throw error;
  }
}

/**
 * Get subscription approval URL
 * Creates a payment session from subscription if needed
 * @param {string} subscriptionId - Cashfree subscription ID
 * @param {string} returnUrl - Return URL after approval
 * @returns {Promise<Object>} Approval URL and session details
 */
async function getSubscriptionApprovalUrl(subscriptionId, returnUrl) {
  try {
    const baseUrl = getBaseUrl();
    const headers = getHeaders();

    // First, get subscription details
    const subscriptionDetails = await getSubscriptionDetails(subscriptionId);
    const subscription = subscriptionDetails.subscription;
    const subscriptionSessionId = subscription.subscription_session_id || subscription.subscriptionSessionId;

    // Check if subscription has a direct payment_link or auth_link
    if (subscription.payment_link || subscription.auth_link || subscription.authorization_url) {
      return {
        success: true,
        approval_url: subscription.payment_link || subscription.auth_link || subscription.authorization_url,
        subscription_session_id: subscriptionSessionId,
        payment_session_id: subscription.payment_session_id || subscription.paymentSessionId
      };
    }

    // Try to create a payment session/order for subscription approval
    // This creates an order that can be used with the SDK
    try {
      const orderData = {
        order_amount: subscription.amount || '0.01', // Minimal amount for approval
        order_currency: subscription.currency || 'INR',
        order_note: `Subscription approval for ${subscriptionId}`,
        customer_details: {
          customer_id: subscription.customer_details?.customer_id || `sub_${subscriptionId}`,
          customer_email: subscription.customer_details?.customer_email || 'customer@example.com',
          customer_phone: subscription.customer_details?.customer_phone || '9999999999'
        },
        order_meta: {
          payment_capture: 0, // Authorize only for subscription setup
          subscription_id: subscriptionId
        }
      };

      const orderResponse = await axios.post(`${baseUrl}/orders`, orderData, { headers });
      
      if (orderResponse.data && orderResponse.data.payment_session_id) {
        return {
          success: true,
          payment_session_id: orderResponse.data.payment_session_id,
          order_id: orderResponse.data.order_id,
          approval_url: orderResponse.data.payment_link,
          subscription_session_id: subscriptionSessionId,
          note: 'Use payment_session_id with Cashfree SDK for approval'
        };
      }
    } catch (orderError) {
      console.error('Error creating payment session for subscription:', orderError.response?.data || orderError.message);
      // Continue to fallback
    }

    // Fallback: Return subscription_session_id for URL construction
    if (subscriptionSessionId) {
      const mode = process.env.CASHFREE_MODE || 'sandbox';
      const approvalBaseUrl = mode === 'live' 
        ? 'https://www.cashfree.com/pg/subscription' 
        : 'https://sandbox.cashfree.com/pg/subscription';
      
      return {
        success: true,
        approval_url: `${approvalBaseUrl}/${subscriptionSessionId}`,
        subscription_session_id: subscriptionSessionId,
        note: 'This URL may require POST request or specific headers. Use Cashfree SDK if available.'
      };
    }

    throw new Error('No approval URL or subscription_session_id found in subscription details');
  } catch (error) {
    console.error('Cashfree get subscription approval URL error:', error.response?.data || error.message);
    throw error;
  }
}

/**
 * Cancel a subscription
 * @param {string} subscriptionId - Cashfree subscription ID
 * @param {string} cancelReason - Reason for cancellation
 * @returns {Promise<Object>} Cancellation result
 */
async function cancelSubscription(subscriptionId, cancelReason = 'User requested cancellation') {
  try {
    const baseUrl = getBaseUrl();
    const headers = getHeaders();

    const response = await axios.post(
      `${baseUrl}/subscriptions/${subscriptionId}/cancel`,
      {
        cancel_reason: cancelReason
      },
      { headers }
    );

    return {
      success: true,
      message: 'Subscription cancelled successfully',
      data: response.data
    };
  } catch (error) {
    console.error('Cashfree cancel subscription error:', error.response?.data || error.message);
    throw error;
  }
}

/**
 * Pause a subscription
 * @param {string} subscriptionId - Cashfree subscription ID
 * @param {string} pauseReason - Reason for pausing
 * @param {string} resumeDate - Date to resume (YYYY-MM-DD format)
 * @returns {Promise<Object>} Pause result
 */
async function pauseSubscription(subscriptionId, pauseReason = 'Temporary hold by user', resumeDate = null) {
  try {
    const baseUrl = getBaseUrl();
    const headers = getHeaders();

    const pauseData = {
      pause_reason: pauseReason
    };

    if (resumeDate) {
      pauseData.resume_date = resumeDate;
    }

    const response = await axios.post(
      `${baseUrl}/subscriptions/${subscriptionId}/pause`,
      pauseData,
      { headers }
    );

    return {
      success: true,
      message: 'Subscription paused successfully',
      data: response.data
    };
  } catch (error) {
    console.error('Cashfree pause subscription error:', error.response?.data || error.message);
    throw error;
  }
}

/**
 * Resume a subscription
 * @param {string} subscriptionId - Cashfree subscription ID
 * @param {string} resumeReason - Reason for resuming
 * @returns {Promise<Object>} Resume result
 */
async function resumeSubscription(subscriptionId, resumeReason = 'User resumed subscription') {
  try {
    const baseUrl = getBaseUrl();
    const headers = getHeaders();

    const response = await axios.post(
      `${baseUrl}/subscriptions/${subscriptionId}/resume`,
      {
        resume_reason: resumeReason
      },
      { headers }
    );

    return {
      success: true,
      message: 'Subscription resumed successfully',
      data: response.data
    };
  } catch (error) {
    console.error('Cashfree resume subscription error:', error.response?.data || error.message);
    throw error;
  }
}

/**
 * Charge subscription manually
 * @param {string} subscriptionId - Cashfree subscription ID
 * @param {number} chargeAmount - Amount to charge
 * @param {string} chargeNote - Note for the charge
 * @returns {Promise<Object>} Charge result
 */
async function chargeSubscription(subscriptionId, chargeAmount, chargeNote = 'Manual charge') {
  try {
    const baseUrl = getBaseUrl();
    const headers = getHeaders();

    const response = await axios.post(
      `${baseUrl}/subscriptions/${subscriptionId}/charge`,
      {
        charge_amount: parseFloat(chargeAmount),
        charge_note: chargeNote
      },
      { headers }
    );

    return {
      success: true,
      message: 'Subscription charged successfully',
      data: response.data
    };
  } catch (error) {
    console.error('Cashfree charge subscription error:', error.response?.data || error.message);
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
  // Cashfree webhook verification
  // Implement signature verification based on Cashfree documentation
  const signature = headers['x-webhook-signature'];
  const timestamp = headers['x-webhook-timestamp'];
  
  if (!signature || !timestamp) {
    return false;
  }

  // In production, implement proper signature verification
  // For now, return true if signature exists
  return true;
}

module.exports = {
  createSubscription,
  getSubscriptionDetails,
  getSubscriptionApprovalUrl,
  cancelSubscription,
  pauseSubscription,
  resumeSubscription,
  chargeSubscription,
  verifyWebhookSignature
};

