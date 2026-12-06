import { guard, fail, NO_STORE } from '../guard.mjs';
import { getSql } from '../../../../../lib/server/db.mjs';
import { withdrawPaste, withdrawItem } from '../../../../../lib/server/news.mjs';

export const maxDuration = 60;

// { id }: a pasted status report (re-resolves and re-ranks).
// { item_id }: a pasted news item only (display only, no re-rank).
export async function POST(req) {
  const g = await guard(req);
  if (g.res) return g.res;
  const item = g.body.item_id != null;
  const id = Number(item ? g.body.item_id : g.body.id);
  if (!Number.isInteger(id) || id <= 0) return fail('Bad id.', 400);
  try {
    return Response.json(await (item ? withdrawItem : withdrawPaste)(getSql(), id), { headers: NO_STORE });
  } catch (e) {
    return fail(e.message?.length < 120 ? e.message : 'Withdraw failed.', 400);
  }
}
