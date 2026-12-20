/**
 * Keyaar Premium Spices (aurum) — storefront & admin API.
 * Reached publicly through the oneBackend gateway at /aurum/api/...
 */
const express = require('express');
const env = require('./src/config/env');
require('./src/config/jwt'); // fail fast on a missing/weak JWT_SECRET
const { setupHelmet, setupCors, apiLimiter, sanitizeRequest } = require('./src/middlewares/security');
const { errorHandler, notFoundHandler } = require('./src/middlewares/errorHandler');
const { connectDB, isDbConnected } = require('./src/config/db');
const authRoutes = require('./src/routes/authRoutes');
const customerRoutes = require('./src/routes/customerRoutes');
const catalogRoutes = require('./src/routes/catalogRoutes');
const orderRoutes = require('./src/routes/orderRoutes');
const paymentRoutes = require('./src/routes/paymentRoutes');
const adminRoutes = require('./src/routes/adminRoutes');
const { ensureSettings } = require('./src/services/settingsService');
const { isRazorpayConfigured } = require('./src/services/razorpayService');
const { isSmtpConfigured, verifySmtp } = require('./src/services/emailService');

const app = express();
app.set('trust proxy', env.TRUST_PROXY);
app.disable('x-powered-by');

setupHelmet(app);
setupCors(app);

app.use(
  express.json({
    limit: '5mb',
    // Razorpay webhook signatures are computed over the exact raw bytes.
    verify: (req, _res, buf) => {
      if (req.originalUrl.startsWith('/api/payment/webhook')) req.rawBody = buf.toString('utf8');
    },
  })
);
app.use('/api/', apiLimiter);
app.use(sanitizeRequest);

// Everything except health needs the database.
app.get('/api/health', (_req, res) => {
  res.json({
    status: isDbConnected() ? 'healthy' : 'degraded',
    service: 'aurum',
    timestamp: new Date().toISOString(),
    integrations: {
      mongodb: isDbConnected() ? 'connected' : 'disconnected',
      razorpay: isRazorpayConfigured ? 'configured' : 'not_configured',
      smtp: isSmtpConfigured ? 'configured' : 'not_configured',
    },
  });
});
app.use('/api', (_req, res, next) => {
  if (isDbConnected()) return next();
  res.status(503).json({ success: false, error: 'Service temporarily unavailable. Please try again shortly.' });
});

app.use('/api/auth', authRoutes);
app.use('/api/customer', customerRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/orders', orderRoutes);
app.use('/api/payment', paymentRoutes);
app.use('/api', catalogRoutes);

app.use(notFoundHandler);
app.use(errorHandler);

async function start() {
  const connected = await connectDB();
  if (!connected && env.isProduction) {
    console.error('[aurum] Could not connect to MongoDB; exiting so pm2 restarts the service.');
    process.exit(1);
  }
  if (connected) {
    await ensureSettings();
    await authRoutes.ensureBootstrapAdmin();
  }
  if (!env.ADMIN_NOTIFICATION_EMAIL) console.warn('[aurum] ADMIN_NOTIFICATION_EMAIL is not set: admin order alerts are disabled.');
  if (!isSmtpConfigured) console.warn('[aurum] SMTP is not configured: no emails will be delivered.');
  else {
    // Check the mail login once at boot so a bad .env shows up in `pm2 logs aurum`.
    verifySmtp().then((r) =>
      r.ok
        ? console.log(`[aurum] SMTP ready (${env.SMTP_HOST}:${env.SMTP_PORT} as ${env.SMTP_USER})`)
        : console.error(`[aurum] SMTP NOT WORKING: ${r.error}`)
    );
  }
  if (!env.RAZORPAY_WEBHOOK_SECRET) console.warn('[aurum] RAZORPAY_WEBHOOK_SECRET is not set: webhooks will be refused.');

  app.listen(env.PORT, () => {
    console.log(
      `[aurum] listening on :${env.PORT} | db=${connected ? 'connected' : 'DOWN'} | razorpay=${
        isRazorpayConfigured ? 'on' : 'off'
      } | smtp=${isSmtpConfigured ? 'on' : 'off'}`
    );
  });
}

if (require.main === module) start();

module.exports = app;
