/**
 * Order lifecycle.
 *
 *   placeOrder   – prices the basket on the server, links/creates the customer,
 *                  stores the order. COD orders are confirmed immediately;
 *                  online orders get a Razorpay order and wait for payment.
 *   confirmOrder – runs exactly once per order (atomic confirmed_at claim):
 *                  decrements stock, counts coupon usage, sends both emails.
 *
 * Auto sign-in after checkout: a brand-new customer is signed in straight
 * away. If the email already belongs to an account, the shopper must sign in
 * with an emailed code instead — otherwise anyone could type someone else's
 * email at checkout and walk into their order history.
 */
const crypto = require('crypto');
const { Order, Product, Coupon, Customer } = require('../models');
const { keyedHash } = require('../config/jwt');
const { issueCustomerToken } = require('../middlewares/auth');
const { timingSafeEqualHex } = require('../middlewares/security');
const { priceCart } = require('./pricingService');
const { getSettings } = require('./settingsService');
const razorpay = require('./razorpayService');
const emailService = require('./emailService');
const { HttpError, str, email: cleanEmail, address } = require('../utils/validate');

const ID_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function randomCode(len) {
  let out = '';
  for (let i = 0; i < len; i++) out += ID_ALPHABET[crypto.randomInt(ID_ALPHABET.length)];
  return out;
}
const newOrderId = () => `KYR-${new Date().getFullYear()}-${randomCode(8)}`;
const newCustomerId = () => `cust_${crypto.randomUUID()}`;

const INTERNAL_FIELDS = ['_id', '__v', 'access_token_hash', 'pending_session_customer'];
function publicOrder(order) {
  if (!order) return null;
  const out = { ...order };
  for (const f of INTERNAL_FIELDS) delete out[f];
  return out;
}

/** True when the browser presenting `token` is the one that placed the order. */
async function hasOrderAccessToken(orderId, token) {
  if (!token || typeof token !== 'string') return false;
  const doc = await Order.findOne({ id: orderId }).select('+access_token_hash').lean();
  return Boolean(doc?.access_token_hash) && timingSafeEqualHex(keyedHash(`order:${token}`), doc.access_token_hash);
}

async function linkCustomer({ email, name, phone, shipping_address }, sessionCustomer) {
  if (sessionCustomer && sessionCustomer.email === email) {
    // Signed-in shopper: fill profile gaps from this checkout, never overwrite.
    const fill = {};
    if (!sessionCustomer.name && name) fill.name = name;
    if (!sessionCustomer.phone && phone) fill.phone = phone;
    if (!sessionCustomer.shipping_address?.street && shipping_address.street) fill.shipping_address = shipping_address;
    if (Object.keys(fill).length) await Customer.updateOne({ id: sessionCustomer.id }, { $set: fill });
    return { customer: sessionCustomer, isNew: false, signedIn: true };
  }

  const existing = await Customer.findOne({ email }).lean();
  if (!existing) {
    try {
      const created = await Customer.create({
        id: newCustomerId(),
        email,
        name,
        phone,
        shipping_address,
        email_verified: false,
        guest_epoch: 0,
      });
      return { customer: created.toObject(), isNew: true, signedIn: false };
    } catch (err) {
      if (err.code !== 11000) throw err; // lost a race with a parallel checkout; fall through
    }
  }

  // Existing account, shopper not signed in as it: end any post-checkout
  // (unverified) sessions so they can't see this new order.
  const customer = await Customer.findOneAndUpdate({ email }, { $inc: { guest_epoch: 1 } }, { new: true }).lean();
  return { customer, isNew: false, signedIn: false };
}

async function placeOrder(body, sessionCustomer) {
  const settings = await getSettings();

  const customerEmail = cleanEmail(body.customer?.email);
  const customerName = str(body.customer?.name, 120);
  const customerPhone = str(body.customer?.phone, 20);
  const shipping_address = address(body.shipping_address);
  const payment_method = body.payment_method === 'cod' ? 'cod' : 'razorpay';

  if (!customerEmail) throw new HttpError(400, 'Please enter a valid email address.');
  if (!customerName) throw new HttpError(400, 'Please enter your full name.');
  if (!/^[+\d][\d\s-]{6,19}$/.test(customerPhone)) throw new HttpError(400, 'Please enter a valid phone number.');
  if (!shipping_address.street || !shipping_address.city || !shipping_address.state) {
    throw new HttpError(400, 'Please complete your shipping address.');
  }
  if (!/^\d{6}$/.test(shipping_address.pincode)) throw new HttpError(400, 'Please enter a valid 6-digit PIN code.');
  if (payment_method === 'cod' && settings.cod_enabled === false) {
    throw new HttpError(400, 'Cash on Delivery is currently unavailable. Please pay online.');
  }
  if (payment_method === 'razorpay' && !razorpay.isRazorpayConfigured) {
    throw new HttpError(503, 'Online payment is not available right now. Please choose Cash on Delivery.');
  }

  const priced = await priceCart(body.items, body.coupon_code, settings, body.shipping_option_id);
  const { customer, isNew, signedIn } = await linkCustomer(
    { email: customerEmail, name: customerName, phone: customerPhone, shipping_address },
    sessionCustomer
  );

  const accessToken = crypto.randomBytes(32).toString('hex');
  const base = {
    user_id: customer.id,
    customer_name: customerName,
    customer_email: customerEmail,
    customer_phone: customerPhone,
    shipping_address,
    ...priced,
    payment_method,
    payment_status: 'pending',
    order_status: payment_method === 'cod' ? 'Processing' : 'Pending',
    access_token_hash: keyedHash(`order:${accessToken}`),
    pending_session_customer: isNew ? customer.id : undefined,
  };

  let order;
  for (let attempt = 0; attempt < 5 && !order; attempt++) {
    try {
      order = (await Order.create({ ...base, id: newOrderId() })).toObject();
    } catch (err) {
      if (err.code !== 11000) throw err;
    }
  }
  if (!order) throw new Error('Could not allocate an order id');

  const response = {
    order: publicOrder(order),
    access_token: accessToken,
    signed_in: signedIn,
    login_required: !signedIn && !isNew,
  };

  if (payment_method === 'cod') {
    const confirmed = await confirmOrder(order.id, {});
    response.order = publicOrder(confirmed);
    response.customer_token = await takePendingSession(order.id);
    return response;
  }

  try {
    const rzp = await razorpay.createRazorpayOrder({
      amount: priced.total,
      receipt: order.id,
      notes: { order_id: order.id },
    });
    await Order.updateOne({ id: order.id }, { $set: { razorpay_order_id: rzp.id } });
    response.order.razorpay_order_id = rzp.id;
    response.razorpay = { key: razorpay.keyId, order_id: rzp.id, amount: rzp.amount, currency: rzp.currency };
  } catch (err) {
    await Order.updateOne({ id: order.id }, { $set: { payment_status: 'failed', order_status: 'Cancelled' } });
    console.error(`[order] Razorpay order creation failed for ${order.id}:`, err.message);
    throw new HttpError(502, 'Could not start the online payment. Please try again or choose Cash on Delivery.');
  }
  return response;
}

/**
 * Hands out the post-checkout session for a brand-new customer, once. Returns
 * null if the order didn't create the account or the session was already taken.
 */
async function takePendingSession(orderId) {
  const doc = await Order.findOneAndUpdate(
    { id: orderId, pending_session_customer: { $exists: true, $ne: null } },
    { $unset: { pending_session_customer: 1 } }
  )
    .select('+pending_session_customer')
    .lean();
  if (!doc?.pending_session_customer) return null;
  const customer = await Customer.findOne({ id: doc.pending_session_customer }).lean();
  return customer ? issueCustomerToken(customer, { verified: false }) : null;
}

/** Marks the order confirmed exactly once and applies its side effects. */
async function confirmOrder(orderId, payment) {
  const set = { confirmed_at: new Date() };
  if (payment.razorpay_payment_id) {
    set.payment_status = 'paid';
    set.razorpay_payment_id = payment.razorpay_payment_id;
    set.order_status = 'Processing';
  }

  const claimed = await Order.findOneAndUpdate({ id: orderId, confirmed_at: null }, { $set: set }, { new: true }).lean();
  if (!claimed) return Order.findOne({ id: orderId }).lean(); // already confirmed

  for (const item of claimed.items || []) {
    await Product.updateOne(
      { id: item.productId },
      { $inc: { 'sizes_prices.$[opt].stock': -Number(item.quantity || 0) } },
      {
        arrayFilters: [
          {
            'opt.size': item.size,
            // graded products: only that grade's pack; others: packs without a grade
            'opt.grade': item.grade ? item.grade : { $in: [null, ''] },
            'opt.stock': { $type: 'number' },
          },
        ],
      }
    ).catch((err) => console.error(`[order] stock update failed for ${item.productId}:`, err.message));
  }
  require('../utils/catalogCache').clear(); // stock changed
  if (claimed.coupon_code) {
    await Coupon.updateOne({ code: claimed.coupon_code }, { $inc: { usage_count: 1 } }).catch(() => {});
  }

  // Emails go out in the background; the send is idempotent and logged.
  emailService.sendOrderEmails(claimed.id).catch((err) => console.error('[email] unexpected:', err));
  return claimed;
}

async function markPaymentFailed(orderId, paymentId) {
  await Order.updateOne(
    { id: orderId, payment_status: { $ne: 'paid' } },
    { $set: { payment_status: 'failed', ...(paymentId ? { razorpay_payment_id: paymentId } : {}) } }
  );
}

module.exports = {
  placeOrder,
  confirmOrder,
  takePendingSession,
  markPaymentFailed,
  hasOrderAccessToken,
  publicOrder,
};
