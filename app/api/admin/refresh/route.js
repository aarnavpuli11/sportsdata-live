import { getAdmin, sameOrigin } from '../../../../lib/server/admin.mjs';
import { getSql } from '../../../../lib/server/db.mjs';
import { allow, tooMany } from '../../../../lib/server/ratelimit.mjs';
import { track } from '../../../../ingest/lib/db.mjs';
import { ingest } from '../../../../ingest/run.mjs';
import { rankRun } from '../../../../ingest/rank.mjs';

export const maxDuration = 60;
const NO_STORE = { 'Cache-Control': 'no-store' };

// Manual refresh (admin only, once per 5 minutes): new box scores + re-rank.
export async function POST(req) {
  if (!allow(req, 'admin')) return tooMany();
  if (!sameOrigin(req)) return Response.json({ error: 'Bad origin.' }, { status: 403, headers: NO_STORE });
  const admin = await getAdmin();
  if (!admin) return Response.json({ error: 'Sign in again.' }, { status: 401, headers: NO_STORE });

  const sql = getSql();
  const [recent] = await sql`
    select started_at from core.ingest_runs
    where job = 'manual_refresh' and started_at > now() - interval '5 minutes'
    order by started_at desc limit 1`;
  if (recent) {
    const wait = Math.ceil((300 - (Date.now() - new Date(recent.started_at)) / 1000) / 60);
    return Response.json({ error: `Refreshed less than 5 minutes ago. Try again in about ${wait} min.` }, { status: 429, headers: NO_STORE });
  }
  try {
    const detail = await track(sql, 'manual_refresh', async () => ({
      by: admin.email,
      ingest: await ingest(sql, { days: 2 }),
      rank: await rankRun(sql, { kind: 'manual' }),
    }));
    return Response.json(detail, { headers: NO_STORE });
  } catch (e) {
    console.error('manual refresh', e);
    return Response.json({ error: 'Refresh failed; see Recent jobs.' }, { status: 500, headers: NO_STORE });
  }
}
