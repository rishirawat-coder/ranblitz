const paypal = require('@paypal/checkout-server-sdk');

/**
 * Setup PayPal SDK environment
 */
function environment() {
  const clientId = process.env.PAYPAL_CLIENT_ID;
  const clientSecret = process.env.PAYPAL_CLIENT_SECRET;
  const mode = process.env.PAYPAL_MODE || 'sandbox'; // 'sandbox' or 'live'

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
 * Create a PayPal order
 * @param {number} amount - Order amount
 * @param {string} currency - Currency code (e.g., 'USD', 'EUR')
 * @param {string} description - Order description
 * @param {string} returnUrl - Return URL after payment
 * @param {string} cancelUrl - Cancel URL if user cancels
 * @param {string} intent - Payment intent: 'CAPTURE' (immediate) or 'AUTHORIZE' (Pay Later)
 * @returns {Promise<Object>} PayPal order object with order_id
 */
async function createOrder(amount, currency, description, returnUrl, cancelUrl, intent = 'CAPTURE') {
  try {
    const paypalClient = client();
    const request = new paypal.orders.OrdersCreateRequest();
    request.prefer('return=representation');
    request.requestBody({
      intent: intent, // 'CAPTURE' or 'AUTHORIZE'
      purchase_units: [{
        amount: {
          currency_code: currency,
          value: amount.toFixed(2)
        },
        description: description || 'Subscription payment'
      }],
      application_context: {
        brand_name: process.env.APP_NAME || 'Ranblitz',
        landing_page: 'BILLING',
        user_action: intent === 'AUTHORIZE' ? 'CONTINUE' : 'PAY_NOW',
        return_url: returnUrl,
        cancel_url: cancelUrl
      }
    });

    const order = await paypalClient.execute(request);
    
    if (order.statusCode === 201) {
      return {
        success: true,
        order_id: order.result.id,
        status: order.result.status,
        intent: order.result.intent,
        links: order.result.links
      };
    }

    throw new Error('Failed to create PayPal order');
  } catch (error) {
    console.error('PayPal create order error:', error);
    throw error;
  }
}

/**
 * Capture a PayPal order payment
 * @param {string} orderId - PayPal order ID
 * @returns {Promise<Object>} Capture result with status and transaction details
 */
async function captureOrder(orderId) {
  try {
    const paypalClient = client();
    const request = new paypal.orders.OrdersCaptureRequest(orderId);
    request.requestBody({});

    const capture = await paypalClient.execute(request);
    
    if (capture.statusCode === 201) {
      const order = capture.result;
      const purchaseUnit = order.purchase_units[0];
      const captureData = purchaseUnit.payments.captures[0];
      
      return {
        success: true,
        status: order.status,
        order_id: order.id,
        transaction_id: captureData.id,
        amount: captureData.amount.value,
        currency: captureData.amount.currency_code,
        payer_email: order.payer?.email_address,
        payer_name: order.payer?.name?.given_name + ' ' + order.payer?.name?.surname,
        capture_status: captureData.status,
        capture_details: captureData
      };
    }

    throw new Error('Failed to capture PayPal order');
  } catch (error) {
    console.error('PayPal capture order error:', error);
    
    // Handle PayPal API errors
    if (error.statusCode === 422) {
      // Order already captured or invalid
      return {
        success: false,
        error: 'ORDER_ALREADY_CAPTURED',
        message: error.message || 'Order has already been captured or is invalid'
      };
    }
    
    throw error;
  }
}

/**
 * Authorize a PayPal order (for Pay Later flow)
 * @param {string} orderId - PayPal order ID
 * @returns {Promise<Object>} Authorization result with authorization_id
 */
async function authorizeOrder(orderId) {
  try {
    const paypalClient = client();
    const request = new paypal.orders.OrdersAuthorizeRequest(orderId);
    request.requestBody({});

    const authorization = await paypalClient.execute(request);
    
    if (authorization.statusCode === 201) {
      const order = authorization.result;
      const purchaseUnit = order.purchase_units[0];
      const authorizationData = purchaseUnit.payments.authorizations[0];
      
      return {
        success: true,
        status: order.status,
        order_id: order.id,
        authorization_id: authorizationData.id,
        amount: authorizationData.amount.value,
        currency: authorizationData.amount.currency_code,
        payer_email: order.payer?.email_address,
        payer_name: order.payer?.name?.given_name + ' ' + order.payer?.name?.surname,
        authorization_status: authorizationData.status,
        authorization_details: authorizationData
      };
    }

    throw new Error('Failed to authorize PayPal order');
  } catch (error) {
    console.error('PayPal authorize order error:', error);
    
    // Handle PayPal API errors
    if (error.statusCode === 422) {
      return {
        success: false,
        error: 'ORDER_ALREADY_AUTHORIZED',
        message: error.message || 'Order has already been authorized or is invalid'
      };
    }
    
    throw error;
  }
}

/**
 * Capture an authorized PayPal payment
 * @param {string} authorizationId - PayPal authorization ID
 * @returns {Promise<Object>} Capture result with transaction details
 */
async function captureAuthorization(authorizationId) {
  try {
    const paypalClient = client();
    const request = new paypal.payments.AuthorizationsCaptureRequest(authorizationId);
    request.requestBody({});

    const capture = await paypalClient.execute(request);
    
    if (capture.statusCode === 201) {
      const captureData = capture.result;
      
      // Log response structure for debugging
      console.log('PayPal capture authorization response structure:', JSON.stringify(captureData, null, 2));
      
      // Handle different response structures
      // PayPal capture response structure: captureData.amount.value and captureData.amount.currency_code
      const amount = captureData.amount?.value || null;
      const currency = captureData.amount?.currency_code || null;
      
      if (!captureData.id) {
        throw new Error('Invalid capture response: missing transaction ID');
      }
      
      return {
        success: true,
        authorization_id: authorizationId,
        transaction_id: captureData.id,
        status: captureData.status,
        amount: amount,
        currency: currency,
        capture_status: captureData.status,
        capture_details: captureData
      };
    }

    throw new Error('Failed to capture PayPal authorization');
  } catch (error) {
    console.error('PayPal capture authorization error:', error);
    
    // Handle PayPal API errors
    if (error.statusCode === 422) {
      return {
        success: false,
        error: 'AUTHORIZATION_ALREADY_CAPTURED',
        message: error.message || 'Authorization has already been captured or is invalid'
      };
    }
    
    throw error;
  }
}

/**
 * Get order details from PayPal
 * @param {string} orderId - PayPal order ID
 * @returns {Promise<Object>} Order details
 */
async function getOrderDetails(orderId) {
  try {
    const paypalClient = client();
    const request = new paypal.orders.OrdersGetRequest(orderId);
    const order = await paypalClient.execute(request);
    
    if (order.statusCode === 200) {
      return {
        success: true,
        order_id: order.result.id,
        status: order.result.status,
        intent: order.result.intent,
        purchase_units: order.result.purchase_units
      };
    }

    throw new Error('Failed to get PayPal order details');
  } catch (error) {
    console.error('PayPal get order details error:', error);
    throw error;
  }
}

module.exports = {
  createOrder,
  captureOrder,
  authorizeOrder,
  captureAuthorization,
  getOrderDetails
};
