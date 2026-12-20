/**
 * Razorpay payment confirmation.
 *
 *   POST /api/payment/verify   called by the checkout page after Razorpay's
 *                              handler fires. Needs a valid signature *and*
 *                              the razorpay_order_id stored on our order.
 *   POST /api/payment/webhook  Razorpay server-to-server events (backup path
 *                              for when the browser closes before /verify).
 */
const express = require('express');
const router = express.Router();
const env = require('../config/env');
const { Order } = require('../models');
const { paymentLimiter } = require('../middlewares/security');
const razorpay = require('../services/razorpayService');
const orderService = require('../services/orderService');
const { asyncHandler, str, HttpError } = require('../utils/validate');

router.post(
  '/verify',
  paymentLimiter,
  asyncHandler(async (req, res) => {
    const order_id = str(req.body.order_id, 40);
    const razorpay_order_id = str(req.body.razorpay_order_id, 80);
    const razorpay_payment_id = str(req.body.razorpay_payment_id, 80);
    const razorpay_signature = str(req.body.razorpay_signature, 200);
    const accessToken = str(req.body.access_token, 128);

    const order = await Order.findOne({ id: order_id }).lean();
    if (!order || !(await orderService.hasOrderAccessToken(order_id, accessToken))) {
      throw new HttpError(404, 'Order not found.');
    }
    if (!order.razorpay_order_id || order.razorpay_order_id !== razorpay_order_id) {
      throw new HttpError(400, 'Payment does not belong to this order.');
    }
    if (!razorpay.verifyPaymentSignature({ razorpay_order_id, razorpay_payment_id, razorpay_signature })) {
      console.warn(`[payment] Rejected forged/invalid signature for order ${order_id}`);
      throw new HttpError(400, 'Payment could not be verified. If money was deducted, contact us with your order ID.');
    }

    const confirmed = await orderService.confirmOrder(order_id, { razorpay_payment_id });
    const customer_token = await orderService.takePendingSession(order_id);
    res.json({ success: true, verified: true, order: orderService.publicOrder(confirmed), customer_token });
  })
);

router.post('/webhook', async (req, res) => {
  try {
    if (!env.RAZORPAY_WEBHOOK_SECRET) {
      console.error('[webhook] RAZORPAY_WEBHOOK_SECRET is not set; refusing unsigned webhook.');
      return res.status(503).json({ error: 'Webhook not configured.' });
    }
    const signature = req.get('x-razorpay-signature');
    if (!req.rawBody || !razorpay.verifyWebhookSignature(req.rawBody, signature)) {
      console.warn('[webhook] Invalid Razorpay signature rejected.');
      return res.status(400).json({ error: 'Invalid signature.' });
    }

    const { event, payload } = req.body || {};
    const payment = payload?.payment?.entity;
    const rzpOrderId = payload?.order?.entity?.id || payment?.order_id;
    if (!rzpOrderId) return res.json({ status: 'ignored' });

    const order = await Order.findOne({ razorpay_order_id: String(rzpOrderId) }).lean();
    if (!order) return res.json({ status: 'unknown_order' });

    if (event === 'payment.captured' || event === 'order.paid') {
      // Amount check: the captured amount must match what we charged.
      if (payment && Number(payment.amount) !== Math.round(Number(order.total) * 100)) {
        console.error(`[webhook] Amount mismatch on ${order.id}: got ${payment.amount}, expected ${order.total * 100}`);
        return res.json({ status: 'amount_mismatch' });
      }
      await orderService.confirmOrder(order.id, { razorpay_payment_id: payment?.id || order.razorpay_payment_id });
      console.log(`[webhook] ${event}: order ${order.id} confirmed`);
    } else if (event === 'payment.failed') {
      await orderService.markPaymentFailed(order.id, payment?.id);
    }
    return res.json({ status: 'ok' });
  } catch (err) {
    console.error('[webhook] processing error:', err);
    return res.status(500).json({ error: 'Webhook processing error' });
  }
});

module.exports = router;
