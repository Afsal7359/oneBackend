const mongoose = require('mongoose');

// Unknown filter keys are dropped. Operator injection is handled at the edge:
// request bodies lose $-keys (middlewares/security.js) and every value used in
// a filter is coerced to a string first (utils/validate.js).
mongoose.set('strictQuery', true);

const timestamps = { timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' } };

const ProductSchema = new mongoose.Schema(
  {
    id: { type: String, required: true, unique: true, index: true },
    name: { type: String, required: true },
    slug: { type: String, required: true, unique: true, index: true },
    scientific_name: String,
    short_description: String,
    description: String,
    category: { type: String, default: 'Whole Spices' },
    origin: String,
    grade: String,
    harvest_year: String,
    aroma_notes: [String],
    imageUrl: String,
    images: [String],
    is_featured: { type: Boolean, default: false },
    stock_status: { type: String, default: 'In Stock' },
    // Optional grades of the same product (e.g. "8mm Super Bold", "7mm Bold").
    // When present, every pack size below belongs to one of them.
    grades: [{ _id: false, name: { type: String, required: true }, note: String }],
    sizes_prices: [
      {
        _id: false,
        grade: { type: String, default: '' }, // '' = product without grades
        size: { type: String, required: true },
        price: { type: Number, required: true, min: 0 },
        stock: { type: Number, default: 0 },
      },
    ],
    // Maintained from the Review collection, never written by clients.
    rating: { type: Number, default: 0 },
    review_count: { type: Number, default: 0 },
  },
  timestamps
);

const OrderSchema = new mongoose.Schema(
  {
    id: { type: String, required: true, unique: true, index: true },
    user_id: { type: String, index: true },
    customer_name: String,
    customer_email: { type: String, index: true, lowercase: true },
    customer_phone: String,
    shipping_address: {
      street: String,
      apartment: String,
      city: String,
      state: String,
      pincode: String,
      country: String,
    },
    items: [
      {
        _id: false,
        productId: String,
        slug: String,
        name: String,
        grade: String,
        size: String,
        price: Number,
        quantity: Number,
        image: String,
      },
    ],
    subtotal: Number,
    discount: { type: Number, default: 0 },
    coupon_code: String,
    shipping_fee: { type: Number, default: 0 },
    // Delivery option the customer picked at checkout (snapshot).
    shipping_method: { _id: false, id: String, name: String, eta: String },
    // Courier actually used; starts as the chosen option, the admin can change it at dispatch.
    courier: String,
    tax: { type: Number, default: 0 },
    total: Number,
    payment_method: { type: String, enum: ['razorpay', 'cod'] },
    payment_status: { type: String, enum: ['pending', 'paid', 'failed'], default: 'pending' },
    order_status: {
      type: String,
      enum: ['Pending', 'Processing', 'Shipped', 'Delivered', 'Cancelled'],
      default: 'Pending',
    },
    tracking_number: String,
    razorpay_order_id: { type: String, index: true },
    razorpay_payment_id: String,
    // Set once the order is final (COD placed / online payment captured):
    // stock and coupon usage are applied exactly once.
    confirmed_at: Date,
    customer_email_sent_at: Date,
    admin_email_sent_at: Date,
    // sha256 of the one-time token that lets the browser that placed the order
    // view it without an account session. Never returned to clients.
    access_token_hash: { type: String, select: false },
    // Customer id whose post-checkout session may be issued once the order is
    // confirmed (only set when this order created the account).
    pending_session_customer: { type: String, select: false },
  },
  timestamps
);

const CouponSchema = new mongoose.Schema(
  {
    id: { type: String, required: true, unique: true },
    code: { type: String, required: true, unique: true, uppercase: true, index: true },
    discount_type: { type: String, enum: ['percentage', 'fixed'], default: 'percentage' },
    discount_value: { type: Number, required: true, min: 0 },
    min_order_value: { type: Number, default: 0 },
    is_active: { type: Boolean, default: true },
    usage_count: { type: Number, default: 0 },
    expires_at: Date,
  },
  timestamps
);

const SiteSettingsSchema = new mongoose.Schema(
  {
    key: { type: String, default: 'default', unique: true },
    data: { type: mongoose.Schema.Types.Mixed, default: {} },
  },
  { timestamps: true }
);

const CustomerSchema = new mongoose.Schema(
  {
    id: { type: String, required: true, unique: true },
    name: String,
    email: { type: String, required: true, unique: true, lowercase: true, index: true },
    phone: String,
    shipping_address: {
      street: String,
      apartment: String,
      city: String,
      state: String,
      pincode: String,
      country: String,
    },
    email_verified: { type: Boolean, default: false },
    // Bumped whenever someone checks out with this email without being signed
    // in, or the owner verifies by OTP. Unverified (post-checkout) sessions
    // carry the value they were issued with and die when it changes.
    guest_epoch: { type: Number, default: 0 },
    last_login_at: Date,
  },
  timestamps
);

const ReviewSchema = new mongoose.Schema(
  {
    id: { type: String, required: true, unique: true },
    product_slug: { type: String, required: true, index: true },
    customer_id: { type: String, index: true },
    author_name: String,
    rating: { type: Number, min: 1, max: 5, required: true },
    title: String,
    comment: String,
    verified: { type: Boolean, default: false },
  },
  timestamps
);

const OtpSchema = new mongoose.Schema({
  email: { type: String, required: true, unique: true, lowercase: true },
  code_hash: { type: String, required: true },
  attempts: { type: Number, default: 0 },
  last_sent_at: { type: Date, required: true },
  window_started_at: { type: Date, required: true },
  sends_in_window: { type: Number, default: 1 },
  // MongoDB deletes the document once this passes.
  expires_at: { type: Date, required: true, index: { expires: 0 } },
});

const AdminUserSchema = new mongoose.Schema(
  {
    email: { type: String, required: true, unique: true, lowercase: true, index: true },
    passwordHash: { type: String, required: true },
    role: { type: String, default: 'admin' },
    // Bumped on password change; older tokens stop working.
    token_version: { type: Number, default: 0 },
  },
  { timestamps: true }
);

// Every image uploaded through the admin, so it can be reused from the media
// library even before (or after) any product uses it.
const MediaSchema = new mongoose.Schema(
  {
    url: { type: String, required: true, unique: true },
    width: Number,
    height: Number,
    bytes: Number,
  },
  timestamps
);

const model = (name, schema) => mongoose.models[name] || mongoose.model(name, schema);

module.exports = {
  Product: model('Product', ProductSchema),
  Order: model('Order', OrderSchema),
  Coupon: model('Coupon', CouponSchema),
  SiteSettings: model('SiteSettings', SiteSettingsSchema),
  Customer: model('Customer', CustomerSchema),
  Review: model('Review', ReviewSchema),
  Otp: model('Otp', OtpSchema),
  AdminUser: model('AdminUser', AdminUserSchema),
  Media: model('Media', MediaSchema),
};
