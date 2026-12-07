import { getAdmin, sameOrigin } from '../../../../lib/server/admin.mjs';
import { getSql } from '../../../../lib/server/db.mjs';
import { allow, tooMany } from '../../../../lib/server/ratelimit.mjs';
import { track } from '../../../../ingest/lib/db.mjs';

export const maxDuration = 30;
const NO_STORE = { 'Cache-Control': 'no-store' };

// Manual refresh (admin only, once per 5 minutes). cdn.nba.com refuses
// Vercel's servers (403), so this doesn't fetch anything itself: it starts the
// GitHub Actions "jobs" workflow's live job (new box scores, injuries,
// re-rank), which runs where the NBA feeds answer. Needs, in Vercel:
//   GITHUB_DISPATCH_TOKEN  fine-grained token, only this repo, Actions: read and write
//   GITHUB_REPO            optional, default aarnavpuli11/sportsdata-live
// The press is logged as "manual_refresh"; the run itself shows up as "live".
const REPO = () => process.env.GITHUB_REPO || 'aarnavpuli11/sportsdata-live';

async function dispatch() {
  const r = await fetch(`https://api.github.com/repos/${REPO()}/actions/workflows/jobs.yml/dispatches`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${process.env.GITHUB_DISPATCH_TOKEN}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'SportsData Live admin',
    },
    body: JSON.stringify({ ref: 'main', inputs: { job: 'live' } }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!r.ok) {
    const why = r.status === 401 ? 'token rejected (expired or wrong)'
      : r.status === 403 || r.status === 404 ? 'token lacks Actions write access to the repo'
      : `GitHub answered ${r.status}`;
    throw new Error(`Could not start the GitHub job: ${why}.`);
  }
  return { started: 'live', repo: REPO(), workflow: 'jobs.yml' };
}

export async function POST(req) {
  if (!allow(req, 'admin')) return tooMany();
  if (!sameOrigin(req)) return Response.json({ error: 'Bad origin.' }, { status: 403, headers: NO_STORE });
  const admin = await getAdmin();
  if (!admin) return Response.json({ error: 'Sign in again.' }, { status: 401, headers: NO_STORE });
  if (!process.env.GITHUB_DISPATCH_TOKEN) {
    return Response.json({ error: 'Refresh isn’t set up: add GITHUB_DISPATCH_TOKEN in Vercel (see README, Admin setup).' }, { status: 503, headers: NO_STORE });
  }

  const sql = getSql();
  const [recent] = await sql`
    select started_at from core.ingest_runs
    where job = 'manual_refresh' and ok and started_at > now() - interval '5 minutes'
    order by started_at desc limit 1`;
  if (recent) {
    const wait = Math.ceil((300 - (Date.now() - new Date(recent.started_at)) / 1000) / 60);
    return Response.json({ error: `Refreshed less than 5 minutes ago. Try again in about ${wait} min.` }, { status: 429, headers: NO_STORE });
  }
  try {
    const detail = await track(sql, 'manual_refresh', async () => ({ by: admin.email, ...(await dispatch()) }));
    return Response.json(detail, { headers: NO_STORE });
  } catch (e) {
    console.error('manual refresh', e);
    const msg = String(e.message || '').startsWith('Could not start') ? e.message : 'Refresh failed; see Recent jobs.';
    return Response.json({ error: msg }, { status: 502, headers: NO_STORE });
  }
}
