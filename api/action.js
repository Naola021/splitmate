import { applyAction, sanitizeState } from '../lib/engine.js';
import {
  getSupabaseAdmin,
  isSupabaseConfigured,
  loadSupabaseState,
  saveSupabaseState,
  seedSupabase,
} from '../lib/supabase-db.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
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
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
    const sb = getSupabaseAdmin();
    let db = await loadSupabaseState(sb);

    const { result, mutated, reset } = applyAction(db, body.action, body.payload || {}, body.actorId || null);

    if (reset) {
      db = await seedSupabase(sb);
    } else if (mutated) {
      db = await saveSupabaseState(sb, db);
    }

    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json({
      ok: true,
      mode: 'vercel-supabase',
      result,
      state: (mutated || reset) ? sanitizeState(db) : undefined,
      connectedDevices: 1,
    });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message || 'Action failed.' });
  }
}
