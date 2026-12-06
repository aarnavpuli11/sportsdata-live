import { guard, fail, NO_STORE } from '../guard.mjs';
import { getSql } from '../../../../../lib/server/db.mjs';
import { savePaste } from '../../../../../lib/server/news.mjs';

export const maxDuration = 60;

// Confirmed cards -> status reports + tags, then re-resolve and re-rank.
export async function POST(req) {
  const g = await guard(req);
  if (g.res) return g.res;
  const { cards, handle, tier, url, text } = g.body;
  if (!Array.isArray(cards) || !cards.length || cards.length > 10) return fail('Send 1 to 10 cards.', 400);
  try {
    const r = await savePaste(getSql(), { cards, handle: handle || null, tier, url: url || null, raw_text: text, by: g.admin.email });
    return Response.json(r, { headers: NO_STORE });
  } catch (e) {
    console.error('news save', e);
    return fail(e.message?.length < 120 ? e.message : 'Save failed.', 400);
  }
}
