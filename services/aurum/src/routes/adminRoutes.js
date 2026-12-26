/**
 * Admin API — every route here requires an admin session (router.use below).
 * Writes are built from whitelisted fields only; nothing spreads req.body.
 */
const express = require('express');
const crypto = require('crypto');
const router = express.Router();
const env = require('../config/env');
const { Product, Order, Coupon, Customer, Review, Media } = require('../models');
const { requireAdmin } = require('../middlewares/auth');
const { updateSettings, getSettings } = require('../services/settingsService');
const catalogCache = require('../utils/catalogCache');
const emailService = require('../services/emailService');
const { publicOrder } = require('../services/orderService');
const { refreshProductRating } = require('./catalogRoutes');
const v = require('../utils/validate');
const { asyncHandler, HttpError } = v;

router.use(requireAdmin);

// Any admin change may touch what the storefront shows: drop cached catalog reads.
router.use((req, res, next) => {
  if (req.method !== 'GET') res.on('finish', () => catalogCache.clear());
  next();
});

const strip = ({ _id, __v, ...rest }) => rest;
const STOCK_STATUSES = ['In Stock', 'Limited Reserve', 'Low Stock', 'Out of Stock', 'Pre-Order'];
const ORDER_STATUSES = ['Pending', 'Processing', 'Shipped', 'Delivered', 'Cancelled'];
const PAYMENT_STATUSES = ['pending', 'paid', 'failed'];

// ---------------- PRODUCTS ----------------
function productFields(body) {
  const name = v.str(body.name, 200);
  if (!name) throw new HttpError(400, 'Product name is required.');
  const slug = v.slugify(body.slug || name);
  if (!slug) throw new HttpError(400, 'Product slug is invalid.');

  // Grades (optional): each needs a unique name; pack sizes are grouped by grade.
  const grades = [];
  for (const g of Array.isArray(body.grades) ? body.grades.slice(0, 10) : []) {
    const gname = v.str(g?.name, 80);
    if (!gname) continue;
    if (grades.some((x) => x.name.toLowerCase() === gname.toLowerCase())) {
      throw new HttpError(400, `Grade "${gname}" is listed twice.`);
    }
    grades.push({ name: gname, note: v.str(g?.note, 200) });
  }
  const gradeNames = new Set(grades.map((g) => g.name));

  const sizes = Array.isArray(body.sizes_prices) ? body.sizes_prices.slice(0, 80) : [];
  const sizes_prices = sizes
    .map((s) => ({
      grade: grades.length ? v.str(s?.grade, 80) : '',
      size: v.str(s?.size, 40),
      price: v.round2(v.num(s?.price, { min: 0, max: 1e7 })),
      stock: v.int(s?.stock, { min: 0, max: 1e6 }),
    }))
    .filter((s) => s.size);
  if (sizes_prices.length === 0) throw new HttpError(400, 'Add at least one pack size with a price.');
  for (const s of sizes_prices) {
    if (grades.length && !gradeNames.has(s.grade)) {
      throw new HttpError(400, `Pack size ${s.size} must belong to one of the grades.`);
    }
  }
  for (const g of grades) {
    if (!sizes_prices.some((s) => s.grade === g.name)) {
      throw new HttpError(400, `Add at least one pack size for grade "${g.name}".`);
    }
  }
  const keys = sizes_prices.map((s) => `${s.grade}::${s.size.toLowerCase()}`);
  if (new Set(keys).size !== keys.length) {
    throw new HttpError(
      400,
      grades.length ? 'Each pack size must be different within a grade.' : 'Each pack size must be different.'
    );
  }

  const imageUrl = v.url(body.imageUrl);
  const images = [...new Set([imageUrl, ...(Array.isArray(body.images) ? body.images.map((u) => v.url(u)) : [])])]
    .filter(Boolean)
    .slice(0, 10);

  return {
    name,
    slug,
    scientific_name: v.str(body.scientific_name, 200),
    short_description: v.str(body.short_description, 500),
    description: v.str(body.description, 5000),
    category: v.str(body.category, 80) || 'Whole Spices',
    origin: v.str(body.origin, 200),
    // Headline grade badge; with several grades it defaults to the first one.
    grade: v.str(body.grade, 200) || grades[0]?.name || '',
    grades,
    harvest_year: v.str(body.harvest_year, 80),
    aroma_notes: v.strArray(body.aroma_notes, { maxItems: 12, maxLen: 60 }),
    imageUrl: images[0] || '',
    images,
    is_featured: v.bool(body.is_featured),
    stock_status: STOCK_STATUSES.includes(body.stock_status) ? body.stock_status : 'In Stock',
    sizes_prices,
  };
}

router.get(
  '/products',
  asyncHandler(async (_req, res) => {
    const data = await Product.find().sort({ created_at: -1 }).lean();
    res.json({ success: true, data: data.map(strip) });
  })
);

router.post(
  '/products',
  asyncHandler(async (req, res) => {
    const fields = productFields(req.body || {});
    const doc = await Product.create({ ...fields, id: `prod_${crypto.randomUUID().slice(0, 13)}` });
    res.status(201).json({ success: true, data: strip(doc.toObject()) });
  })
);

router.put(
  '/products/:id',
  asyncHandler(async (req, res) => {
    const id = v.str(req.params.id, 80);
    const before = await Product.findOne({ id }).lean();
    if (!before) throw new HttpError(404, 'Product not found.');
    const fields = productFields(req.body || {});
    const data = await Product.findOneAndUpdate({ id }, { $set: fields }, { new: true, runValidators: true }).lean();
    if (before.slug !== fields.slug) {
      await Review.updateMany({ product_slug: before.slug }, { $set: { product_slug: fields.slug } });
    }
    res.json({ success: true, data: strip(data) });
  })
);

router.delete(
  '/products/:id',
  asyncHandler(async (req, res) => {
    const id = v.str(req.params.id, 80);
    const product = await Product.findOneAndDelete({ id }).lean();
    if (!product) throw new HttpError(404, 'Product not found.');
    await Review.deleteMany({ product_slug: product.slug });
    res.json({ success: true });
  })
);

// ---------------- ORDERS ----------------
router.get(
  '/orders',
  asyncHandler(async (req, res) => {
    const filter = {};
    if (ORDER_STATUSES.includes(req.query.status)) filter.order_status = req.query.status;
    // Online orders that were never paid are noise; show them only on request.
    if (req.query.include_abandoned !== 'true') {
      filter.$or = [{ confirmed_at: { $ne: null } }, { payment_status: 'paid' }, { payment_method: 'cod' }];
    }
    const data = await Order.find(filter).sort({ created_at: -1 }).limit(1000).lean();
    res.json({ success: true, data: data.map(publicOrder) });
  })
);

router.get(
  '/orders/:id',
  asyncHandler(async (req, res) => {
    const order = await Order.findOne({ id: v.str(req.params.id, 40) }).lean();
    if (!order) throw new HttpError(404, 'Order not found.');
    res.json({ success: true, data: publicOrder(order) });
  })
);

router.patch(
  '/orders/:id',
  asyncHandler(async (req, res) => {
    const set = {};
    if ('order_status' in req.body) {
      if (!ORDER_STATUSES.includes(req.body.order_status)) throw new HttpError(400, 'Invalid order status.');
      set.order_status = req.body.order_status;
    }
    if ('payment_status' in req.body) {
      if (!PAYMENT_STATUSES.includes(req.body.payment_status)) throw new HttpError(400, 'Invalid payment status.');
      set.payment_status = req.body.payment_status;
    }
    if ('tracking_number' in req.body) set.tracking_number = v.str(req.body.tracking_number, 80);
    if ('courier' in req.body) set.courier = v.str(req.body.courier, 60);
    if (!Object.keys(set).length) throw new HttpError(400, 'Nothing to update.');

    const data = await Order.findOneAndUpdate({ id: v.str(req.params.id, 40) }, { $set: set }, { new: true }).lean();
    if (!data) throw new HttpError(404, 'Order not found.');
    res.json({ success: true, data: publicOrder(data) });
  })
);

// Back-compat for the older admin UI call shape.
router.patch(
  '/orders/:id/status',
  asyncHandler(async (req, res) => {
    if (!ORDER_STATUSES.includes(req.body.status)) throw new HttpError(400, 'Invalid order status.');
    const data = await Order.findOneAndUpdate(
      { id: v.str(req.params.id, 40) },
      { $set: { order_status: req.body.status } },
      { new: true }
    ).lean();
    if (!data) throw new HttpError(404, 'Order not found.');
    res.json({ success: true, data: publicOrder(data) });
  })
);

router.post(
  '/orders/:id/resend-emails',
  asyncHandler(async (req, res) => {
    const id = v.str(req.params.id, 40);
    const order = await Order.findOneAndUpdate(
      { id },
      { $unset: { customer_email_sent_at: 1, admin_email_sent_at: 1 } }
    ).lean();
    if (!order) throw new HttpError(404, 'Order not found.');
    const results = await emailService.sendOrderEmails(id);
    res.status(results.errors.length ? 502 : 200).json({ success: !results.errors.length, results });
  })
);

router.delete(
  '/orders/:id',
  asyncHandler(async (req, res) => {
    const result = await Order.deleteOne({ id: v.str(req.params.id, 40) });
    if (!result.deletedCount) throw new HttpError(404, 'Order not found.');
    res.json({ success: true });
  })
);

// ---------------- COUPONS ----------------
function couponFields(body, { partial = false } = {}) {
  const out = {};
  if (!partial || 'code' in body) {
    const code = v.str(body.code, 40).toUpperCase().replace(/[^A-Z0-9_-]/g, '');
    if (!code) throw new HttpError(400, 'Coupon code is required (letters, numbers, - or _).');
    out.code = code;
  }
  if (!partial || 'discount_type' in body) {
    out.discount_type = body.discount_type === 'fixed' ? 'fixed' : 'percentage';
  }
  if (!partial || 'discount_value' in body) {
    const max = (out.discount_type || body.discount_type) === 'fixed' ? 1e6 : 100;
    out.discount_value = v.num(body.discount_value, { min: 0, max });
    if (out.discount_value <= 0) throw new HttpError(400, 'Discount must be greater than zero.');
  }
  if (!partial || 'min_order_value' in body) out.min_order_value = v.num(body.min_order_value, { min: 0, max: 1e7 });
  if (!partial || 'is_active' in body) out.is_active = v.bool(body.is_active, true);
  if ('expires_at' in body) {
    const d = body.expires_at ? new Date(body.expires_at) : null;
    out.expires_at = d && !Number.isNaN(d.getTime()) ? d : null;
  }
  return out;
}

router.get(
  '/coupons',
  asyncHandler(async (_req, res) => {
    const data = await Coupon.find().sort({ created_at: -1 }).lean();
    res.json({ success: true, data: data.map(strip) });
  })
);

router.post(
  '/coupons',
  asyncHandler(async (req, res) => {
    const doc = await Coupon.create({ ...couponFields(req.body || {}), id: `cpn_${crypto.randomUUID().slice(0, 13)}` });
    res.status(201).json({ success: true, data: strip(doc.toObject()) });
  })
);

router.put(
  '/coupons/:id',
  asyncHandler(async (req, res) => {
    const data = await Coupon.findOneAndUpdate(
      { id: v.str(req.params.id, 80) },
      { $set: couponFields(req.body || {}, { partial: true }) },
      { new: true, runValidators: true }
    ).lean();
    if (!data) throw new HttpError(404, 'Coupon not found.');
    res.json({ success: true, data: strip(data) });
  })
);

router.delete(
  '/coupons/:id',
  asyncHandler(async (req, res) => {
    const result = await Coupon.deleteOne({ id: v.str(req.params.id, 80) });
    if (!result.deletedCount) throw new HttpError(404, 'Coupon not found.');
    res.json({ success: true });
  })
);

// ---------------- SETTINGS ----------------
router.put(
  '/settings',
  asyncHandler(async (req, res) => {
    res.json({ success: true, data: await updateSettings(req.body || {}) });
  })
);

// ---------------- CUSTOMERS & REVIEWS ----------------
router.get(
  '/customers',
  asyncHandler(async (_req, res) => {
    const data = await Customer.find()
      .select('id name email phone email_verified created_at last_login_at')
      .sort({ created_at: -1 })
      .limit(2000)
      .lean();
    res.json({ success: true, data: data.map(strip) });
  })
);

router.get(
  '/reviews',
  asyncHandler(async (_req, res) => {
    const data = await Review.find().sort({ created_at: -1 }).limit(500).lean();
    res.json({ success: true, data: data.map(strip) });
  })
);

router.delete(
  '/reviews/:id',
  asyncHandler(async (req, res) => {
    const review = await Review.findOneAndDelete({ id: v.str(req.params.id, 80) }).lean();
    if (!review) throw new HttpError(404, 'Review not found.');
    await refreshProductRating(review.product_slug);
    res.json({ success: true });
  })
);

// ---------------- EMAIL DIAGNOSTICS ----------------
router.get(
  '/email/status',
  asyncHandler(async (_req, res) => {
    const smtp = await emailService.verifySmtp();
    res.json({
      success: true,
      smtp,
      admin_notification_email: env.ADMIN_NOTIFICATION_EMAIL || null,
    });
  })
);

router.post(
  '/email/test',
  asyncHandler(async (_req, res) => {
    if (!env.ADMIN_NOTIFICATION_EMAIL) throw new HttpError(400, 'ADMIN_NOTIFICATION_EMAIL is not set in the backend .env.');
    try {
      await emailService.sendTestEmail(env.ADMIN_NOTIFICATION_EMAIL);
    } catch (err) {
      throw new HttpError(502, `Email not sent: ${err.message}`);
    }
    res.json({ success: true, message: `Test email sent to ${env.ADMIN_NOTIFICATION_EMAIL}.` });
  })
);

// ---------------- IMAGE UPLOAD (signed Cloudinary) ----------------
const DATA_URL_RE = /^data:image\/(png|jpe?g|webp|gif);base64,[A-Za-z0-9+/]+=*$/;

router.post(
  '/upload',
  asyncHandler(async (req, res) => {
    const image = typeof req.body.image === 'string' ? req.body.image : '';
    if (!DATA_URL_RE.test(image)) throw new HttpError(400, 'Upload a PNG, JPEG, WebP or GIF image.');
    if (image.length > 4 * 1024 * 1024) throw new HttpError(413, 'Image is too large (max ~3MB).');

    const { CLOUDINARY_CLOUD_NAME: cloud, CLOUDINARY_API_KEY: key, CLOUDINARY_API_SECRET: secret } = env;
    if (!cloud || !key || !secret) throw new HttpError(500, 'Image uploads are not configured on the server.');

    const folder = 'aurum-spices';
    const timestamp = Math.floor(Date.now() / 1000);
    const signature = crypto.createHash('sha1').update(`folder=${folder}&timestamp=${timestamp}${secret}`).digest('hex');
    const form = new URLSearchParams({ file: image, api_key: key, timestamp: String(timestamp), folder, signature });

    const cldRes = await fetch(`https://api.cloudinary.com/v1_1/${encodeURIComponent(cloud)}/image/upload`, {
      method: 'POST',
      body: form,
    });
    const data = await cldRes.json().catch(() => ({}));
    if (!cldRes.ok || !data.secure_url) {
      throw new HttpError(502, data?.error?.message || 'Image upload failed.');
    }
    await Media.updateOne(
      { url: data.secure_url },
      { $setOnInsert: { url: data.secure_url, width: data.width, height: data.height, bytes: data.bytes } },
      { upsert: true }
    );
    res.json({ success: true, url: data.secure_url });
  })
);

// ---------------- MEDIA LIBRARY ----------------
// Every image the admin can reuse: uploads, images already on products, and
// storefront (hero / sensory) images. Newest uploads first.
router.get(
  '/media',
  asyncHandler(async (_req, res) => {
    const [uploads, products, settings] = await Promise.all([
      Media.find().sort({ created_at: -1 }).limit(500).lean(),
      Product.find().select('name images imageUrl').lean(),
      getSettings(),
    ]);

    const items = new Map();
    const add = (url, source, label, created_at) => {
      if (!url || typeof url !== 'string') return;
      const existing = items.get(url);
      if (existing) {
        if (label && !existing.used_by.includes(label)) existing.used_by.push(label);
        return;
      }
      items.set(url, { url, source, used_by: label ? [label] : [], created_at });
    };

    for (const m of uploads) add(m.url, 'upload', null, m.created_at);
    for (const p of products) {
      for (const url of [...(p.images || []), p.imageUrl]) add(url, 'product', p.name);
    }
    for (const key of ['hero_image', 'sensory_image_1', 'sensory_image_2', 'sensory_image_3']) {
      add(settings[key], 'site', 'Homepage');
    }
    res.json({ success: true, data: [...items.values()] });
  })
);

// Removes an upload from the library list (the file stays on Cloudinary and
// any product still using it keeps working).
router.delete(
  '/media',
  asyncHandler(async (req, res) => {
    const url = v.str(req.query.url, 1000);
    await Media.deleteOne({ url });
    res.json({ success: true });
  })
);

module.exports = router;
