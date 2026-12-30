import { getRevision, getSupabaseAdmin, isSupabaseConfigured } from '../lib/supabase-db.js';

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    res.status(405).json({ ok: false, error: 'Method Not Allowed' });
    return;
  }

  if (!isSupabaseConfigured()) {
    res.status(503).json({
      ok: false,
      mode: 'vercel-supabase',
      error: 'Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY environment variables.',
    });
    return;
  }

  try {
    const sb = getSupabaseAdmin();
    const revision = await getRevision(sb);
    res.status(200).json({
      ok: true,
      mode: 'vercel-supabase',
      revision,
      connectedDevices: 1,
    });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
}
