import { guard, fail, NO_STORE } from '../guard.mjs';
import { getSql } from '../../../../../lib/server/db.mjs';
import { parsePaste, etDate } from '../../../../../lib/news.mjs';
import { sourceTier } from '../../../../../lib/server/news.mjs';

// Paste text -> suggested cards (nothing is saved).
export async function POST(req) {
  const g = await guard(req);
  if (g.res) return g.res;
  const text = String(g.body.text ?? '').trim();
  if (!text) return fail('Paste some text first.', 400);
  const sql = getSql();
  const players = await sql`select player_id, full_name, team_id from core.players where is_active`;
  const r = parsePaste(text, players, etDate());
  const src = await sourceTier(sql, r.handle);
  // A Tier 3 (aggregator / unknown) source is always a rumor.
  const players_ = r.players.map((c) => (c.item_kind && src.tier === 3 ? { ...c, item_conf: 'rumor' } : c));
  return Response.json({ ...r, players: players_, handle: r.handle ? src.label ?? r.handle : null, tier: src.tier }, { headers: NO_STORE });
}
