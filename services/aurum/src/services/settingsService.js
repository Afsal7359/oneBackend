/**
 * Storefront settings (CMS text, contact details, shipping/tax rules).
 *
 * The single SiteSettings document is the source of truth. DEFAULTS is written
 * into it once on first boot so the admin can edit every value; after that the
 * defaults only fill keys that were added to the schema later.
 */
const { SiteSettings } = require('../models');
const { str, num, bool, url, slugify } = require('../utils/validate');

const DEFAULTS = {
  announcement_bar: 'Complimentary Nitrogen-Shield Freshness Pouch on all orders across India',
  free_shipping_threshold: 999,
  shipping_fee: 99,
  tax_rate: 5,
  cod_enabled: true,
  // Shipping & couriers (admin → Content → Shipping & Couriers).
  // shipping_enabled=false makes every order ship free.
  shipping_enabled: true,
  shipping_options: [
    { id: 'standard', name: 'Standard Delivery', eta: '4–7 business days', fee: 99, free_above: 999, enabled: true },
    { id: 'express', name: 'Express Courier', eta: '2–3 business days', fee: 199, free_above: 0, enabled: false },
  ],
  hero_badge: 'Direct Terroir Sourcing • Kerala, India',
  hero_title: 'Single-Origin Whole Spices, Graded by Hand & Sealed Fresh',
  hero_subtitle:
    'We source exclusively from micro-plantations in the High Ranges of Kerala. Each spice is harvested mature, cold-graded, and hermetically sealed to preserve volatile essential oils.',
  hero_image: '/images/spices/cardamom.jpg',
  sensory_title: 'The Sensory Dimension',
  sensory_subtitle: 'Aromatic purity, cold-graded texture, and vibrant essential oils.',
  sensory_image_1: '/images/spices/cardamom.jpg',
  sensory_image_2: '/images/spices/pepper.jpg',
  sensory_image_3: '/images/spices/clove.jpg',
  contact_email: 'keyaarspices@gmail.com',
  contact_phone: '+91 79079 07799',
  contact_address: 'Vellayamkudy P.O., Kattappana, Idukki, Kerala — 685515, India',
  contact_map_url: 'https://maps.app.goo.gl/W7xCgtsFNzJqzLWS9',
  company_name: 'Keyaar Premium Spices',
  fssai_license: '21326177000990',
  spices_board_reg: '',
  craft_step_1_title: 'Picked Ripe',
  craft_step_1_desc:
    'Pods, berries and buds are harvested exclusively when their essential oils and terpenes are at absolute seasonal saturation.',
  craft_step_2_title: 'Graded by Eye & Sieve',
  craft_step_2_desc:
    'Every batch is mechanically vibrated through calibrated sieves (e.g. 8mm+ for cardamom) then visually inspected by heritage graders.',
  craft_step_3_title: 'Sun-Dried & Flushed',
  craft_step_3_desc:
    'Slowly dried at regulated moisture levels and sealed with pure food-grade nitrogen to eliminate volatile oxidation.',
  craft_step_4_title: 'Direct from Kerala',
  craft_step_4_desc:
    'No middle auctions, no sitting in damp warehouses for months. Dispatched straight from estate packing houses to your door.',
};

const IMAGE_KEYS = new Set(['hero_image', 'sensory_image_1', 'sensory_image_2', 'sensory_image_3']);
const NUMBER_KEYS = {
  free_shipping_threshold: { min: 0, max: 1e6 },
  shipping_fee: { min: 0, max: 1e5 },
  tax_rate: { min: 0, max: 50 },
};
const BOOL_KEYS = new Set(['cod_enabled', 'shipping_enabled']);
const MAX_SHIPPING_OPTIONS = 10;

/** Cleans the admin's courier list: known fields only, unique ids, sane amounts. */
function sanitizeShippingOptions(list) {
  if (!Array.isArray(list)) return DEFAULTS.shipping_options;
  const seen = new Set();
  const out = [];
  for (const raw of list.slice(0, MAX_SHIPPING_OPTIONS)) {
    if (!raw || typeof raw !== 'object') continue;
    const name = str(raw.name, 60);
    if (!name) continue;
    let id = slugify(str(raw.id, 40) || name).slice(0, 40) || 'option';
    while (seen.has(id)) id = `${id}-${out.length + 1}`;
    seen.add(id);
    out.push({
      id,
      name,
      eta: str(raw.eta, 60),
      fee: num(raw.fee, { min: 0, max: 1e5, fallback: 0 }),
      free_above: num(raw.free_above, { min: 0, max: 1e6, fallback: 0 }),
      enabled: bool(raw.enabled, true),
    });
  }
  return out;
}

/** Builds a clean settings object from untrusted input: known keys only. */
function sanitizeSettings(input) {
  const out = {};
  const src = input && typeof input === 'object' ? input : {};
  for (const key of Object.keys(DEFAULTS)) {
    if (!(key in src)) continue;
    if (key === 'shipping_options') out[key] = sanitizeShippingOptions(src[key]);
    else if (key === 'contact_map_url') {
      // Only real web links (Google Maps etc.); anything else is dropped.
      const link = str(src[key], 500);
      out[key] = /^https:\/\/[^\s"'<>]+$/i.test(link) ? link : '';
    }
    else if (IMAGE_KEYS.has(key)) out[key] = url(src[key]);
    else if (NUMBER_KEYS[key]) out[key] = num(src[key], { ...NUMBER_KEYS[key], fallback: DEFAULTS[key] });
    else if (BOOL_KEYS.has(key)) out[key] = bool(src[key], DEFAULTS[key]);
    else out[key] = str(src[key], 2000);
  }
  return out;
}

async function ensureSettings() {
  const existing = await SiteSettings.findOne({ key: 'default' }).lean();
  if (!existing) {
    await SiteSettings.create({ key: 'default', data: DEFAULTS });
  }
}

async function getSettings() {
  const doc = await SiteSettings.findOne({ key: 'default' }).lean();
  const stored = doc?.data || {};
  const settings = { ...DEFAULTS, ...sanitizeSettings(stored) };
  // Stores saved before couriers existed: keep their flat fee / free-above
  // amounts as the "Standard Delivery" option instead of the defaults.
  if (!Array.isArray(stored.shipping_options)) {
    settings.shipping_options = DEFAULTS.shipping_options.map((o) =>
      o.id === 'standard'
        ? { ...o, fee: settings.shipping_fee, free_above: settings.free_shipping_threshold }
        : { ...o }
    );
  }
  return settings;
}

async function updateSettings(input) {
  const current = await getSettings();
  const next = { ...current, ...sanitizeSettings(input) };
  await SiteSettings.findOneAndUpdate({ key: 'default' }, { $set: { data: next } }, { upsert: true });
  return next;
}

module.exports = { DEFAULTS, ensureSettings, getSettings, updateSettings, sanitizeSettings, sanitizeShippingOptions };
