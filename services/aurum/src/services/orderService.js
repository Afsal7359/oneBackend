/**
 * Order Service
 * Manages order creation, retrieval, and status updates with Supabase,
 * including server-side cart pricing verification to prevent tampering.
 */
const { supabase, isConfigured } = require('../config/supabase');

// Official catalog prices for server-side tampering verification
const CATALOG_PRICES = {
  'prod-cardamom-01': { '50g': 320, '100g': 590, '250g': 1390, '500g': 2650, '1kg': 5100 },
  'prod-pepper-02': { '50g': 180, '100g': 320, '250g': 750, '500g': 1420, '1kg': 2700 },
  'prod-clove-03': { '50g': 240, '100g': 440, '250g': 1050, '500g': 1980, '1kg': 3800 },
  'prod-mace-04': { '50g': 380, '100g': 690, '250g': 1650, '500g': 3150, '1kg': 6100 },
};

// In-memory fallback for development resilience
const memoryOrders = new Map();

/**
 * Validates cart prices against the official catalog
 */
function verifyCartPrices(items, claimedSubtotal) {
  if (!Array.isArray(items) || items.length === 0) {
    return { valid: false, calculatedSubtotal: 0, reason: 'Cart contains no items.' };
  }

  let calculatedSubtotal = 0;

  for (const item of items) {
    const qty = Math.max(1, parseInt(item.quantity, 10) || 1);
    const catalogItem = CATALOG_PRICES[item.productId];

    let verifiedUnitPrice = 0;
    if (catalogItem && catalogItem[item.size]) {
      verifiedUnitPrice = catalogItem[item.size];
    } else {
      verifiedUnitPrice = Math.max(0, Number(item.price) || 0);
    }

    calculatedSubtotal += verifiedUnitPrice * qty;
  }

  const diff = Math.abs(calculatedSubtotal - Number(claimedSubtotal));
  if (diff > 2) {
    return {
      valid: false,
      calculatedSubtotal,
      reason: `Price mismatch: claimed ₹${claimedSubtotal}, verified ₹${calculatedSubtotal}`,
    };
  }

  return { valid: true, calculatedSubtotal };
}

/**
 * Automatically creates customer profile in Supabase if not existing
 */
async function ensureCustomerExists({ email, name, phone, shipping_address }) {
  if (!email || !isConfigured || !supabase) return null;
  const cleanEmail = email.toLowerCase().trim();
  try {
    const { data: existing } = await supabase
      .from('customers')
      .select('*')
      .ilike('email', cleanEmail)
      .maybeSingle();

    if (!existing) {
      const customerRecord = {
        id: `cust_${Date.now()}_${Math.floor(1000 + Math.random() * 9000)}`,
        name: name || 'Valued Patron',
        email: cleanEmail,
        phone: phone || '',
        shipping_address: shipping_address || null,
        created_at: new Date().toISOString(),
      };
      const { data: created, error } = await supabase.from('customers').insert([customerRecord]).select().single();
      if (!error && created) {
        console.log(`[Customer Service] Created new customer account for ${cleanEmail}`);
        return created;
      }
    }
    return existing;
  } catch (err) {
    console.warn('Supabase ensureCustomerExists warning:', err.message);
    return null;
  }
}

/**
 * Persists a new order into Supabase
 */
async function createOrder(orderData) {
  const newOrder = {
    id: orderData.id || `KYR-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`,
    user_id: orderData.user_id || null,
    customer_name: orderData.customer_name || 'Valued Customer',
    customer_email: orderData.customer_email || '',
    customer_phone: orderData.customer_phone || '',
    shipping_address: orderData.shipping_address || {},
    items: orderData.items || [],
    subtotal: Number(orderData.subtotal) || 0,
    discount: Number(orderData.discount) || 0,
    coupon_code: orderData.coupon_code || '',
    shipping_fee: Number(orderData.shipping_fee) || 0,
    tax: Number(orderData.tax) || 0,
    total: Number(orderData.total) || 0,
    payment_method: orderData.payment_method || 'razorpay',
    payment_status: orderData.payment_status || 'pending',
    razorpay_order_id: orderData.razorpay_order_id || null,
    razorpay_payment_id: orderData.razorpay_payment_id || null,
    razorpay_signature: orderData.razorpay_signature || null,
    order_status: orderData.order_status || 'Processing',
    tracking_number: orderData.tracking_number || `KEYAAR-${Math.floor(10000000 + Math.random() * 90000000)}`,
    created_at: orderData.created_at || new Date().toISOString(),
  };

  // Ensure customer account is created in Supabase
  if (newOrder.customer_email) {
    ensureCustomerExists({
      email: newOrder.customer_email,
      name: newOrder.customer_name,
      phone: newOrder.customer_phone,
      shipping_address: newOrder.shipping_address,
    }).catch((e) => console.warn('Customer auto-create note:', e.message));
  }

  if (isConfigured && supabase) {
    try {
      const { data, error } = await supabase
        .from('orders')
        .insert([newOrder])
        .select()
        .single();

      if (error) {
        console.warn('Supabase order insert warning:', error.message);
      } else if (data) {
        memoryOrders.set(newOrder.id, data);
        return data;
      }
    } catch (err) {
      console.warn('Supabase createOrder error, fallback to memory cache:', err.message);
    }
  }

  memoryOrders.set(newOrder.id, newOrder);
  return newOrder;
}

/**
 * Updates order payment status in Supabase (by order ID or razorpay_order_id)
 */
async function updateOrderPayment(orderId, paymentId, paymentStatus = 'paid', rzpOrderId = null) {
  const updatePayload = {
    payment_status: paymentStatus,
    razorpay_payment_id: paymentId,
    order_status: paymentStatus === 'paid' ? 'Processing' : 'Payment Failed',
  };
  if (rzpOrderId) {
    updatePayload.razorpay_order_id = rzpOrderId;
  }

  if (isConfigured && supabase) {
    try {
      // 1. Try updating by internal order ID (e.g. KYR-2026-...)
      let { data, error } = await supabase
        .from('orders')
        .update(updatePayload)
        .eq('id', orderId)
        .select()
        .maybeSingle();

      // 2. If not found, try matching by razorpay_order_id
      if (!data && (rzpOrderId || orderId)) {
        const queryId = rzpOrderId || orderId;
        const res = await supabase
          .from('orders')
          .update(updatePayload)
          .eq('razorpay_order_id', queryId)
          .select()
          .maybeSingle();
        data = res.data;
      }

      if (data) {
        memoryOrders.set(data.id, data);
        if (data.customer_email) {
          ensureCustomerExists({
            email: data.customer_email,
            name: data.customer_name,
            phone: data.customer_phone,
            shipping_address: data.shipping_address,
          }).catch(() => {});
        }
        return data;
      }
    } catch (err) {
      console.warn('Supabase updateOrderPayment error:', err.message);
    }
  }

  const existing = memoryOrders.get(orderId);
  if (existing) {
    const updated = { ...existing, ...updatePayload };
    memoryOrders.set(orderId, updated);
    return updated;
  }

  return { id: orderId, ...updatePayload };
}

/**
 * Retrieves an order by ID
 */
async function getOrder(orderId) {
  if (isConfigured && supabase) {
    try {
      const { data, error } = await supabase
        .from('orders')
        .select('*')
        .eq('id', orderId)
        .single();

      if (!error && data) {
        return data;
      }
    } catch (err) {
      console.warn('Supabase getOrder error:', err.message);
    }
  }

  return memoryOrders.get(orderId) || null;
}

module.exports = {
  createOrder,
  updateOrderPayment,
  getOrder,
  verifyCartPrices,
};
