const mongoose = require('mongoose');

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
    sizes_prices: [
      {
        size: String,
        price: Number,
        stock: Number,
      },
    ],
  },
  { timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' } }
);

const OrderSchema = new mongoose.Schema(
  {
    id: { type: String, required: true, unique: true, index: true },
    customer_name: String,
    customer_email: { type: String, index: true },
    customer_phone: String,
    shipping_address: mongoose.Schema.Types.Mixed,
    items: [mongoose.Schema.Types.Mixed],
    subtotal: Number,
    discount: { type: Number, default: 0 },
    shipping_cost: { type: Number, default: 0 },
    total: Number,
    coupon_code: String,
    payment_method: String,
    payment_status: { type: String, default: 'pending' },
    order_status: { type: String, default: 'Processing' },
    razorpay_order_id: { type: String, index: true },
    razorpay_payment_id: String,
  },
  { timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' } }
);

const CouponSchema = new mongoose.Schema(
  {
    id: { type: String, required: true, unique: true },
    code: { type: String, required: true, unique: true, uppercase: true, index: true },
    discount_type: { type: String, enum: ['percentage', 'fixed'], default: 'percentage' },
    discount_value: { type: Number, required: true },
    min_order_value: { type: Number, default: 0 },
    is_active: { type: Boolean, default: true },
  },
  { timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' } }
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
    address: mongoose.Schema.Types.Mixed,
  },
  { timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' } }
);

const ReviewSchema = new mongoose.Schema(
  {
    id: { type: String, required: true, unique: true },
    product_id: { type: String, required: true, index: true },
    customer_name: String,
    rating: Number,
    comment: String,
  },
  { timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' } }
);

const AdminUserSchema = new mongoose.Schema(
  {
    email: { type: String, required: true, unique: true, lowercase: true, index: true },
    passwordHash: { type: String, required: true },
    role: { type: String, default: 'admin' },
  },
  { timestamps: true }
);

module.exports = {
  Product: mongoose.models.Product || mongoose.model('Product', ProductSchema),
  Order: mongoose.models.Order || mongoose.model('Order', OrderSchema),
  Coupon: mongoose.models.Coupon || mongoose.model('Coupon', CouponSchema),
  SiteSettings: mongoose.models.SiteSettings || mongoose.model('SiteSettings', SiteSettingsSchema),
  Customer: mongoose.models.Customer || mongoose.model('Customer', CustomerSchema),
  Review: mongoose.models.Review || mongoose.model('Review', ReviewSchema),
  AdminUser: mongoose.models.AdminUser || mongoose.model('AdminUser', AdminUserSchema),
};
