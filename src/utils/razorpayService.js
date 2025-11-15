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

  // Basic Auth: base64(key_id:key_secret)
  const credentials = Buffer.from(`${keyId}:${keySecret}`).toString('base64');

  return {
    'Authorization': `Basic ${credentials}`,
    'Content-Type': 'application/json'
  };
};

async function createOrder(amount, currency, description, customerDetails, authorizeOnly = false) {
  try {
    const baseUrl = getBaseUrl();
    const headers = getAuthHeaders();

    // Razorpay amounts are in paise (smallest currency unit)
    // 1 INR = 100 paise
    const amountInPaise = Math.round(parseFloat(amount) * 100);

    const orderData = {
      amount: amountInPaise,
      currency: currency || 'INR',
      receipt: `order_rcpt_${Date.now()}_${customerDetails.tenant_id}`,
      notes: {
        description: description || 'Subscription Payment',
        tenant_id: customerDetails.tenant_id.toString(),
        customer_email: customerDetails.customer_email,
        customer_phone: customerDetails.customer_phone
      },
      payment_capture: authorizeOnly ? 0 : 1 // 0 = authorize, 1 = capture immediately
    };

    const response = await axios.post(`${baseUrl}/orders`, orderData, { headers });

    if (response.data && response.data.id) {
      return {
        success: true,
        order_id: response.data.id,
        amount: response.data.amount,
        amount_display: (response.data.amount / 100).toFixed(2),
        currency: response.data.currency,
        status: response.data.status,
        payment_capture: authorizeOnly ? 0 : 1,
        authorize_only: authorizeOnly
      };
    }

    throw new Error('Failed to create Razorpay order');
  } catch (error) {
    console.error('Razorpay create order error:', error.response?.data || error.message);
    throw error;
  }
}

async function capturePayment(paymentId, amount) {
  try {
    const baseUrl = getBaseUrl();
    const headers = getAuthHeaders();

    // Razorpay amounts are in paise
    const amountInPaise = Math.round(parseFloat(amount) * 100);

    const captureData = {
      amount: amountInPaise,
      currency: 'INR'
    };

    const response = await axios.post(
      `${baseUrl}/payments/${paymentId}/capture`,
      captureData,
      { headers }
    );

    if (response.data) {
      return {
        success: true,
        payment_id: response.data.id,
        order_id: response.data.order_id,
        status: response.data.status,
        amount: response.data.amount,
        amount_display: (response.data.amount / 100).toFixed(2),
        currency: response.data.currency,
        transaction_id: response.data.id,
        captured_at: response.data.captured_at
      };
    }

    throw new Error('Failed to capture Razorpay payment');
  } catch (error) {
    console.error('Razorpay capture payment error:', error.response?.data || error.message);
    
    if (error.response?.status === 400 || error.response?.status === 422) {
      return {
        success: false,
        error: 'PAYMENT_ALREADY_CAPTURED',
        message: error.response?.data?.error?.description || 'Payment has already been captured or is invalid'
      };
    }
    
    throw error;
  }
}

async function getPaymentDetails(paymentId) {
  try {
    const baseUrl = getBaseUrl();
    const headers = getAuthHeaders();

    const response = await axios.get(`${baseUrl}/payments/${paymentId}`, { headers });

    if (response.data) {
      return {
        success: true,
        payment_id: response.data.id,
        order_id: response.data.order_id,
        status: response.data.status,
        amount: response.data.amount,
        amount_display: (response.data.amount / 100).toFixed(2),
        currency: response.data.currency,
        method: response.data.method,
        captured: response.data.captured,
        authorization_id: response.data.id,
        created_at: response.data.created_at
      };
    }

    throw new Error('Failed to get Razorpay payment details');
  } catch (error) {
    console.error('Razorpay get payment details error:', error.response?.data || error.message);
    throw error;
  }
}

async function getOrderDetails(orderId) {
  try {
    const baseUrl = getBaseUrl();
    const headers = getAuthHeaders();

    const response = await axios.get(`${baseUrl}/orders/${orderId}`, { headers });

    if (response.data) {
      return {
        success: true,
        order_id: response.data.id,
        amount: response.data.amount,
        amount_display: (response.data.amount / 100).toFixed(2),
        currency: response.data.currency,
        status: response.data.status,
        payment_capture: response.data.payment_capture, // 0 = authorize, 1 = capture
        authorize_only: response.data.payment_capture === 0,
        created_at: response.data.created_at
      };
    }

    throw new Error('Failed to get Razorpay order details');
  } catch (error) {
    console.error('Razorpay get order details error:', error.response?.data || error.message);
    throw error;
  }
}

module.exports = {
  createOrder,
  capturePayment,
  getPaymentDetails,
  getOrderDetails
};

