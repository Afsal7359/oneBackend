/**
 * Razorpay: order creation and signature checks.
 *
 * There is no "sandbox" path that accepts unsigned payments. With no key
 * secret configured, online payment is simply unavailable (COD still works).
 * Use Razorpay *test* keys for testing — they go through the same code.
 */
const Razorpay = require('razorpay');
const env = require('../config/env');
const { verifyHmacSha256 } = require('../middlewares/security');

const isRazorpayConfigured = Boolean(env.RAZORPAY_KEY_ID && env.RAZORPAY_KEY_SECRET);

const client = isRazorpayConfigured
  ? new Razorpay({ key_id: env.RAZORPAY_KEY_ID, key_secret: env.RAZORPAY_KEY_SECRET })
  : null;

/** amount in rupees; returns the Razorpay order entity */
async function createRazorpayOrder({ amount, receipt, notes = {} }) {
  if (!client) {
    const err = new Error('Online payment is not available right now. Please choose Cash on Delivery.');
    err.statusCode = 503;
    err.isOperational = true;
    throw err;
  }
  return client.orders.create({
    amount: Math.round(Number(amount) * 100),
    currency: 'INR',
    receipt: String(receipt).slice(0, 40),
    notes,
  });
}

/** Checkout handler signature: HMAC(order_id|payment_id, key_secret) */
function verifyPaymentSignature({ razorpay_order_id, razorpay_payment_id, razorpay_signature }) {
  if (!env.RAZORPAY_KEY_SECRET) return false;
  if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) return false;
  return verifyHmacSha256(`${razorpay_order_id}|${razorpay_payment_id}`, razorpay_signature, env.RAZORPAY_KEY_SECRET);
}

function verifyWebhookSignature(rawBody, signature) {
  return verifyHmacSha256(rawBody, signature, env.RAZORPAY_WEBHOOK_SECRET);
}

module.exports = {
  isRazorpayConfigured,
  keyId: env.RAZORPAY_KEY_ID,
  createRazorpayOrder,
  verifyPaymentSignature,
  verifyWebhookSignature,
};
