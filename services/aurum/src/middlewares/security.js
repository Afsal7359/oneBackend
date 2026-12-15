/**
 * Security Middleware Suite for Express Backend
 * Provides:
 *  - Helmet HTTP Security Headers
 *  - CORS Origin Protection
 *  - Rate Limiting (DDoS & Brute-Force prevention)
 *  - Request Body Sanitization (XSS mitigation)
 *  - Timing-Safe HMAC Verification
 */
const helmet = require('helmet');
const cors = require('cors');
const rateLimit = require('express-rate-limit');
const crypto = require('crypto');
const env = require('../config/env');

// 1. HELMET SECURITY HEADERS
function setupHelmet(app) {
  app.use(
    helmet({
      contentSecurityPolicy: false, // Allows cross-origin API responses to frontend
      crossOriginEmbedderPolicy: false,
      frameguard: { action: 'sameorigin' }, // Prevents clickjacking
      noSniff: true, // Prevents MIME-type sniffing
      xssFilter: true, // Legacy browser XSS protection
    })
  );
}

// 2. CORS RESTRICTIONS
function setupCors(app) {
  const allowedOrigins = [
    'http://localhost:3000',
    'http://localhost:3001',
    'http://127.0.0.1:3000',
    'http://127.0.0.1:3001',
    env.FRONTEND_URL,
  ].filter(Boolean);

  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin || allowedOrigins.includes(origin) || allowedOrigins.length === 0) {
          callback(null, true);
        } else if (env.NODE_ENV !== 'production') {
          callback(null, true); // Dev flexible fallback
        } else {
          callback(new Error('Not allowed by CORS'));
        }
      },
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization', 'x-razorpay-signature'],
    })
  );
}

// 3. RATE LIMITERS
const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 200, // 200 requests per 15 min per IP
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    error: 'Too many requests from this IP. Please try again after 15 minutes.',
  },
});

const paymentLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30, // 30 payment operations per 15 min per IP (prevents card testing bots)
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    error: 'Too many payment requests from this IP. Please wait a few minutes before retrying.',
  },
});

// 4. INPUT SANITIZATION (XSS Protection)
function sanitizeString(str) {
  if (typeof str !== 'string') return '';
  return str
    .replace(/[<>]/g, '') // remove HTML tag delimiters
    .replace(/javascript:/gi, '')
    .replace(/on\w+=/gi, '')
    .trim();
}

function sanitizeObject(obj) {
  if (!obj || typeof obj !== 'object') return obj;
  if (Array.isArray(obj)) return obj.map(sanitizeObject);

  const clean = {};
  for (const [key, val] of Object.entries(obj)) {
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
    if (typeof val === 'string') {
      clean[key] = sanitizeString(val);
    } else if (typeof val === 'object' && val !== null) {
      clean[key] = sanitizeObject(val);
    } else {
      clean[key] = val;
    }
  }
  return clean;
}

function sanitizeRequest(req, res, next) {
  if (req.body && typeof req.body === 'object') {
    req.body = sanitizeObject(req.body);
  }
  next();
}

// 5. TIMING-SAFE HMAC VERIFICATION
function verifyHmacSha256(payload, signature, secret) {
  if (!payload || !signature || !secret) return false;

  try {
    const expected = crypto
      .createHmac('sha256', secret)
      .update(payload)
      .digest('hex');

    const expectedBuffer = Buffer.from(expected, 'utf8');
    const signatureBuffer = Buffer.from(signature, 'utf8');

    if (expectedBuffer.length !== signatureBuffer.length) {
      return false;
    }

    return crypto.timingSafeEqual(expectedBuffer, signatureBuffer);
  } catch (err) {
    console.error('HMAC Verification Error:', err);
    return false;
  }
}

module.exports = {
  setupHelmet,
  setupCors,
  apiLimiter,
  paymentLimiter,
  sanitizeRequest,
  verifyHmacSha256,
};
