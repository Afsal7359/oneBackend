const express = require('express');
const crypto = require('crypto');
const router = express.Router();
const { Product, Order, Coupon, SiteSettings, Customer, Review } = require('../models');
const { isDbConnected } = require('../config/db');
const { requireAdmin } = require('../middlewares/auth');

// --- SIGNED CLOUDINARY UPLOAD ---
router.post('/upload', requireAdmin, async (req, res) => {
  try {
    const { image, folder = 'aurum-spices' } = req.body;
    if (!image) return res.status(400).json({ success: false, error: 'No image data provided' });

    const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
    const apiKey = process.env.CLOUDINARY_API_KEY;
    const apiSecret = process.env.CLOUDINARY_API_SECRET;
    if (!cloudName || !apiKey || !apiSecret) {
      return res.status(500).json({ success: false, error: 'Cloudinary credentials not configured' });
    }

    const timestamp = Math.floor(Date.now() / 1000);
    const sigStr = `folder=${folder}&timestamp=${timestamp}${apiSecret}`;
    const signature = crypto.createHash('sha1').update(sigStr).digest('hex');

    const form = new URLSearchParams();
    form.append('file', image);
    form.append('api_key', apiKey);
    form.append('timestamp', String(timestamp));
    form.append('folder', folder);
    form.append('signature', signature);

    const cldRes = await fetch(`https://api.cloudinary.com/v1_1/${cloudName}/image/upload`, {
      method: 'POST',
      body: form,
    });
    const data = await cldRes.json();
    if (!cldRes.ok || !data.secure_url) {
      return res.status(400).json({ success: false, error: data?.error?.message || 'Cloudinary upload failed' });
    }
    return res.json({ success: true, url: data.secure_url });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

// --- PRODUCTS ---
router.get('/products', async (_req, res) => {
  if (!isDbConnected()) return res.json({ success: true, data: [] });
  const data = await Product.find().sort({ created_at: -1 }).lean();
  res.json({ success: true, data });
});

router.get('/products/:slug', async (req, res) => {
  if (!isDbConnected()) return res.status(404).json({ success: false, data: null });
  const data = await Product.findOne({ $or: [{ slug: req.params.slug }, { id: req.params.slug }] }).lean();
  if (!data) return res.status(404).json({ success: false, data: null });
  res.json({ success: true, data });
});

router.post('/products', requireAdmin, async (req, res) => {
  if (!isDbConnected()) return res.status(503).json({ success: false, error: 'Database not connected' });
  const payload = { ...req.body, id: req.body.id || `prod_${Date.now()}` };
  const data = await Product.findOneAndUpdate(
    { id: payload.id },
    { $set: payload },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  ).lean();
  res.json({ success: true, data });
});

router.delete('/products/:id', requireAdmin, async (req, res) => {
  if (!isDbConnected()) return res.status(503).json({ success: false, error: 'Database not connected' });
  await Product.deleteOne({ id: req.params.id });
  res.json({ success: true });
});

// --- ORDERS ---
router.get('/orders', requireAdmin, async (_req, res) => {
  if (!isDbConnected()) return res.json({ success: true, data: [] });
  const data = await Order.find().sort({ created_at: -1 }).lean();
  res.json({ success: true, data });
});

router.get('/orders/:id', async (req, res) => {
  if (!isDbConnected()) return res.status(404).json({ success: false, data: null });
  const data = await Order.findOne({ id: req.params.id }).lean();
  if (!data) return res.status(404).json({ success: false, data: null });
  res.json({ success: true, data });
});

router.post('/orders', async (req, res) => {
  if (!isDbConnected()) return res.status(503).json({ success: false, error: 'Database not connected' });
  const payload = { ...req.body, id: req.body.id || `ORD-${Date.now()}` };
  const data = await Order.findOneAndUpdate(
    { id: payload.id },
    { $set: payload },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  ).lean();
  res.json({ success: true, data });
});

router.patch('/orders/:id/status', requireAdmin, async (req, res) => {
  if (!isDbConnected()) return res.status(503).json({ success: false, error: 'Database not connected' });
  const data = await Order.findOneAndUpdate(
    { id: req.params.id },
    { $set: { order_status: req.body.status } },
    { new: true }
  ).lean();
  res.json({ success: true, data });
});

router.delete('/orders/:id', requireAdmin, async (req, res) => {
  if (!isDbConnected()) return res.status(503).json({ success: false, error: 'Database not connected' });
  await Order.deleteOne({ id: req.params.id });
  res.json({ success: true });
});

// --- COUPONS ---
router.get('/coupons', async (_req, res) => {
  if (!isDbConnected()) return res.json({ success: true, data: [] });
  const data = await Coupon.find().sort({ created_at: -1 }).lean();
  res.json({ success: true, data });
});

router.post('/coupons', requireAdmin, async (req, res) => {
  if (!isDbConnected()) return res.status(503).json({ success: false, error: 'Database not connected' });
  const payload = { ...req.body, id: req.body.id || `cpn_${Date.now()}` };
  const data = await Coupon.findOneAndUpdate(
    { id: payload.id },
    { $set: payload },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  ).lean();
  res.json({ success: true, data });
});

// --- SITE SETTINGS ---
router.get('/settings', async (_req, res) => {
  if (!isDbConnected()) return res.json({ success: true, data: null });
  const doc = await SiteSettings.findOne({ key: 'default' }).lean();
  res.json({ success: true, data: doc ? doc.data : null });
});

router.put('/settings', requireAdmin, async (req, res) => {
  if (!isDbConnected()) return res.status(503).json({ success: false, error: 'Database not connected' });
  const doc = await SiteSettings.findOneAndUpdate(
    { key: 'default' },
    { $set: { data: req.body } },
    { upsert: true, new: true }
  ).lean();
  res.json({ success: true, data: doc.data });
});

// --- REVIEWS ---
router.get('/reviews/:productId', async (req, res) => {
  if (!isDbConnected()) return res.json({ success: true, data: [] });
  const data = await Review.find({ product_id: req.params.productId }).sort({ created_at: -1 }).lean();
  res.json({ success: true, data });
});

router.post('/reviews', async (req, res) => {
  if (!isDbConnected()) return res.status(503).json({ success: false, error: 'Database not connected' });
  const payload = { ...req.body, id: req.body.id || `rev_${Date.now()}` };
  const data = await Review.create(payload);
  res.json({ success: true, data });
});

// --- CUSTOMERS ---
router.post('/customers', async (req, res) => {
  if (!isDbConnected()) return res.status(503).json({ success: false, error: 'Database not connected' });
  const email = String(req.body.email || '').trim().toLowerCase();
  if (!email) return res.status(400).json({ success: false, error: 'Email required' });
  const payload = { ...req.body, email, id: req.body.id || `cust_${Date.now()}` };
  const data = await Customer.findOneAndUpdate(
    { email },
    { $set: payload },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  ).lean();
  res.json({ success: true, data });
});

module.exports = router;
