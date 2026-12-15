/**
 * Keyaar Premium Spices - Dedicated Node.js & Express Payment & Order Backend
 *
 * Standalone Backend Service Features:
 *  - Strict Helmet Security Headers & CORS Protection
 *  - DDoS & Card Testing Rate Limiting (express-rate-limit)
 *  - Input Sanitization (XSS mitigation)
 *  - Official Razorpay Payment Gateway (Create Order, Timing-Safe HMAC verification, Webhooks)
 *  - Supabase Database Integration (Orders, Payments, Realtime status)
 *  - Automated Transactional Email Service (Luxury Customer HTML receipt + Admin alert email)
 *  - Server-side Price Tampering Verification
 */
const express = require('express');
const env = require('./src/config/env');
const {
  setupHelmet,
  setupCors,
  apiLimiter,
  sanitizeRequest,
} = require('./src/middlewares/security');
const { errorHandler, notFoundHandler } = require('./src/middlewares/errorHandler');
const paymentRoutes = require('./src/routes/paymentRoutes');
const orderRoutes = require('./src/routes/orderRoutes');
const authRoutes = require('./src/routes/authRoutes');
const dataRoutes = require('./src/routes/dataRoutes');
const { connectDB, isDbConnected } = require('./src/config/db');
const { isRazorpayConfigured } = require('./src/services/razorpayService');

const app = express();
app.set('trust proxy', 1);

// 1. SECURITY & CORE MIDDLEWARES
setupHelmet(app);
setupCors(app);

// Request body parser with payload size limit & raw body capture for webhook HMAC verification
app.use(
  express.json({
    limit: '50kb',
    verify: (req, res, buf) => {
      req.rawBody = buf.toString('utf8');
    },
  })
);
app.use(express.urlencoded({ extended: true, limit: '50kb' }));

// Global API Rate Limiter
app.use('/api/', apiLimiter);

// Input Sanitization (protects against XSS injection across all endpoints)
app.use(sanitizeRequest);

// 2. HEALTH & DIAGNOSTIC ENDPOINT
app.get('/api/health', (req, res) => {
  res.json({
    status: 'healthy',
    service: 'Keyaar Spices Backend Service',
    port: env.PORT,
    timestamp: new Date().toISOString(),
    environment: env.NODE_ENV,
    integrations: {
      mongodb: isDbConnected() ? 'connected' : 'memory_fallback_active',
      razorpay: isRazorpayConfigured ? 'live_configured' : 'sandbox_test_active',
      smtp: Boolean(env.SMTP_HOST && env.SMTP_USER) ? 'configured' : 'dev_simulation_active',
    },
  });
});

// 3. ROUTE MOUNTING
app.use('/api/auth', authRoutes);
app.use('/api/payment', paymentRoutes);
app.use('/api/orders', orderRoutes);
app.use('/api', dataRoutes);

// 4. ERROR & 404 HANDLING
app.use(notFoundHandler);
app.use(errorHandler);

// 5. SERVER LAUNCH
if (require.main === module) {
  connectDB().then(() => {
    app.listen(env.PORT, () => {
      console.log('==================================================');
      console.log(`🌿 KEYAAR PREMIUM SPICES - DEDICATED BACKEND SERVER`);
      console.log(`🚀 Server listening on: http://localhost:${env.PORT}`);
      console.log(`🛡️  Security: Helmet, CORS, Rate-Limiting, HMAC Active`);
      console.log(`💳 Razorpay Gateway: ${isRazorpayConfigured ? 'LIVE/PROD' : 'SANDBOX SIMULATOR'}`);
      console.log(`📦 Database: ${isDbConnected() ? 'MONGODB CONNECTED' : 'MEMORY FALLBACK'}`);
      console.log(`📧 Email Service: ${Boolean(env.SMTP_HOST && env.SMTP_USER) ? 'SMTP ACTIVE' : 'DEV SIMULATION'}`);
      console.log('==================================================');
    });
  });
}

module.exports = app;
