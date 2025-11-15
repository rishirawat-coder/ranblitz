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
    'x-api-version': '2025-01-01',
    'Content-Type': 'application/json'
  };
};

async function createOrder(amount, currency, description, customerDetails, authorizeOnly = false) {
  try {
    const baseUrl = getBaseUrl();
    const headers = getHeaders();

    const orderData = {
      order_amount: parseFloat(amount).toFixed(2),
      order_currency: currency,
      order_note: authorizeOnly
        ? `${description} - Trial Period (Card will be charged after trial)`
        : description || 'Subscription Payment',
      customer_details: {
        customer_id: customerDetails.customer_id || `tenant_${customerDetails.tenant_id}`,
        customer_email: customerDetails.customer_email,
        customer_phone: customerDetails.customer_phone || '9999999999'
      },
      // ✅ payment_capture now inside order_meta
      order_meta: {
        payment_capture: authorizeOnly ? 0 : 1
      },
      // ✅ Optionally restrict payment methods for trial (card-only)
      order_tags: authorizeOnly
        ? { payment_methods: 'card' }
        : { payment_methods: 'card,upi,netbanking,wallet,paylater' }
    };

    // ✅ Add notify_url if configured
    if (process.env.CASHFREE_WEBHOOK_URL) {
      orderData.order_meta.notify_url = process.env.CASHFREE_WEBHOOK_URL;
    }

    const response = await axios.post(`${baseUrl}/orders`, orderData, { headers });

    if (response.data && response.data.order_id) {
      return {
        success: true,
        order_id: response.data.order_id,
        payment_session_id: response.data.payment_session_id,
        order_status: response.data.order_status,
        payment_link: response.data.payment_link,
        authorize_only: authorizeOnly,
        payment_capture: authorizeOnly ? 0 : 1,
        allowed_payment_methods: authorizeOnly
          ? ['card']
          : ['card', 'upi', 'netbanking', 'wallet', 'paylater'],
        payment_method_restriction: authorizeOnly ? 'card_only' : 'all_methods'
      };
    }

    throw new Error('Failed to create Cashfree order');
  } catch (error) {
    console.error('Cashfree create order error:', error.response?.data || error.message);
    throw error;
  }
}


async function captureAuthorizedPayment(orderId, amount) {
  try {
    const baseUrl = getBaseUrl();
    const headers = getHeaders();

    // Cashfree Capture API: POST /pg/orders/{order_id}/capture
    // This captures an authorized payment (payment_capture: 0 → 1)
    const captureData = {
      order_amount: parseFloat(amount).toFixed(2)
    };

    const response = await axios.post(
      `${baseUrl}/orders/${orderId}/capture`,
      captureData,
      { headers }
    );

    if (response.data) {
      return {
        success: true,
        cf_payment_id: response.data.cf_payment_id,
        order_id: orderId,
        order_status: response.data.order_status || 'PAID',
        payment_status: 'SUCCESS',
        payment_amount: response.data.order_amount || amount,
        transaction_id: response.data.cf_payment_id,
        capture_status: 'COMPLETED'
      };
    }

    throw new Error('Failed to capture Cashfree authorized payment');
  } catch (error) {
    console.error('Cashfree capture authorization error:', error.response?.data || error.message);
    
    if (error.response?.status === 422 || error.response?.status === 400) {
      return {
        success: false,
        error: 'AUTHORIZATION_ALREADY_CAPTURED',
        message: error.response?.data?.message || 'Authorization has already been captured or is invalid'
      };
    }
    
    throw error;
  }
}

async function voidAuthorization(orderId) {
  try {
    const baseUrl = getBaseUrl();
    const headers = getHeaders();

    const response = await axios.post(
      `${baseUrl}/orders/${orderId}/void`,
      {},
      { headers }
    );

    if (response.data) {
      return {
        success: true,
        order_id: orderId,
        order_status: response.data.order_status,
        message: 'Authorization voided successfully'
      };
    }

    throw new Error('Failed to void Cashfree authorization');
  } catch (error) {
    console.error('Cashfree void authorization error:', error.response?.data || error.message);
    return {
      success: false,
      error: error.response?.data?.type || 'VOID_FAILED',
      message: error.response?.data?.message || error.message
    };
  }
}

async function getOrderDetails(orderId) {
  try {
    const baseUrl = getBaseUrl();
    const headers = getHeaders();

    const response = await axios.get(`${baseUrl}/orders/${orderId}`, { headers });

    if (response.data) {
      return {
        success: true,
        order_id: response.data.order_id,
        order_status: response.data.order_status,
        order_amount: response.data.order_amount,
        order_currency: response.data.order_currency,
        payment_session_id: response.data.payment_session_id,
        payment_capture: response.data.payment_capture, // 0 = authorize, 1 = capture
        authorize_only: response.data.payment_capture === 0
      };
    }

    throw new Error('Failed to get Cashfree order details');
  } catch (error) {
    console.error('Cashfree get order details error:', error.response?.data || error.message);
    throw error;
  }
}

async function getPaymentDetails(orderId) {
  try {
    const baseUrl = getBaseUrl();
    const headers = getHeaders();

    const response = await axios.get(`${baseUrl}/orders/${orderId}/payments`, { headers });

    if (response.data && response.data.length > 0) {
      const payment = response.data[0];
      return {
        success: true,
        cf_payment_id: payment.cf_payment_id,
        payment_status: payment.payment_status,
        payment_amount: payment.payment_amount,
        payment_currency: payment.payment_currency,
        payment_method: payment.payment_method,
        transaction_id: payment.cf_payment_id
      };
    }

    throw new Error('No payment details found for order');
  } catch (error) {
    console.error('Cashfree get payment details error:', error.response?.data || error.message);
    throw error;
  }
}

module.exports = {
  createOrder,
  captureAuthorizedPayment,
  voidAuthorization,
  getOrderDetails,
  getPaymentDetails
};

