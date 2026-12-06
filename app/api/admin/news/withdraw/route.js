import { guard, fail, NO_STORE } from '../guard.mjs';
import { getSql } from '../../../../../lib/server/db.mjs';
import { withdrawPaste } from '../../../../../lib/server/news.mjs';

export const maxDuration = 60;

export async function POST(req) {
  const g = await guard(req);
  if (g.res) return g.res;
  const id = Number(g.body.id);
  if (!Number.isInteger(id) || id <= 0) return fail('Bad id.', 400);
  try {
    return Response.json(await withdrawPaste(getSql(), id), { headers: NO_STORE });
  } catch (e) {
    return fail(e.message?.length < 120 ? e.message : 'Withdraw failed.', 400);
  }
}
