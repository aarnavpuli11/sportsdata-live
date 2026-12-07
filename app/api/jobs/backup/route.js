import { getSql } from '../../../../lib/server/db.mjs';
import { track } from '../../../../ingest/lib/db.mjs';
import { backupJob } from '../../../../lib/schedule.mjs';
import { canDispatch, dispatchJob } from '../../../../lib/server/github.mjs';
import { cronAuthorized } from '../../../../lib/server/cron.mjs';

// Backup trigger for the scheduled jobs (v1.3.13). Vercel's "jobs-backup"
// schedule (vercel.json) calls this every 15 minutes; it starts the GitHub
// live or nightly job only when GitHub's own cron hasn't (lib/schedule.mjs
// backupJob), so the two never double up. Only Vercel's scheduler can use it:
// it sends CRON_SECRET (16+ characters, set in Vercel) as a Bearer token.
// Each start is logged as "backup_trigger" under the admin's Recent jobs.
export const dynamic = 'force-dynamic';
export const maxDuration = 30;
const NO_STORE = { 'Cache-Control': 'no-store' };
const reply = (body, status = 200) => Response.json(body, { status, headers: NO_STORE });

export async function POST(req) {
  if (!cronAuthorized(req)) return reply({ error: 'Unauthorized.' }, 401);
  const sql = getSql();
  const [r] = await sql`
    select
      extract(epoch from now() - max(started_at) filter (where job in ('live', 'manual_refresh') or (job = 'backup_trigger' and detail->>'started' = 'live'))) / 60 as live_ago,
      extract(epoch from now() - max(started_at) filter (where job = 'nightly' or (job = 'backup_trigger' and detail->>'started' = 'nightly'))) / 60 as nightly_ago
    from core.ingest_runs
    where ok is not false and started_at > now() - interval '2 days'`;
  const num = (v) => (v == null ? null : Number(v));
  const job = backupJob(Date.now(), { liveAgo: num(r?.live_ago), nightlyAgo: num(r?.nightly_ago) });
  if (!job) return reply({ skipped: 'GitHub ran on time, or outside the job hours.' });
  if (!canDispatch()) {
    console.error('backup trigger: GITHUB_DISPATCH_TOKEN is not set in Vercel');
    return reply({ error: 'GITHUB_DISPATCH_TOKEN is not set.' }, 503);
  }
  try {
    return reply(await track(sql, 'backup_trigger', () => dispatchJob(job, { by: 'backup schedule' })));
  } catch (e) {
    console.error('backup trigger', e);
    return reply({ error: String(e.message).slice(0, 200) }, 502);
  }
}
