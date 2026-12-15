const { Order, Product } = require('../models');
const { isDbConnected } = require('../config/db');

const memoryOrders = new Map();

async function createOrder(orderData) {
  const id = orderData.id || `ORD-${Date.now()}-${Math.floor(1000 + Math.random() * 9000)}`;
  const payload = { ...orderData, id };

  if (isDbConnected()) {
    const doc = await Order.findOneAndUpdate(
      { id },
      { $set: payload },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    ).lean();
    return doc;
  }

  memoryOrders.set(id, { ...payload, created_at: new Date().toISOString() });
  return memoryOrders.get(id);
}

async function getOrder(id) {
  if (isDbConnected()) {
    return await Order.findOne({ $or: [{ id }, { razorpay_order_id: id }] }).lean();
  }
  return memoryOrders.get(id) || null;
}

async function updateOrderPayment(orderId, paymentId, status = 'paid', razorpayOrderId = null) {
  const updates = {
    payment_status: status,
    razorpay_payment_id: paymentId,
    ...(razorpayOrderId ? { razorpay_order_id: razorpayOrderId } : {}),
    ...(status === 'paid' ? { order_status: 'Processing' } : {}),
  };

  if (isDbConnected()) {
    return await Order.findOneAndUpdate(
      { $or: [{ id: orderId }, { razorpay_order_id: orderId }] },
      { $set: updates },
      { new: true }
    ).lean();
  }

  const existing = memoryOrders.get(orderId);
  if (existing) {
    const updated = { ...existing, ...updates };
    memoryOrders.set(orderId, updated);
    return updated;
  }
  return null;
}

async function verifyCartPrices(items, clientSubtotal) {
  if (!Array.isArray(items) || items.length === 0) {
    return { valid: true };
  }
  if (isDbConnected()) {
    const slugsOrIds = items.map((i) => i.productId || i.id || i.slug).filter(Boolean);
    const dbProducts = await Product.find({
      $or: [{ id: { $in: slugsOrIds } }, { slug: { $in: slugsOrIds } }],
    }).lean();

    if (dbProducts.length > 0) {
      let computed = 0;
      for (const item of items) {
        const prod = dbProducts.find(
          (p) => p.id === item.productId || p.id === item.id || p.slug === item.slug
        );
        if (!prod) continue;
        const sizeOpt = (prod.sizes_prices || []).find((s) => s.size === item.size);
        const unitPrice = sizeOpt ? Number(sizeOpt.price) : Number(item.price || 0);
        computed += unitPrice * Number(item.quantity || 1);
      }
      if (computed > 0 && Math.abs(computed - Number(clientSubtotal)) > 2) {
        return {
          valid: false,
          reason: `Expected subtotal ${computed}, got ${clientSubtotal}`,
        };
      }
    }
  }
  return { valid: true };
}

module.exports = {
  createOrder,
  getOrder,
  updateOrderPayment,
  verifyCartPrices,
};
