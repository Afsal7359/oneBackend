/**
 * Security middleware: headers, CORS, rate limits and request-key sanitising.
 */
const helmet = require('helmet');
const cors = require('cors');
const rateLimit = require('express-rate-limit');
const crypto = require('crypto');
const env = require('../config/env');

function setupHelmet(app) {
  app.use(
    helmet({
      contentSecurityPolicy: false, // JSON API, no HTML served
      crossOriginEmbedderPolicy: false,
      crossOriginResourcePolicy: { policy: 'cross-origin' },
      frameguard: { action: 'deny' },
    })
  );
}

function setupCors(app) {
  const allowed = new Set(env.FRONTEND_URLS);
  // Allow the www / apex twin of each configured origin.
  for (const origin of env.FRONTEND_URLS) {
    try {
      const u = new URL(origin);
      const twin = u.hostname.startsWith('www.') ? u.hostname.slice(4) : `www.${u.hostname}`;
      allowed.add(`${u.protocol}//${twin}${u.port ? `:${u.port}` : ''}`);
    } catch {
      /* ignore malformed entry */
    }
  }
  if (!env.isProduction) {
    ['http://localhost:3000', 'http://localhost:3001', 'http://127.0.0.1:3000'].forEach((o) => allowed.add(o));
  }

  app.use(
    cors({
      // Requests without an Origin (server-to-server, Razorpay webhooks, curl)
      // are not subject to CORS; browsers always send one cross-origin.
      origin: (origin, callback) => callback(null, !origin || allowed.has(origin)),
      credentials: false,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization', 'X-Order-Token'],
      maxAge: 600,
    })
  );
}

const limiter = (windowMinutes, max, error) =>
  rateLimit({
    windowMs: windowMinutes * 60 * 1000,
    max,
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, error },
  });

const apiLimiter = limiter(15, 600, 'Too many requests. Please try again in a few minutes.');
const paymentLimiter = limiter(15, 30, 'Too many payment attempts. Please wait a few minutes before retrying.');
const checkoutLimiter = limiter(15, 20, 'Too many orders from this network. Please wait a few minutes.');
const loginLimiter = limiter(15, 10, 'Too many sign-in attempts. Please try again in 15 minutes.');
const otpRequestLimiter = limiter(15, 6, 'Too many verification codes requested. Please try again in 15 minutes.');
const otpVerifyLimiter = limiter(15, 20, 'Too many verification attempts. Please try again in 15 minutes.');
const publicWriteLimiter = limiter(60, 20, 'Too many submissions. Please try again later.');

/**
 * Drops keys that could act as MongoDB operators or prototype pollution
 * ("$where", "a.b", "__proto__"). String values are left intact: output is
 * escaped where it is rendered (React, email templates) instead of mangling
 * stored data.
 */
function stripDangerousKeys(obj, depth = 0) {
  if (depth > 10 || !obj || typeof obj !== 'object') return obj;
  if (Array.isArray(obj)) return obj.map((v) => stripDangerousKeys(v, depth + 1));
  const clean = {};
  for (const [key, val] of Object.entries(obj)) {
    if (key.startsWith('$') || key.includes('.')) continue;
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
    clean[key] = stripDangerousKeys(val, depth + 1);
  }
  return clean;
}

function sanitizeRequest(req, _res, next) {
  if (req.body && typeof req.body === 'object') req.body = stripDangerousKeys(req.body);
  next();
}

function timingSafeEqualHex(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const ab = Buffer.from(a, 'utf8');
  const bb = Buffer.from(b, 'utf8');
  return ab.length === bb.length && crypto.timingSafeEqual(ab, bb);
}

function verifyHmacSha256(payload, signature, secret) {
  if (!payload || !signature || !secret) return false;
  const expected = crypto.createHmac('sha256', secret).update(payload).digest('hex');
  return timingSafeEqualHex(expected, signature);
}

module.exports = {
  setupHelmet,
  setupCors,
  apiLimiter,
  paymentLimiter,
  checkoutLimiter,
  loginLimiter,
  otpRequestLimiter,
  otpVerifyLimiter,
  publicWriteLimiter,
  sanitizeRequest,
  timingSafeEqualHex,
  verifyHmacSha256,
};
