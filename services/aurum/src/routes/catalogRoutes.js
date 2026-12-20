/**
 * Public storefront data: products, site settings, reviews, coupon check.
 */
const express = require('express');
const crypto = require('crypto');
const router = express.Router();
const { Product, Review, Order } = require('../models');
const { requireCustomer } = require('../middlewares/auth');
const { publicWriteLimiter } = require('../middlewares/security');
const { getSettings } = require('../services/settingsService');
const catalogCache = require('../utils/catalogCache');
const { evaluateCoupon } = require('../services/pricingService');
const emailService = require('../services/emailService');
const { asyncHandler, str, int, num, email: cleanEmail, HttpError } = require('../utils/validate');

const strip = ({ _id, __v, ...rest }) => rest;

router.get(
  '/products',
  asyncHandler(async (_req, res) => {
    const data = await catalogCache.remember('products', () =>
      Product.find().sort({ is_featured: -1, created_at: -1 }).lean()
    );
    res.json({ success: true, data: data.map(strip) });
  })
);

router.get(
  '/products/:slug',
  asyncHandler(async (req, res) => {
    const ref = str(req.params.slug, 200);
    const data = await catalogCache.remember(`product:${ref}`, () =>
      Product.findOne({ $or: [{ slug: ref }, { id: ref }] }).lean()
    );
    if (!data) return res.status(404).json({ success: false, error: 'Product not found.' });
    res.json({ success: true, data: strip(data) });
  })
);

router.get(
  '/settings',
  asyncHandler(async (_req, res) => {
    res.json({ success: true, data: await catalogCache.remember('settings', getSettings) });
  })
);

// Only says whether one code applies to one subtotal; the coupon list is never exposed.
router.post(
  '/coupons/validate',
  publicWriteLimiter,
  asyncHandler(async (req, res) => {
    const subtotal = num(req.body.subtotal, { min: 0, max: 1e7 });
    const { coupon, discount, error } = await evaluateCoupon(req.body.code, subtotal);
    if (!coupon) return res.status(400).json({ success: false, error: error || 'Invalid or expired coupon code.' });
    res.json({
      success: true,
      coupon: {
        code: coupon.code,
        discount_type: coupon.discount_type,
        discount_value: coupon.discount_value,
        min_order_value: coupon.min_order_value || 0,
      },
      discount,
    });
  })
);

// ---------------- CONTACT FORM -> admin inbox ----------------
router.post(
  '/contact',
  publicWriteLimiter,
  asyncHandler(async (req, res) => {
    const email = cleanEmail(req.body.email);
    const name = str(req.body.name, 120);
    const message = str(req.body.message, 5000);
    if (!name || !email || !message) throw new HttpError(400, 'Please fill in your name, email and message.');
    try {
      await emailService.sendContactMessage({
        name,
        email,
        phone: str(req.body.phone, 20),
        subject: str(req.body.subject, 120) || 'General enquiry',
        message,
      });
    } catch (err) {
      console.error('[contact] send failed:', err.message);
      throw new HttpError(502, 'We could not send your message right now. Please email us directly.');
    }
    res.json({ success: true });
  })
);

// ---------------- REVIEWS ----------------
async function refreshProductRating(slug) {
  const [agg] = await Review.aggregate([
    { $match: { product_slug: slug } },
    { $group: { _id: null, avg: { $avg: '$rating' }, count: { $sum: 1 } } },
  ]);
  await Product.updateOne(
    { slug },
    { $set: { rating: agg ? Math.round(agg.avg * 10) / 10 : 0, review_count: agg ? agg.count : 0 } }
  );
  catalogCache.clear();
}

router.get(
  '/reviews/:slug',
  asyncHandler(async (req, res) => {
    const slug = str(req.params.slug, 200);
    const data = await Review.find({ product_slug: slug }).sort({ created_at: -1 }).limit(100).lean();
    res.json({ success: true, data: data.map(({ customer_id, ...r }) => strip(r)) });
  })
);

// One review per customer per product (posting again updates it).
router.post(
  '/reviews',
  requireCustomer,
  publicWriteLimiter,
  asyncHandler(async (req, res) => {
    const slug = str(req.body.product_slug, 200);
    const rating = int(req.body.rating, { min: 1, max: 5, fallback: 5 });
    const comment = str(req.body.comment, 2000);
    const title = str(req.body.title, 120);
    if (!comment) throw new HttpError(400, 'Please write a short review.');

    const product = await Product.findOne({ slug }).lean();
    if (!product) throw new HttpError(404, 'Product not found.');

    const purchased = await Order.exists({
      customer_email: req.customer.email,
      confirmed_at: { $ne: null },
      'items.productId': product.id,
    });

    const review = await Review.findOneAndUpdate(
      { customer_id: req.customer.id, product_slug: slug },
      {
        $set: { rating, comment, title, author_name: req.customer.name || 'Patron', verified: Boolean(purchased) },
        $setOnInsert: { id: `rev_${crypto.randomUUID()}` },
      },
      { upsert: true, new: true }
    ).lean();

    await refreshProductRating(slug);
    const { customer_id, ...out } = strip(review);
    res.json({ success: true, data: out });
  })
);

module.exports = router;
module.exports.refreshProductRating = refreshProductRating;
