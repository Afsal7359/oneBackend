/**
 * Email one-time codes for customer sign-in / registration.
 *
 *  - 6 digits from crypto.randomInt, stored only as a keyed hash
 *  - valid 10 minutes, 5 wrong guesses burn the code
 *  - one send per 60 s per address, at most 5 per hour (plus the per-IP limiter)
 */
const crypto = require('crypto');
const { Otp } = require('../models');
const { keyedHash } = require('../config/jwt');
const { timingSafeEqualHex } = require('../middlewares/security');
const { HttpError } = require('../utils/validate');
const { sendOtpEmail } = require('./emailService');

const CODE_TTL_MS = 10 * 60 * 1000;
const RESEND_COOLDOWN_MS = 60 * 1000;
const WINDOW_MS = 60 * 60 * 1000;
const MAX_SENDS_PER_WINDOW = 5;
const MAX_ATTEMPTS = 5;

const hashCode = (email, code) => keyedHash(`otp:${email}:${code}`);

async function requestOtp(email) {
  const now = Date.now();
  const existing = await Otp.findOne({ email }).lean();

  let windowStart = now;
  let sends = 1;
  if (existing) {
    const sinceLast = now - new Date(existing.last_sent_at).getTime();
    if (sinceLast < RESEND_COOLDOWN_MS) {
      const wait = Math.ceil((RESEND_COOLDOWN_MS - sinceLast) / 1000);
      throw new HttpError(429, `Please wait ${wait} seconds before requesting another code.`);
    }
    const windowAge = now - new Date(existing.window_started_at).getTime();
    if (windowAge < WINDOW_MS) {
      if (existing.sends_in_window >= MAX_SENDS_PER_WINDOW) {
        throw new HttpError(429, 'Too many codes requested for this email. Please try again in an hour.');
      }
      windowStart = new Date(existing.window_started_at).getTime();
      sends = existing.sends_in_window + 1;
    }
  }

  const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
  await Otp.findOneAndUpdate(
    { email },
    {
      $set: {
        code_hash: hashCode(email, code),
        attempts: 0,
        last_sent_at: new Date(now),
        window_started_at: new Date(windowStart),
        sends_in_window: sends,
        // keep the doc (and its rate-limit window) for at least the hour
        expires_at: new Date(Math.max(now + CODE_TTL_MS, windowStart + WINDOW_MS)),
      },
    },
    { upsert: true }
  );

  try {
    await sendOtpEmail(email, code);
  } catch (err) {
    console.error(`[otp] failed to email code to ${email}:`, err.message);
    throw new HttpError(502, 'We could not send the code right now. Please try again shortly.');
  }
}

/** Returns true and consumes the code when it matches; otherwise throws. */
async function verifyOtp(email, code) {
  const clean = String(code || '').replace(/\D/g, '');
  if (clean.length !== 6) throw new HttpError(400, 'Enter the 6-digit code from your email.');

  // Count the attempt before comparing so parallel guesses can't skip the limit.
  const doc = await Otp.findOneAndUpdate({ email }, { $inc: { attempts: 1 } }, { new: true }).lean();
  const codeExpired =
    !doc || doc.code_hash === 'used' || Date.now() - new Date(doc.last_sent_at).getTime() > CODE_TTL_MS;
  if (codeExpired) throw new HttpError(400, 'This code has expired. Please request a new one.');
  if (doc.attempts > MAX_ATTEMPTS) {
    throw new HttpError(429, 'Too many incorrect attempts. Please request a new code.');
  }
  if (!timingSafeEqualHex(hashCode(email, clean), doc.code_hash)) {
    const left = MAX_ATTEMPTS - doc.attempts;
    throw new HttpError(400, left > 0 ? `Incorrect code. ${left} attempt${left === 1 ? '' : 's'} left.` : 'Incorrect code. Please request a new one.');
  }
  // Burn the code but keep the rate-limit window.
  await Otp.updateOne({ email }, { $set: { code_hash: 'used', attempts: MAX_ATTEMPTS + 1 } });
  return true;
}

module.exports = { requestOtp, verifyOtp };
