/**
 * Configuration & Environment Variables Module
 */
const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../../.env') });
// Also check root .env.local if present
require('dotenv').config({ path: path.resolve(__dirname, '../../../.env.local') });

module.exports = {
  PORT: process.env.PORT || 5001,
  FRONTEND_URL: process.env.FRONTEND_URL || 'http://localhost:3000',
  NODE_ENV: process.env.NODE_ENV || 'development',

  // MongoDB Database
  MONGO_URI: process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/aurum_spices',
  JWT_SECRET: process.env.JWT_SECRET || 'aurum_spices_jwt_secret_change_in_prod',
  ADMIN_EMAIL: process.env.ADMIN_EMAIL || 'admin@keyaarspices.com',
  ADMIN_PASSWORD: process.env.ADMIN_PASSWORD || 'KeyaarAdmin@2026!',

  // Razorpay
  RAZORPAY_KEY_ID: process.env.RAZORPAY_KEY_ID || process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID || 'rzp_test_KeyaarSpices2026',
  RAZORPAY_KEY_SECRET: process.env.RAZORPAY_KEY_SECRET || '',
  RAZORPAY_WEBHOOK_SECRET: process.env.RAZORPAY_WEBHOOK_SECRET || '',

  // Email SMTP
  SMTP_HOST: process.env.SMTP_HOST || '',
  SMTP_PORT: parseInt(process.env.SMTP_PORT || '587', 10),
  SMTP_USER: process.env.SMTP_USER || '',
  SMTP_PASS: process.env.SMTP_PASS || '',
  SMTP_FROM: process.env.SMTP_FROM || '"Keyaar Premium Spices" <concierge@keyaarspices.com>',

  // Admin Notification Email
  ADMIN_NOTIFICATION_EMAIL: process.env.ADMIN_NOTIFICATION_EMAIL || 'admin@keyaarspices.com',
};
