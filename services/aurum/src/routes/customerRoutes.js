/**
 * Customer accounts: email OTP sign-in / registration, profile, order history.
 *
 *   POST /api/customer/otp/request  { email }
 *   POST /api/customer/otp/verify   { email, code, name?, phone? }  -> { token, user }
 *   GET  /api/customer/me
 *   PUT  /api/customer/me           { name, phone, shipping_address }
 *   GET  /api/customer/orders
 *
 * Requesting a code behaves the same whether or not the email has an account,
 * so the endpoint can't be used to discover who shops here. Verifying a code
 * for a new email creates the account (registration).
 */
const express = require('express');
const crypto = require('crypto');
const router = express.Router();
const { Customer, Order } = require('../models');
const { requireCustomer, issueCustomerToken } = require('../middlewares/auth');
const { otpRequestLimiter, otpVerifyLimiter } = require('../middlewares/security');
const otpService = require('../services/otpService');
const { publicOrder } = require('../services/orderService');
const { asyncHandler, email: cleanEmail, str, address, HttpError } = require('../utils/validate');

function publicCustomer(c) {
  return {
    id: c.id,
    name: c.name || '',
    email: c.email,
    phone: c.phone || '',
    shipping_address: c.shipping_address || undefined,
    email_verified: Boolean(c.email_verified),
    created_at: c.created_at,
  };
}

router.post(
  '/otp/request',
  otpRequestLimiter,
  asyncHandler(async (req, res) => {
    const email = cleanEmail(req.body.email);
    if (!email) throw new HttpError(400, 'Please enter a valid email address.');
    await otpService.requestOtp(email);
    res.json({ success: true, message: `We've sent a 6-digit code to ${email}.` });
  })
);

router.post(
  '/otp/verify',
  otpVerifyLimiter,
  asyncHandler(async (req, res) => {
    const email = cleanEmail(req.body.email);
    if (!email) throw new HttpError(400, 'Please enter a valid email address.');
    await otpService.verifyOtp(email, req.body.code);

    const name = str(req.body.name, 120);
    const phone = str(req.body.phone, 20);
    let customer = await Customer.findOne({ email }).lean();
    let isNew = false;

    if (!customer) {
      try {
        customer = (
          await Customer.create({
            id: `cust_${crypto.randomUUID()}`,
            email,
            name: name || email.split('@')[0],
            phone,
            email_verified: true,
            last_login_at: new Date(),
          })
        ).toObject();
        isNew = true;
      } catch (err) {
        if (err.code !== 11000) throw err;
        customer = await Customer.findOne({ email }).lean();
      }
    }

    if (!isNew) {
      // The real owner just proved the mailbox: end any post-checkout sessions.
      const set = { email_verified: true, last_login_at: new Date() };
      if (name && !customer.name) set.name = name;
      if (phone && !customer.phone) set.phone = phone;
      customer = await Customer.findOneAndUpdate({ email }, { $set: set, $inc: { guest_epoch: 1 } }, { new: true }).lean();
    }

    res.json({
      success: true,
      token: issueCustomerToken(customer, { verified: true }),
      user: publicCustomer(customer),
      is_new: isNew,
    });
  })
);

router.get('/me', requireCustomer, (req, res) => {
  res.json({ success: true, user: publicCustomer(req.customer), verified_session: Boolean(req.customerSession.vf) });
});

router.put(
  '/me',
  requireCustomer,
  asyncHandler(async (req, res) => {
    const set = {};
    if ('name' in req.body) {
      const name = str(req.body.name, 120);
      if (!name) throw new HttpError(400, 'Name cannot be empty.');
      set.name = name;
    }
    if ('phone' in req.body) set.phone = str(req.body.phone, 20);
    if ('shipping_address' in req.body) set.shipping_address = address(req.body.shipping_address);
    const customer = await Customer.findOneAndUpdate({ id: req.customer.id }, { $set: set }, { new: true }).lean();
    res.json({ success: true, user: publicCustomer(customer) });
  })
);

router.get(
  '/orders',
  requireCustomer,
  asyncHandler(async (req, res) => {
    // Abandoned online checkouts (never paid) are hidden from the history.
    const orders = await Order.find({
      customer_email: req.customer.email,
      $or: [{ confirmed_at: { $ne: null } }, { payment_status: 'paid' }, { payment_method: 'cod' }],
    })
      .sort({ created_at: -1 })
      .limit(200)
      .lean();
    res.json({ success: true, data: orders.map(publicOrder) });
  })
);

module.exports = router;
module.exports.publicCustomer = publicCustomer;
