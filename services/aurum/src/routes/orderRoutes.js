/**
 * Order API Routes
 * Order creation, confirmation email triggers, and status lookups
 */
const express = require('express');
const router = express.Router();
const orderService = require('../services/orderService');
const emailService = require('../services/emailService');
const { paymentLimiter } = require('../middlewares/security');

/**
 * POST /api/orders/create
 * Creates and persists order into Supabase, and triggers confirmation emails
 */
router.post('/create', paymentLimiter, async (req, res, next) => {
  try {
    const orderData = req.body;

    if (!orderData || !orderData.items || orderData.items.length === 0) {
      return res.status(400).json({ success: false, error: 'Order must contain items.' });
    }

    // Verify prices before saving
    if (orderData.subtotal) {
      const priceValidation = orderService.verifyCartPrices(orderData.items, orderData.subtotal);
      if (!priceValidation.valid) {
        return res.status(400).json({
          success: false,
          error: `Price validation error: ${priceValidation.reason}`,
        });
      }
    }

    // Persist into Supabase database
    const created = await orderService.createOrder(orderData);

    // If order is Cash On Delivery or already Paid, send confirmation emails
    if (created.payment_method === 'cod' || created.payment_status === 'paid') {
      emailService.sendOrderEmails(created).catch((e) => {
        console.warn('Email dispatch warning:', e.message);
      });
    }

    return res.status(201).json({
      success: true,
      order: created,
      message: 'Order created and persisted successfully.',
    });
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/orders/send-confirmation
 * Explicit trigger for sending order confirmation emails
 */
router.post('/send-confirmation', async (req, res, next) => {
  try {
    const { orderId, order } = req.body;

    let targetOrder = order;
    if (!targetOrder && orderId) {
      targetOrder = await orderService.getOrder(orderId);
    }

    if (!targetOrder) {
      return res.status(404).json({ success: false, error: 'Order not found.' });
    }

    const emailResults = await emailService.sendOrderEmails(targetOrder);

    return res.json({
      success: true,
      message: 'Confirmation emails processed.',
      results: emailResults,
    });
  } catch (err) {
    next(err);
  }
});

/**
 * GET /api/orders/:id
 * Fetches order details by Order ID
 */
router.get('/:id', async (req, res, next) => {
  try {
    const order = await orderService.getOrder(req.params.id);
    if (!order) {
      return res.status(404).json({ success: false, error: 'Order not found.' });
    }
    return res.json({ success: true, order });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
