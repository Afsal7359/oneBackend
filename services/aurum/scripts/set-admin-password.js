#!/usr/bin/env node
/**
 * Create an admin or reset an admin's password.
 *
 *   npm run admin:password -- admin@example.com
 *
 * The password is read from a hidden prompt (or ADMIN_NEW_PASSWORD for
 * non-interactive use). Resetting signs out every existing admin session.
 */
const readline = require('readline');
const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');
const { connectDB } = require('../src/config/db');
const { AdminUser } = require('../src/models');
const { isStrongPassword } = require('../src/routes/authRoutes');

function askHidden(question) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    rl._writeToOutput = (s) => rl.output.write(s.includes(question) ? s : '');
    rl.question(question, (answer) => {
      rl.close();
      process.stdout.write('\n');
      resolve(answer);
    });
  });
}

(async () => {
  const email = String(process.argv[2] || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    console.error('Usage: npm run admin:password -- admin@example.com');
    process.exit(1);
  }

  let password = process.env.ADMIN_NEW_PASSWORD;
  if (!password) {
    password = await askHidden('New admin password: ');
    const again = await askHidden('Repeat password: ');
    if (password !== again) {
      console.error('Passwords do not match.');
      process.exit(1);
    }
  }
  if (!isStrongPassword(password)) {
    console.error('Password must be at least 12 characters with letters and numbers (and not the old default).');
    process.exit(1);
  }

  if (!(await connectDB())) process.exit(1);
  const passwordHash = await bcrypt.hash(password, 12);
  const existing = await AdminUser.findOne({ email });
  if (existing) {
    existing.passwordHash = passwordHash;
    existing.token_version = (existing.token_version || 0) + 1;
    await existing.save();
    console.log(`Password updated for ${email}. Existing admin sessions were signed out.`);
  } else {
    await AdminUser.create({ email, passwordHash, role: 'admin' });
    console.log(`Admin account created for ${email}.`);
  }
  await mongoose.disconnect();
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
