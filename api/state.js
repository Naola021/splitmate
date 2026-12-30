import { sanitizeState } from '../lib/engine.js';
import { getRevision, getSupabaseAdmin, isSupabaseConfigured, loadSupabaseState } from '../lib/supabase-db.js';

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    res.status(405).json({ ok: false, error: 'Method Not Allowed' });
    return;
  }

  if (!isSupabaseConfigured()) {
    res.status(503).json({
      ok: false,
      error: 'Supabase is not configured. Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.',
    });
    return;
  }

  try {
    const sb = getSupabaseAdmin();
    const since = Number(req.query?.since || 0);
    if (since > 0) {
      const currentRev = await getRevision(sb);
      if (currentRev > 0 && currentRev === since) {
        res.status(200).json({
          ok: true,
          mode: 'vercel-supabase',
          unchanged: true,
          revision: currentRev,
        });
        return;
      }
    }

    const state = await loadSupabaseState(sb);
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json({
      ok: true,
      mode: 'vercel-supabase',
      connectedDevices: 1,
      state: sanitizeState(state),
    });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
}
