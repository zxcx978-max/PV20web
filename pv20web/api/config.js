// GET /api/config  ->  public settings for the browser (anon key is safe to expose: RLS = read only)
// Without env the page falls back to DEMO mode.
import { handler, httpError } from './_lib.js';

export default handler(async (req) => {
  if (req.method !== 'GET') throw httpError(405, 'GET only');
  const url = process.env.SUPABASE_URL, anonKey = process.env.SUPABASE_ANON_KEY;
  if (!url || !anonKey) return { ok: true, demo: true };
  return { ok: true, demo: false, url, anonKey, admin: Boolean(process.env.ADMIN_KEY) };
});
