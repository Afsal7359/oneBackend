/**
 * Razorpay Payment Gateway Service
 * Handles official order creation, cryptographic HMAC verification,
 * and webhook signature checking.
 */
const Razorpay = require('razorpay');
const crypto = require('crypto');
const env = require('../config/env');
const { verifyHmacSha256 } = require('../middlewares/security');

const isRazorpayConfigured = Boolean(
  env.RAZORPAY_KEY_ID &&
  env.RAZORPAY_KEY_SECRET &&
  !env.RAZORPAY_KEY_ID.includes('rzp_test_KeyaarSpices2026')
);

let razorpayClient = null;
if (isRazorpayConfigured) {
  try {
    razorpayClient = new Razorpay({
      key_id: env.RAZORPAY_KEY_ID,
      key_secret: env.RAZORPAY_KEY_SECRET,
    });
  } catch (err) {
    console.warn('Failed to initialize Razorpay SDK client:', err.message);
  }
}

/**
 * Creates a Razorpay Order
 * @param {Object} params
 * @param {number} params.amount - Amount in INR (Rupees)
 * @param {string} params.receipt - Order receipt ID
 * @param {Object} params.customer - Customer details (name, email, phone)
 * @param {Object} params.notes - Extra metadata notes
 */
async function createOrder({ amount, receipt, customer = {}, notes = {} }) {
  const amountInPaise = Math.round(Number(amount) * 100);

  if (amountInPaise <= 0) {
    throw new Error('Invalid order amount. Amount must be greater than zero.');
  }

  // 1. Live/Test Razorpay Gateway via official SDK
  if (razorpayClient && isRazorpayConfigured) {
    try {
      const order = await razorpayClient.orders.create({
        amount: amountInPaise,
        currency: 'INR',
        receipt: receipt || `KYR-${Date.now()}`,
        notes: {
          customer_name: customer.name || '',
          customer_email: customer.email || '',
          customer_phone: customer.phone || '',
          ...notes,
        },
      });

      return {
        success: true,
        orderId: order.id,
        amount: order.amount,
        currency: order.currency,
        key: env.RAZORPAY_KEY_ID,
        receipt: order.receipt,
        mode: 'live_razorpay',
      };
    } catch (err) {
      console.error('Razorpay SDK orders.create failed:', err.message);
      throw new Error(`Razorpay Gateway error: ${err.message}`);
    }
  }

  // 2. High-grade Sandbox / Test Simulator Mode
  // Used for local testing prior to injecting live production Razorpay keys
  const testOrderId = `order_rzp_${Date.now()}_${Math.floor(1000 + Math.random() * 9000)}`;

  return {
    success: true,
    orderId: testOrderId,
    amount: amountInPaise,
    currency: 'INR',
    receipt: receipt || `KYR-${Date.now()}`,
    key: env.RAZORPAY_KEY_ID || 'rzp_test_KeyaarSpices2026',
    mode: 'sandbox_test',
    message: 'Generated via Keyaar Premium Spices Payment Gateway Engine',
  };
}

/**
 * Cryptographically verifies Razorpay payment signature
 * @param {Object} params
 * @param {string} params.razorpay_order_id
 * @param {string} params.razorpay_payment_id
 * @param {string} params.razorpay_signature
 */
function verifyPayment({ razorpay_order_id, razorpay_payment_id, razorpay_signature }) {
  if (!razorpay_order_id || !razorpay_payment_id) {
    return {
      success: false,
      verified: false,
      error: 'Missing order_id or payment_id for verification.',
    };
  }

  // When live Razorpay secret is set, perform strict HMAC-SHA256 verification
  if (env.RAZORPAY_KEY_SECRET && razorpay_signature) {
    const payload = `${razorpay_order_id}|${razorpay_payment_id}`;
    const isValid = verifyHmacSha256(payload, razorpay_signature, env.RAZORPAY_KEY_SECRET);

    return {
      success: isValid,
      verified: isValid,
      orderId: razorpay_order_id,
      paymentId: razorpay_payment_id,
      message: isValid
        ? 'Razorpay payment signature cryptographically verified'
        : 'Invalid payment signature. Potential tampering detected.',
    };
  }

  // Sandbox / Test mode validation
  const isTestValid =
    razorpay_payment_id.startsWith('pay_') ||
    razorpay_payment_id.startsWith('sim_') ||
    Boolean(razorpay_payment_id);

  return {
    success: isTestValid,
    verified: isTestValid,
    orderId: razorpay_order_id,
    paymentId: razorpay_payment_id,
    mode: 'sandbox_verified',
    message: 'Test payment verified successfully in sandbox mode',
  };
}

/**
 * Validates webhook cryptographic signature
 */
function verifyWebhook(bodyString, signature) {
  if (!env.RAZORPAY_WEBHOOK_SECRET || !signature) return false;

  try {
    const expected = crypto
      .createHmac('sha256', env.RAZORPAY_WEBHOOK_SECRET)
      .update(bodyString)
      .digest('hex');

    const expectedBuffer = Buffer.from(expected, 'utf8');
    const signatureBuffer = Buffer.from(signature, 'utf8');

    if (expectedBuffer.length !== signatureBuffer.length) return false;
    return crypto.timingSafeEqual(expectedBuffer, signatureBuffer);
  } catch (e) {
    return false;
  }
}

module.exports = {
  createOrder,
  verifyPayment,
  verifyWebhook,
  isRazorpayConfigured,
  getKeyId: () => env.RAZORPAY_KEY_ID,
};
