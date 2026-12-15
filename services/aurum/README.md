# Keyaar Premium Spices – Backend Service

A dedicated, standalone Node.js & Express production backend service providing payment gateway integration (Razorpay), database persistence (Supabase PostgreSQL), automated customer and administrative transactional emails (Nodemailer), and bank-grade application security.

---

## 📁 Project Architecture

```
backend/
├── package.json               # Backend dependencies (express, razorpay, @supabase/supabase-js, nodemailer, helmet, cors, express-rate-limit)
├── .env.example               # Environment variables configuration template
├── .env                       # Local active environment configuration
├── server.js                  # Main Express application & middleware pipeline
└── src/
    ├── config/
    │   ├── env.js             # Environment normalization & validation
    │   └── supabase.js        # Supabase database client connection
    ├── middlewares/
    │   ├── security.js        # Helmet headers, CORS, Rate Limiters, XSS Sanitization, HMAC
    │   └── errorHandler.js    # Operational error masking & 404 handler
    ├── routes/
    │   ├── paymentRoutes.js   # Razorpay (/create-order, /verify, /webhook)
    │   └── orderRoutes.js     # Orders (/create, /send-confirmation, /:id)
    └── services/
        ├── razorpayService.js # Official Razorpay SDK + timing-safe HMAC verification
        ├── orderService.js    # Supabase order persistence & catalog price verification
        └── emailService.js    # Luxury Customer HTML receipt + Admin notification email
```

---

## 🚀 Quick Start

### 1. Install Dependencies
```bash
cd backend
npm install
```

### 2. Configure Environment (`.env`)
Copy `.env.example` to `.env` and fill in your credentials:
```bash
cp .env.example .env
```

Key variables:
- `PORT`: `5001` (default)
- `FRONTEND_URL`: `http://localhost:3000`
- `SUPABASE_URL`: Your Supabase Project URL
- `SUPABASE_ANON_KEY` / `SUPABASE_SERVICE_ROLE_KEY`: Supabase API keys
- `RAZORPAY_KEY_ID`: Razorpay Key ID
- `RAZORPAY_KEY_SECRET`: Razorpay Secret Key
- `RAZORPAY_WEBHOOK_SECRET`: Webhook Secret for webhook verification
- `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`: SMTP credentials (Gmail, Sendgrid, Resend, etc.)
- `ADMIN_NOTIFICATION_EMAIL`: Email address receiving order alerts

### 3. Run the Server
```bash
# Production mode
npm start

# Development with automatic restart
npm run dev
```

---

## 🛡️ Security Features

1. **Server-Side Price Validation**:
   - The backend validates all items and quantities against verified catalog prices to prevent price manipulation in the browser console.
2. **Cryptographic HMAC-SHA256 Verification**:
   - Uses `crypto.timingSafeEqual` to verify Razorpay signatures, preventing forgery and timing side-channel attacks.
3. **Rate Limiting**:
   - `express-rate-limit` throttles API requests (max 30 requests / 15 min for payment endpoints) to prevent DDoS, brute-force attacks, and card-testing bots.
4. **Input Sanitization**:
   - Strips malicious HTML tags, script delimiters, and JavaScript injection vectors from incoming request bodies to prevent XSS.
5. **Secure HTTP Headers (Helmet)**:
   - Enforces `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN` (prevents clickjacking), and disables MIME sniffing.
6. **CORS Whitelisting**:
   - Restricts API access to authorized frontend domains.
7. **Information Leakage Prevention**:
   - Production error handlers mask stack traces, SQL errors, and server internals.

---

## 📡 API Endpoints

### Health & Diagnostics
- `GET /api/health` — Service health status and integration states.

### Payment Gateway (Razorpay)
- `POST /api/payment/create-order` — Initializes a Razorpay order with server-side amount verification.
- `POST /api/payment/verify` — Cryptographically verifies payment signature, updates database, and triggers confirmation emails.
- `POST /api/payment/webhook` — Listens for asynchronous payment capture/failure events.

### Orders & Emails
- `POST /api/orders/create` — Validates order, saves to Supabase, and dispatches confirmation emails.
- `POST /api/orders/send-confirmation` — Explicitly triggers customer and admin confirmation emails.
- `GET /api/orders/:id` — Retrieves an order by reference ID.
