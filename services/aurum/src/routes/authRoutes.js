const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const router = express.Router();
const env = require('../config/env');
const { AdminUser } = require('../models');
const { isDbConnected } = require('../config/db');
const { requireAdmin } = require('../middlewares/auth');

async function ensureDefaultAdmin() {
  if (!isDbConnected()) return;
  const count = await AdminUser.countDocuments();
  if (count === 0) {
    const passwordHash = await bcrypt.hash(env.ADMIN_PASSWORD, 10);
    await AdminUser.create({
      email: env.ADMIN_EMAIL.toLowerCase(),
      passwordHash,
      role: 'admin',
    });
  }
}

router.post('/login', async (req, res) => {
  try {
    const email = String(req.body.email || '').trim().toLowerCase();
    const password = String(req.body.password || '');

    if (!email || !password) {
      return res.status(400).json({ success: false, error: 'Email and password are required.' });
    }

    if (isDbConnected()) {
      await ensureDefaultAdmin();
      const user = await AdminUser.findOne({ email });
      if (!user) {
        return res.status(401).json({ success: false, error: 'Invalid email or password.' });
      }
      const ok = await bcrypt.compare(password, user.passwordHash);
      if (!ok) {
        return res.status(401).json({ success: false, error: 'Invalid email or password.' });
      }
      const token = jwt.sign({ sub: user._id.toString(), email: user.email, role: user.role }, env.JWT_SECRET, {
        expiresIn: '12h',
      });
      return res.json({ success: true, token, user: { email: user.email, role: user.role } });
    }

    // Fallback if MongoDB is not connected yet
    if (email === env.ADMIN_EMAIL.toLowerCase() && password === env.ADMIN_PASSWORD) {
      const token = jwt.sign({ sub: 'local-admin', email, role: 'admin' }, env.JWT_SECRET, {
        expiresIn: '12h',
      });
      return res.json({ success: true, token, user: { email, role: 'admin' } });
    }

    return res.status(401).json({ success: false, error: 'Invalid email or password.' });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

router.get('/me', requireAdmin, (req, res) => {
  res.json({ success: true, user: req.admin });
});

module.exports = router;
