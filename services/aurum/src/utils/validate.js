/**
 * Small input helpers. Every route builds its own whitelisted object from these
 * instead of spreading req.body into a database write.
 */

class HttpError extends Error {
  constructor(statusCode, message) {
    super(message);
    this.statusCode = statusCode;
    this.isOperational = true;
  }
}

// Express 4 does not catch rejected promises from async handlers.
const asyncHandler = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

function str(value, max = 500) {
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string' && typeof value !== 'number') return '';
  return String(value).trim().slice(0, max);
}

const EMAIL_RE = /^[^\s@<>()",;:]+@[^\s@<>()",;:]+\.[a-z]{2,}$/i;
function email(value) {
  const e = str(value, 254).toLowerCase();
  return EMAIL_RE.test(e) ? e : '';
}

function num(value, { min = 0, max = 1e9, fallback = 0 } = {}) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function int(value, opts) {
  return Math.round(num(value, opts));
}

function bool(value, fallback = false) {
  if (typeof value === 'boolean') return value;
  if (value === 'true') return true;
  if (value === 'false') return false;
  return fallback;
}

function strArray(value, { maxItems = 20, maxLen = 200 } = {}) {
  if (!Array.isArray(value)) return [];
  return value.map((v) => str(v, maxLen)).filter(Boolean).slice(0, maxItems);
}

// Accepts site-relative paths and https URLs only (no javascript:, data:, etc).
function url(value, max = 1000) {
  const s = str(value, max);
  if (!s) return '';
  if (s.startsWith('/') && !s.startsWith('//')) return s;
  try {
    const u = new URL(s);
    return u.protocol === 'https:' ? u.toString() : '';
  } catch {
    return '';
  }
}

function slugify(value) {
  return str(value, 200)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function address(value) {
  const a = value && typeof value === 'object' ? value : {};
  return {
    street: str(a.street, 200),
    apartment: str(a.apartment, 120),
    city: str(a.city, 80),
    state: str(a.state, 80),
    pincode: str(a.pincode, 12),
    country: str(a.country, 60) || 'India',
  };
}

const escapeHtml = (value) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const round2 = (n) => Math.round(Number(n) * 100) / 100;

module.exports = {
  HttpError,
  asyncHandler,
  str,
  email,
  num,
  int,
  bool,
  strArray,
  url,
  slugify,
  address,
  escapeHtml,
  round2,
};
