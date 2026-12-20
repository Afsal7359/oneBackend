/**
 * Storefront order endpoints.
 *
 *   POST /api/orders          place an order (prices computed on the server)
 *   GET  /api/orders/:id      view one order: its owner's session, or the
 *                             X-Order-Token returned when it was placed
 *   POST /api/orders/track    { order_id, email } -> shipment status only
 */
const express = require('express');
const router = express.Router();
const { Order } = require('../models');
const { optionalCustomer } = require('../middlewares/auth');
const { checkoutLimiter, publicWriteLimiter } = require('../middlewares/security');
const orderService = require('../services/orderService');
const { asyncHandler, str, email: cleanEmail } = require('../utils/validate');

router.post(
  '/',
  checkoutLimiter,
  optionalCustomer,
  asyncHandler(async (req, res) => {
    const result = await orderService.placeOrder(req.body || {}, req.customer || null);
    res.status(201).json({ success: true, ...result });
  })
);

router.post(
  '/track',
  publicWriteLimiter,
  asyncHandler(async (req, res) => {
    const id = str(req.body.order_id, 40).toUpperCase();
    const email = cleanEmail(req.body.email);
    const order = id && email ? await Order.findOne({ id, customer_email: email }).lean() : null;
    if (!order) {
      return res.status(404).json({ success: false, error: 'No order matches that order ID and email.' });
    }
    res.json({
      success: true,
      data: {
        id: order.id,
        order_status: order.order_status,
        payment_status: order.payment_status,
        payment_method: order.payment_method,
        tracking_number: order.tracking_number,
        courier: order.courier || order.shipping_method?.name || '',
        created_at: order.created_at,
        total: order.total,
        items: (order.items || []).map((i) => ({ name: i.name, size: i.size, quantity: i.quantity })),
      },
    });
  })
);

router.get(
  '/:id',
  optionalCustomer,
  asyncHandler(async (req, res) => {
    const id = str(req.params.id, 40);
    const order = await Order.findOne({ id }).lean();
    const allowed =
      order &&
      ((req.customer && req.customer.email === order.customer_email) ||
        (await orderService.hasOrderAccessToken(id, req.get('x-order-token'))));
    if (!allowed) return res.status(404).json({ success: false, error: 'Order not found.' });
    res.json({ success: true, data: orderService.publicOrder(order) });
  })
);

module.exports = router;
