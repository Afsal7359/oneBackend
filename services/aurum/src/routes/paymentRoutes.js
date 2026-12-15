/**
 * Payment API Routes
 * Razorpay order creation, HMAC signature verification, and webhooks
 */
const express = require('express');
const router = express.Router();
const razorpayService = require('../services/razorpayService');
const orderService = require('../services/orderService');
const emailService = require('../services/emailService');
const { paymentLimiter } = require('../middlewares/security');

/**
 * POST /api/payment/create-order
 * Generates official or sandbox Razorpay order with server-side pricing validation
 */
router.post('/create-order', paymentLimiter, async (req, res, next) => {
  try {
    const { amount, receipt, customer, items, subtotal } = req.body;

    if (!amount || Number(amount) <= 0) {
      return res.status(400).json({ success: false, error: 'Positive order amount is required.' });
    }

    // Server-side price tampering check
    if (items && Array.isArray(items) && items.length > 0 && subtotal) {
      const priceCheck = orderService.verifyCartPrices(items, subtotal);
      if (!priceCheck.valid) {
        console.warn(`[Security Alert] Price tampering detected: ${priceCheck.reason}`);
        return res.status(400).json({
          success: false,
          error: 'Security price validation failed. Cart totals do not match catalog.',
        });
      }
    }

    const orderResponse = await razorpayService.createOrder({
      amount: Number(amount),
      receipt: receipt || `KYR-${Date.now()}`,
      customer: customer || {},
    });

    return res.status(200).json(orderResponse);
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/payment/verify
 * Cryptographically verifies payment signature & persists paid status & sends emails
 */
router.post('/verify', paymentLimiter, async (req, res, next) => {
  try {
    const {
      razorpay_order_id,
      razorpay_payment_id,
      razorpay_signature,
      order_id,
      order_data,
    } = req.body;

    const verification = razorpayService.verifyPayment({
      razorpay_order_id,
      razorpay_payment_id,
      razorpay_signature,
    });

    if (!verification.verified) {
      return res.status(400).json({
        success: false,
        verified: false,
        error: 'Invalid or forged payment signature. Payment rejected.',
      });
    }

    const activeOrderId = order_id || order_data?.id;

    // 1. Update existing or create new order in DB
    let targetOrder = null;
    if (activeOrderId) {
      const existing = await orderService.getOrder(activeOrderId);
      if (existing) {
        targetOrder = await orderService.updateOrderPayment(
          activeOrderId,
          razorpay_payment_id,
          'paid',
          razorpay_order_id
        );
      } else if (order_data) {
        targetOrder = await orderService.createOrder({
          ...order_data,
          id: activeOrderId,
          payment_status: 'paid',
          razorpay_order_id,
          razorpay_payment_id,
          order_status: 'Processing',
        });
      }
    } else if (order_data) {
      targetOrder = await orderService.createOrder({
        ...order_data,
        payment_status: 'paid',
        razorpay_order_id,
        razorpay_payment_id,
        order_status: 'Processing',
      });
    }

    // Merge any additional fields from order_data
    if (order_data) {
      targetOrder = { ...order_data, ...(targetOrder || {}) };
    }

    // 2. Dispatch automated customer & admin confirmation emails
    if (targetOrder) {
      emailService.sendOrderEmails(targetOrder).catch((err) => {
        console.warn('[Email Warning] Background email error:', err.message);
      });
    }

    return res.status(200).json({
      success: true,
      verified: true,
      orderId: activeOrderId,
      paymentId: razorpay_payment_id,
      message: 'Payment verified and order confirmed successfully.',
    });
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/payment/webhook
 * Listens for Razorpay asynchronous payment events
 */
router.post('/webhook', async (req, res) => {
  try {
    const signature = req.headers['x-razorpay-signature'];
    const rawBody = req.rawBody || JSON.stringify(req.body);

    if (process.env.RAZORPAY_WEBHOOK_SECRET) {
      if (!signature) {
        console.warn('[Razorpay Webhook] Missing x-razorpay-signature header');
        return res.status(400).json({ error: 'Missing x-razorpay-signature header.' });
      }
      const isValid = razorpayService.verifyWebhook(rawBody, signature);
      if (!isValid) {
        console.warn('[Razorpay Webhook] Invalid cryptographic signature rejected.');
        return res.status(400).json({ error: 'Invalid webhook signature.' });
      }
    }

    const event = req.body.event;
    const payload = req.body.payload;

    console.log(`[Razorpay Webhook Event] ${event} received at ${new Date().toISOString()}`);

    if (event === 'payment.captured' || event === 'order.paid') {
      const paymentEntity = payload.payment?.entity;
      const orderEntity = payload.order?.entity;
      const rzpOrderId = orderEntity?.id || paymentEntity?.order_id;
      const receipt = orderEntity?.receipt || paymentEntity?.notes?.receipt;
      const paymentId = paymentEntity?.id;

      const targetLookup = receipt || rzpOrderId;
      if (targetLookup) {
        const updatedOrder = await orderService.updateOrderPayment(
          targetLookup,
          paymentId,
          'paid',
          rzpOrderId
        );

        if (updatedOrder) {
          console.log(`[Razorpay Webhook] Order ${updatedOrder.id} successfully marked as PAID`);
          emailService.sendOrderEmails(updatedOrder).catch((err) => {
            console.warn('[Email Warning] Webhook background email error:', err.message);
          });
        }
      }
    } else if (event === 'payment.failed') {
      const paymentEntity = payload.payment?.entity;
      const rzpOrderId = paymentEntity?.order_id;
      const receipt = paymentEntity?.notes?.receipt;
      const paymentId = paymentEntity?.id;

      if (receipt || rzpOrderId) {
        await orderService.updateOrderPayment(receipt || rzpOrderId, paymentId, 'failed', rzpOrderId);
        console.log(`[Razorpay Webhook] Order ${receipt || rzpOrderId} marked as PAYMENT FAILED`);
      }
    }

    return res.status(200).json({ status: 'ok', event, received: true });
  } catch (err) {
    console.error('Webhook processing error:', err);
    return res.status(500).json({ error: 'Webhook processing error', details: err.message });
  }
});

module.exports = router;
