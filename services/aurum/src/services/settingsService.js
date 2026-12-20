/**
 * Storefront settings (CMS text, contact details, shipping/tax rules).
 *
 * The single SiteSettings document is the source of truth. DEFAULTS is written
 * into it once on first boot so the admin can edit every value; after that the
 * defaults only fill keys that were added to the schema later.
 */
const { SiteSettings } = require('../models');
const { str, num, bool, url } = require('../utils/validate');

const DEFAULTS = {
  announcement_bar: 'Complimentary Nitrogen-Shield Freshness Pouch on all orders across India',
  free_shipping_threshold: 999,
  shipping_fee: 99,
  tax_rate: 5,
  cod_enabled: true,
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
  contact_email: 'concierge@keyaarspices.com',
  contact_phone: '+91 98470 12345',
  contact_address: 'Estate Office, Vandanmedu, Idukki District, Kerala — 685551, India',
  company_name: 'Keyaar Plantations & Spices LLP',
  fssai_license: '11323999000124',
  spices_board_reg: 'CS/K1290/2024',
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
const BOOL_KEYS = new Set(['cod_enabled']);

/** Builds a clean settings object from untrusted input: known keys only. */
function sanitizeSettings(input) {
  const out = {};
  const src = input && typeof input === 'object' ? input : {};
  for (const key of Object.keys(DEFAULTS)) {
    if (!(key in src)) continue;
    if (IMAGE_KEYS.has(key)) out[key] = url(src[key]);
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
  return { ...DEFAULTS, ...sanitizeSettings(doc?.data || {}) };
}

async function updateSettings(input) {
  const current = await getSettings();
  const next = { ...current, ...sanitizeSettings(input) };
  await SiteSettings.findOneAndUpdate({ key: 'default' }, { $set: { data: next } }, { upsert: true });
  return next;
}

module.exports = { DEFAULTS, ensureSettings, getSettings, updateSettings, sanitizeSettings };
