/**
 * Server-side pricing. The browser only says *what* it wants (product, size,
 * quantity, coupon code); every amount on an order is computed here from the
 * database. Mirrors the display maths in the storefront's CartContext.
 */
const { Product, Coupon } = require('../models');
const { str, int, round2, HttpError } = require('../utils/validate');

const MAX_LINES = 50;
const MAX_QTY = 100;

/** Returns { coupon, discount, error } for a code against a subtotal. */
async function evaluateCoupon(code, subtotal) {
  const clean = str(code, 40).toUpperCase();
  if (!clean) return { coupon: null, discount: 0 };
  const coupon = await Coupon.findOne({ code: clean, is_active: true }).lean();
  if (!coupon || (coupon.expires_at && new Date(coupon.expires_at) < new Date())) {
    return { coupon: null, discount: 0, error: 'Invalid or expired coupon code.' };
  }
  if (coupon.min_order_value && subtotal < coupon.min_order_value) {
    return { coupon: null, discount: 0, error: `Minimum order of ₹${coupon.min_order_value} required.` };
  }
  const discount =
    coupon.discount_type === 'percentage'
      ? round2((subtotal * Math.min(100, coupon.discount_value)) / 100)
      : Math.min(coupon.discount_value, subtotal);
  return { coupon, discount };
}

/**
 * Picks the delivery option and its charge. Shipping switched off → free.
 * Mirrors lib/shipping.ts in the storefront.
 */
function resolveShipping(settings, optionId, subtotal) {
  const options = (settings.shipping_options || []).filter((o) => o.enabled);
  if (settings.shipping_enabled === false || options.length === 0) {
    return { shipping_fee: 0, shipping_method: { id: 'free', name: 'Free Shipping', eta: '' } };
  }
  const wanted = str(optionId, 40);
  const option = wanted ? options.find((o) => o.id === wanted) : options[0];
  if (!option) throw new HttpError(400, 'That delivery option is no longer available. Please choose another.');
  const free = subtotal === 0 || (Number(option.free_above) > 0 && subtotal >= Number(option.free_above));
  return {
    shipping_fee: free ? 0 : round2(Number(option.fee) || 0),
    shipping_method: { id: option.id, name: option.name, eta: option.eta || '' },
  };
}

/**
 * @param {Array<{productId?:string, slug?:string, size:string, quantity:number}>} rawItems
 * @param {string} couponCode
 * @param {object} settings  from settingsService.getSettings()
 * @param {string} [shippingOptionId]  courier chosen at checkout (default: first enabled)
 */
async function priceCart(rawItems, couponCode, settings, shippingOptionId) {
  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    throw new HttpError(400, 'Your basket is empty.');
  }
  if (rawItems.length > MAX_LINES) throw new HttpError(400, 'Too many items in one order.');

  const wanted = rawItems.map((i) => ({
    ref: str(i?.productId || i?.slug, 120),
    grade: str(i?.grade, 80),
    size: str(i?.size, 40),
    quantity: int(i?.quantity, { min: 1, max: MAX_QTY, fallback: 1 }),
  }));
  const refs = [...new Set(wanted.map((w) => w.ref).filter(Boolean))];
  const products = await Product.find({ $or: [{ id: { $in: refs } }, { slug: { $in: refs } }] }).lean();

  const merged = new Map();
  for (const w of wanted) {
    const product = products.find((p) => p.id === w.ref || p.slug === w.ref);
    if (!product) throw new HttpError(400, 'An item in your basket is no longer available. Please refresh your basket.');
    const hasGrades = (product.grades || []).length > 0;
    if (hasGrades && !w.grade) {
      throw new HttpError(400, `Please choose a grade for ${product.name}. Refresh your basket and try again.`);
    }
    const option = (product.sizes_prices || []).find(
      (s) => s.size === w.size && (hasGrades ? s.grade === w.grade : true)
    );
    if (!option) {
      const what = [hasGrades ? w.grade : '', w.size].filter(Boolean).join(' ');
      throw new HttpError(400, `${product.name} is not available in ${what || 'that option'}.`);
    }
    if (product.stock_status === 'Out of Stock') throw new HttpError(400, `${product.name} is out of stock.`);

    const key = `${product.id}::${option.grade || ''}::${option.size}`;
    const line = merged.get(key) || {
      productId: product.id,
      slug: product.slug,
      name: product.name,
      grade: hasGrades ? option.grade : undefined,
      size: option.size,
      price: Number(option.price),
      quantity: 0,
      image: product.images?.[0] || product.imageUrl || '',
      stock: typeof option.stock === 'number' ? option.stock : null,
    };
    line.quantity += w.quantity;
    merged.set(key, line);
  }

  const items = [...merged.values()];
  for (const line of items) {
    if (line.stock !== null && line.quantity > line.stock) {
      throw new HttpError(
        400,
        line.stock > 0
          ? `Only ${line.stock} × ${line.name} (${[line.grade, line.size].filter(Boolean).join(' · ')}) left in stock.`
          : `${line.name} (${[line.grade, line.size].filter(Boolean).join(' · ')}) is out of stock.`
      );
    }
    delete line.stock;
  }

  const subtotal = round2(items.reduce((s, l) => s + l.price * l.quantity, 0));
  const { coupon, discount, error: couponError } = await evaluateCoupon(couponCode, subtotal);
  if (couponError) throw new HttpError(400, couponError);

  const { shipping_fee, shipping_method } = resolveShipping(settings, shippingOptionId, subtotal);
  const taxable = Math.max(0, subtotal - discount);
  const tax = round2((taxable * (Number(settings.tax_rate) || 0)) / 100);
  const total = round2(taxable + tax + shipping_fee);

  return {
    items,
    subtotal,
    discount,
    coupon_code: coupon?.code || undefined,
    shipping_fee,
    shipping_method,
    courier: shipping_method.id === 'free' ? '' : shipping_method.name,
    tax,
    total,
  };
}

module.exports = { priceCart, evaluateCoupon, resolveShipping };
