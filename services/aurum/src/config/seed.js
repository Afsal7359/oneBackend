const { Product, Coupon, Order, SiteSettings } = require('../models');
const { connectDB, isDbConnected } = require('./db');

const DEMO_PRODUCTS = [
  {
    id: 'prod-1',
    name: 'Alleppey Green Cardamom (8mm+ Bold)',
    slug: 'alleppey-green-cardamom',
    scientific_name: 'Elettaria cardamomum',
    short_description: 'Hand-picked 8mm+ super bold green pods from Vandanmedu misty slopes.',
    description: 'Harvested at peak maturity in the Idukki High Ranges, our 8mm+ Alleppey Green Cardamom pods are slow-dried to preserve their vibrant emerald hue and high volatile oil content.',
    category: 'Whole Spices',
    origin: 'Vandanmedu, Idukki, Kerala',
    grade: '8mm+ Super Bold',
    harvest_year: '2026 Reserve',
    aroma_notes: ['Citrus', 'Eucalyptus', 'Sweet Mint'],
    imageUrl: '/images/spices/cardamom.jpg',
    is_featured: true,
    stock_status: 'In Stock',
    sizes_prices: [
      { size: '50g', price: 320, stock: 50 },
      { size: '100g', price: 590, stock: 40 },
      { size: '250g', price: 1400, stock: 25 },
    ],
  },
  {
    id: 'prod-2',
    name: 'Tellicherry Garbled Extra Bold Black Pepper',
    slug: 'tellicherry-black-pepper',
    scientific_name: 'Piper nigrum',
    short_description: 'Late-harvested Malabar peppercorns with deep piperine heat and citrusy warmth.',
    description: 'Left on the vine until just before ripening, Tellicherry Garbled Extra Bold (TGSEB) peppercorns deliver complex notes of pine, citrus, and lingering warmth.',
    category: 'Whole Spices',
    origin: 'Wayanad, Kerala',
    grade: 'TGSEB (4.8mm+)',
    harvest_year: '2026 Reserve',
    aroma_notes: ['Pine', 'Warm Citrus', 'Earthy'],
    imageUrl: '/images/spices/pepper.jpg',
    is_featured: true,
    stock_status: 'In Stock',
    sizes_prices: [
      { size: '100g', price: 280, stock: 60 },
      { size: '250g', price: 650, stock: 35 },
      { size: '500g', price: 1220, stock: 20 },
    ],
  },
  {
    id: 'prod-3',
    name: 'Idukki Whole Cloves (Hand-Sorted)',
    slug: 'idukki-whole-cloves',
    scientific_name: 'Syzygium aromaticum',
    short_description: 'Plump, oil-rich unopened flower buds with intense eugenol aroma.',
    description: 'Sun-dried on woven mats in the Western Ghats, each clove retains its full head and rich natural oil.',
    category: 'Whole Spices',
    origin: 'Idukki, Kerala',
    grade: 'Grade A+ Hand-Sorted',
    harvest_year: '2026 Reserve',
    aroma_notes: ['Camphor', 'Warm Spice', 'Sweet'],
    imageUrl: '/images/spices/cloves.jpg',
    is_featured: true,
    stock_status: 'In Stock',
    sizes_prices: [
      { size: '50g', price: 210, stock: 45 },
      { size: '100g', price: 390, stock: 30 },
    ],
  },
  {
    id: 'prod-4',
    name: 'Ceylon True Cinnamon Quills (Alba Grade)',
    slug: 'ceylon-true-cinnamon',
    scientific_name: 'Cinnamomum verum',
    short_description: 'Delicate, multi-layered papery quills with sweet, floral warmth.',
    description: 'True Ceylon cinnamon hand-rolled into thin Alba-grade quills—low in coumarin and prized for delicate desserts and infusions.',
    category: 'Bark & Quills',
    origin: 'Kanyakumari & Western Ghats',
    grade: 'Alba Grade',
    harvest_year: '2026 Reserve',
    aroma_notes: ['Floral', 'Honey', 'Warm Wood'],
    imageUrl: '/images/spices/cinnamon.jpg',
    is_featured: false,
    stock_status: 'In Stock',
    sizes_prices: [
      { size: '50g', price: 260, stock: 40 },
      { size: '100g', price: 480, stock: 25 },
    ],
  },
];

const DEMO_COUPONS = [
  {
    id: 'cpn-1',
    code: 'KEYAAR10',
    discount_type: 'percentage',
    discount_value: 10,
    min_order_value: 499,
    is_active: true,
  },
  {
    id: 'cpn-2',
    code: 'SPICE200',
    discount_type: 'fixed',
    discount_value: 200,
    min_order_value: 1499,
    is_active: true,
  },
];

const DEMO_ORDERS = [
  {
    id: 'ORD-2026-1001',
    customer_name: 'Aarav Menon',
    customer_email: 'aarav.menon@example.com',
    customer_phone: '+91 98765 43210',
    shipping_address: {
      line1: '14 Marine Drive',
      city: 'Kochi',
      state: 'Kerala',
      pincode: '682031',
    },
    items: [
      {
        productId: 'prod-1',
        name: 'Alleppey Green Cardamom (8mm+ Bold)',
        size: '100g',
        price: 590,
        quantity: 2,
      },
    ],
    subtotal: 1180,
    discount: 118,
    shipping_cost: 0,
    total: 1062,
    coupon_code: 'KEYAAR10',
    payment_method: 'razorpay',
    payment_status: 'paid',
    order_status: 'Delivered',
    razorpay_order_id: 'order_demo_1001',
    razorpay_payment_id: 'pay_demo_1001',
  },
];

async function seedDatabaseIfEmpty() {
  if (!isDbConnected()) return;
  try {
    if ((await Product.countDocuments()) === 0) {
      await Product.insertMany(DEMO_PRODUCTS);
      console.log('🌱 Seeded demo products into MongoDB');
    }
    if ((await Coupon.countDocuments()) === 0) {
      await Coupon.insertMany(DEMO_COUPONS);
      console.log('🌱 Seeded demo coupons into MongoDB');
    }
    if ((await Order.countDocuments()) === 0) {
      await Order.insertMany(DEMO_ORDERS);
      console.log('🌱 Seeded demo orders into MongoDB');
    }
    if ((await SiteSettings.countDocuments()) === 0) {
      await SiteSettings.create({
        key: 'default',
        data: {
          announcement_bar: 'Complimentary Nitrogen-Shield Freshness Pouch on all orders across India',
          free_shipping_threshold: 999,
        },
      });
    }
  } catch (err) {
    console.warn('⚠️  Seed warning:', err.message);
  }
}

module.exports = { seedDatabaseIfEmpty };

if (require.main === module) {
  const mongoose = require('mongoose');
  connectDB()
    .then(() => seedDatabaseIfEmpty())
    .then(() => {
      console.log('✅ Seed complete.');
      return mongoose.disconnect();
    })
    .catch((err) => {
      console.error('❌ Seed failed:', err);
      process.exit(1);
    });
}
