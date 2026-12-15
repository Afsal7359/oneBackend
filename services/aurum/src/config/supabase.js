/**
 * Supabase Database Client for Backend Service
 * Connects to the same PostgreSQL database as the Next.js frontend.
 */
const { createClient } = require('@supabase/supabase-js');
const env = require('./env');

const isConfigured = Boolean(
  env.SUPABASE_URL &&
  (env.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_ANON_KEY) &&
  env.SUPABASE_URL.startsWith('https://') &&
  !env.SUPABASE_URL.includes('your-project')
);

const activeKey = env.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_ANON_KEY;

const supabase = isConfigured
  ? createClient(env.SUPABASE_URL, activeKey, {
      auth: { persistSession: false },
    })
  : null;

module.exports = {
  supabase,
  isConfigured,
};
