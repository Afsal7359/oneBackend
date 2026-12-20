/**
 * Admin authentication.
 *
 * There is no built-in password. The first admin is created from ADMIN_EMAIL /
 * ADMIN_PASSWORD in .env (only while no admin exists); after that use
 *   npm run admin:password -- you@example.com
 * to set or reset a password on the server.
 */
const express = require('express');
const bcrypt = require('bcryptjs');
const router = express.Router();
const env = require('../config/env');
const jwt = require('../config/jwt');
const { AdminUser } = require('../models');
const { requireAdmin } = require('../middlewares/auth');
const { loginLimiter } = require('../middlewares/security');
const { asyncHandler, email: cleanEmail, str } = require('../utils/validate');

// Passwords that have appeared in this repository's source. They are refused
// even if an admin account still has one of them, because anyone with a copy
// of the code knows them.
const PUBLISHED_PASSWORDS = new Set(['KeyaarAdmin@2026!']);

// Compared against when the email is unknown so response time doesn't reveal
// which admin emails exist.
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password-placeholder', 10);

function isStrongPassword(pw) {
  return typeof pw === 'string' && pw.length >= 12 && /[a-z]/i.test(pw) && /\d/.test(pw) && !PUBLISHED_PASSWORDS.has(pw);
}

async function ensureBootstrapAdmin() {
  if ((await AdminUser.estimatedDocumentCount()) > 0) return;
  if (!env.ADMIN_EMAIL || !env.ADMIN_PASSWORD) {
    console.warn('[aurum] No admin account exists. Create one with: npm run admin:password -- you@example.com');
    return;
  }
  if (!isStrongPassword(env.ADMIN_PASSWORD)) {
    console.warn('[aurum] ADMIN_PASSWORD is too weak (min 12 chars, letters and digits); admin not created.');
    return;
  }
  await AdminUser.create({
    email: env.ADMIN_EMAIL,
    passwordHash: await bcrypt.hash(env.ADMIN_PASSWORD, 12),
    role: 'admin',
  });
  console.log(`[aurum] Created first admin account for ${env.ADMIN_EMAIL}. You can now remove ADMIN_PASSWORD from .env.`);
}

const signAdmin = (user) =>
  jwt.sign({ sub: String(user._id), email: user.email, scope: 'admin', tv: user.token_version || 0 }, { expiresIn: '12h' });

router.post(
  '/login',
  loginLimiter,
  asyncHandler(async (req, res) => {
    const email = cleanEmail(req.body.email);
    const password = typeof req.body.password === 'string' ? req.body.password.slice(0, 200) : '';
    if (!email || !password) {
      return res.status(400).json({ success: false, error: 'Email and password are required.' });
    }

    const user = await AdminUser.findOne({ email });
    const ok = await bcrypt.compare(password, user ? user.passwordHash : DUMMY_HASH);
    if (!user || !ok) {
      return res.status(401).json({ success: false, error: 'Invalid email or password.' });
    }
    if (PUBLISHED_PASSWORDS.has(password)) {
      console.warn(`[aurum] Refused admin login for ${email}: password is the published default.`);
      return res.status(403).json({
        success: false,
        error:
          'This password is the old default that was published in the source code, so it is disabled. ' +
          'Set a new one on the server with: npm run admin:password -- ' + email,
      });
    }
    return res.json({ success: true, token: signAdmin(user), user: { email: user.email, role: user.role } });
  })
);

router.get('/me', requireAdmin, (req, res) => {
  res.json({ success: true, user: { email: req.admin.email, role: req.admin.role } });
});

router.post(
  '/change-password',
  requireAdmin,
  loginLimiter,
  asyncHandler(async (req, res) => {
    const current = str(req.body.current_password, 200);
    const next = typeof req.body.new_password === 'string' ? req.body.new_password : '';
    const user = await AdminUser.findById(req.admin.id);
    if (!user || !(await bcrypt.compare(current, user.passwordHash))) {
      return res.status(401).json({ success: false, error: 'Current password is incorrect.' });
    }
    if (!isStrongPassword(next)) {
      return res.status(400).json({ success: false, error: 'Use at least 12 characters with letters and numbers.' });
    }
    user.passwordHash = await bcrypt.hash(next, 12);
    user.token_version = (user.token_version || 0) + 1; // signs out other sessions
    await user.save();
    res.json({ success: true, token: signAdmin(user) });
  })
);

module.exports = router;
module.exports.ensureBootstrapAdmin = ensureBootstrapAdmin;
module.exports.isStrongPassword = isStrongPassword;
