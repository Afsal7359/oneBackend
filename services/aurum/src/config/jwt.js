/**
 * Aurum JWT configuration — the single place this service signs or verifies a
 * token. Same contract as the other oneBackend services: tokens are stamped
 * iss/aud = aurum, the algorithm is pinned, and the service refuses to boot on
 * a missing, short or placeholder secret.
 *
 * One process issues two kinds of session, so every token also carries a
 * `scope` ('admin' | 'customer') and each middleware accepts only its own.
 */
const jwt = require('jsonwebtoken');

const ISSUER = 'aurum';
const AUDIENCE = 'aurum';
const ALGORITHM = 'HS256';

const KNOWN_PLACEHOLDERS = [
  'aurum_spices_jwt_secret_change_in_prod',
  'change_this_to_a_long_random_string',
  'change_this_to_a_long_random_secret',
  'change-this-to-a-long-random-string-in-production',
  'secret',
  'jwtsecret',
];

function loadSecret() {
  const secret = process.env.JWT_SECRET;
  if (!secret) {
    throw new Error('[aurum] JWT_SECRET is not set. Refusing to start.');
  }
  if (secret.length < 32) {
    throw new Error(
      `[aurum] JWT_SECRET is only ${secret.length} characters. Use at least 32 ` +
        '(generate one with: openssl rand -hex 32). Refusing to start.'
    );
  }
  if (KNOWN_PLACEHOLDERS.includes(secret.toLowerCase())) {
    throw new Error('[aurum] JWT_SECRET is a known placeholder value. Refusing to start.');
  }
  return secret;
}

const SECRET = loadSecret();

const sign = (payload, options = {}) =>
  jwt.sign(payload, SECRET, {
    algorithm: ALGORITHM,
    issuer: ISSUER,
    audience: AUDIENCE,
    expiresIn: '7d',
    ...options,
  });

const verify = (token) =>
  jwt.verify(token, SECRET, {
    algorithms: [ALGORITHM],
    issuer: ISSUER,
    audience: AUDIENCE,
  });

// Keyed hash for OTP codes and order access tokens, derived from (not equal to)
// the signing secret so the two uses can't be confused.
const crypto = require('crypto');
const HASH_KEY = crypto.createHmac('sha256', SECRET).update('aurum:hash-key:v1').digest();
const keyedHash = (value) => crypto.createHmac('sha256', HASH_KEY).update(String(value)).digest('hex');

module.exports = { sign, verify, keyedHash, ISSUER, AUDIENCE, ALGORITHM };
