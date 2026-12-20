/**
 * Configuration & environment for the Aurum (Keyaar Premium Spices) service.
 *
 * Only this service's own .env is read. There are deliberately no fallbacks for
 * secrets: a missing JWT secret stops the service at boot (see config/jwt.js),
 * and there is no built-in admin password.
 */
const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../../.env') });

const NODE_ENV = process.env.NODE_ENV || 'development';
const isProduction = NODE_ENV === 'production';

// Accept the shorthand people often type ("gmail", "gmail.com", "outlook")
// and turn it into the real SMTP server name.
function normalizeSmtpHost(value) {
  const host = String(value || '').trim().toLowerCase().replace(/^smtps?:\/\//, '').replace(/[/:].*$/, '');
  const aliases = {
    gmail: 'smtp.gmail.com',
    'gmail.com': 'smtp.gmail.com',
    googlemail: 'smtp.gmail.com',
    'googlemail.com': 'smtp.gmail.com',
    outlook: 'smtp-mail.outlook.com',
    'outlook.com': 'smtp-mail.outlook.com',
    hotmail: 'smtp-mail.outlook.com',
  };
  return aliases[host] || host;
}

// Comma-separated list, e.g. "https://keyaarpremiumspices.com,https://www.keyaarpremiumspices.com"
const FRONTEND_URLS = (process.env.FRONTEND_URL || 'http://localhost:3000')
  .split(',')
  .map((s) => s.trim().replace(/\/+$/, ''))
  .filter(Boolean);

module.exports = {
  PORT: process.env.PORT || 9006,
  NODE_ENV,
  isProduction,
  FRONTEND_URLS,
  // First entry is the canonical public site, used for links inside emails.
  FRONTEND_URL: FRONTEND_URLS[0],
  // nginx -> gateway -> service all run on this host, so trust loopback hops only.
  TRUST_PROXY: process.env.TRUST_PROXY || 'loopback',

  MONGO_URI: process.env.MONGO_URI || (isProduction ? '' : 'mongodb://127.0.0.1:27017/aurum_spices'),

  // Used only to create the first admin when the AdminUser collection is empty.
  ADMIN_EMAIL: (process.env.ADMIN_EMAIL || '').trim().toLowerCase(),
  ADMIN_PASSWORD: process.env.ADMIN_PASSWORD || '',

  RAZORPAY_KEY_ID: process.env.RAZORPAY_KEY_ID || '',
  RAZORPAY_KEY_SECRET: process.env.RAZORPAY_KEY_SECRET || '',
  RAZORPAY_WEBHOOK_SECRET: process.env.RAZORPAY_WEBHOOK_SECRET || '',

  SMTP_HOST: normalizeSmtpHost(process.env.SMTP_HOST || process.env.SMTP_SERVICE),
  SMTP_PORT: parseInt(process.env.SMTP_PORT || '587', 10),
  SMTP_USER: (process.env.SMTP_USER || '').trim(),
  // Gmail shows app passwords as "abcd efgh ijkl mnop"; the spaces are not part of it.
  SMTP_PASS: /gmail|googlemail/i.test(process.env.SMTP_HOST || process.env.SMTP_SERVICE || '')
    ? (process.env.SMTP_PASS || '').replace(/\s+/g, '')
    : process.env.SMTP_PASS || '',
  SMTP_FROM: process.env.SMTP_FROM || process.env.SMTP_USER || '',

  // Every confirmed order is announced to this address.
  ADMIN_NOTIFICATION_EMAIL: (process.env.ADMIN_NOTIFICATION_EMAIL || '').trim(),

  CLOUDINARY_CLOUD_NAME: process.env.CLOUDINARY_CLOUD_NAME || '',
  CLOUDINARY_API_KEY: process.env.CLOUDINARY_API_KEY || '',
  CLOUDINARY_API_SECRET: process.env.CLOUDINARY_API_SECRET || '',
};
